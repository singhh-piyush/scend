const { requestModel } = require("./live-recovery");
const { unconfirmed, skipped } = require("./turn-result");
const native = require("./driver-tools");
const { conversation } = require("./conversation");
const { Speech, noTranscript, beginUtterance } = require("./speech");
const {
  readMessage,
  IncompleteResponseError,
  CutOffError,
} = require("./chat-stream");
const { instructions } = require("./realtime");
const { localTools, validate, LocalCommands } = require("./commands");
const timing = require("./step-timing");
const { setTimeout: delay } = require("node:timers/promises");
const persistence = require("./persistence");
const {
  readOnly,
  pointing,
  onlyShown,
  reviewView,
  stepName,
  asks,
  unchecked,
} = require("./task-run");
const { DEFAULT_STEPS, estimate, trim } = require("./limits");

// The step limit (limits.js) counts steps that act, with twice as many model
// requests in all. Running out ends the task as "budget used up", and
// "continue" resumes it.
// Without the persistence layer (no persist option) the old limits apply.
const LEGACY_STEPS = 20,
  LEGACY_REQUESTS = 40;

// This check only adds a hint to the displayed answer. Some gateways leave
// a closing tool tag and an extra brace after the JSON. Never dispatch it.
function desktopAsText(content) {
  const text = content.trim();
  if (!text.startsWith("{") && !text.startsWith("<tool_call>")) return false;
  try {
    const plan = JSON.parse(
      text.replace(/^<tool_call>/, "").replace(/}}?\s*<\/tool_call>$/, "}"),
    );
    if (Object.keys(plan).length !== 1) return false;
    validate(plan.steps);
    return true;
  } catch {
    return false;
  }
}

// A rejected request can quote the Authorization header, for example when the
// key contains a line break. Match only known causes. Never show the raw error.
function requestFailure(error) {
  if (error?.name === "TimeoutError") return "{provider} timed out. Try again.";
  if (error instanceof IncompleteResponseError)
    return "{provider} stopped mid-reply. Check your connection.";
  if (error instanceof CutOffError)
    return "{provider} reached its reply limit. Try a smaller request.";
  switch (error?.cause?.code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "Couldn’t find {provider}. Check your network and DNS.";
    case "ECONNREFUSED":
      return "{provider} refused the connection. Check your network or proxy.";
    case "ENETUNREACH":
    case "EHOSTUNREACH":
    case "ENETDOWN":
    case "ETIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
      return "Couldn’t reach {provider}. Check your network or proxy.";
    case "CERT_NOT_YET_VALID":
    case "CERT_HAS_EXPIRED":
    case "CERT_REVOKED":
    case "CERT_UNTRUSTED":
    case "CERT_REJECTED":
    case "CERT_SIGNATURE_FAILURE":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_GET_ISSUER_CERT":
    case "UNABLE_TO_GET_ISSUER_CERT_LOCALLY":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return "Couldn’t verify {provider}’s certificate. Check your clock or network.";
    default:
      return "{provider} request failed. Check your network and API key.";
  }
}

// The plan arguments when a reply only says that the task is finished.
function loneFinish({ tool_calls: calls }) {
  if (!Array.isArray(calls) || calls.length !== 1) return null;
  if (calls[0]?.function?.name !== "plan") return null;
  try {
    const args = JSON.parse(calls[0].function.arguments);
    return typeof args?.finish === "string" && args.finish.trim() ? args : null;
  } catch {
    return null;
  }
}

// Tokens of one reply, from whichever fields the provider reports.
const spend = (usage) =>
  usage.total_tokens ??
  (usage.prompt_tokens || 0) + (usage.completion_tokens || 0);

// Answers that a second try can get past. A 400 counts only once the same
// kind of request has worked: some gateways send it when the model's own
// reply went wrong.
const passing = [408, 500, 502, 503, 504, 529];
const noStream = [400, 415, 422, 501];

// Why a request was refused, in the gateway's words, for the local task log
// only. It can quote the request. That log never holds typed text, so quoted
// text, JSON, pictures and the key are taken out.
async function refusal(res, key) {
  let timer;
  const text = await Promise.race([
    Promise.resolve(res.text?.()).catch(() => ""),
    new Promise((resolve) => {
      timer = setTimeout(resolve, 2000, "");
    }),
  ]);
  clearTimeout(timer);
  let why = text || "";
  try {
    const body = JSON.parse(why);
    why = body.error?.message ?? body.message ?? body.detail ?? body.error;
    if (typeof why !== "string") why = JSON.stringify(why ?? body);
  } catch {
    // Not JSON: a proxy's page, or plain text.
  }
  if (key) why = why.replaceAll(key, "[key]");
  return why
    .replace(/data:[^\s"']+/g, "[picture]")
    .replace(/"[^"]*"|`[^`]*`|(?<!\w)'[^']*'(?!\w)/g, "[quoted]")
    .replace(/["`{].*$/s, "[quoted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

// How long to wait for a reply: `first` ms for its start, then up to a minute
// between pieces, and ten minutes in all.
class Patience {
  constructor(first, gap = 60000, total = 600000) {
    this.gap = gap;
    this.control = new AbortController();
    this.signal = this.control.signal;
    this.whole = this.wait(total);
    this.next = this.wait(first);
  }
  wait(ms) {
    const timer = setTimeout(
      () => this.control.abort(new DOMException("Too slow", "TimeoutError")),
      ms,
    );
    timer.unref?.();
    return timer;
  }
  more() {
    clearTimeout(this.next);
    this.next = this.wait(this.gap);
  }
  end() {
    clearTimeout(this.next);
    clearTimeout(this.whole);
  }
}

class ChatCompletions {
  constructor(key, callbacks, request = fetch) {
    Object.assign(this, callbacks);
    this.shortcuts ??= new LocalCommands();
    this.key = key;
    this.request = request;
    this.history = [];
    this.rate = this.constructor.rate;
    this.speech = new Speech(
      () => beginUtterance(this),
      (audio, pending, revision) => this.ask(null, audio, pending, revision),
      this.prepare,
      this.rate,
      this.pause,
    );
  }
  audio(data, talking) {
    if (!this.closed) this.speech.push(data, talking);
  }
  async ask(text, audio, pending, revision) {
    if (this.closed) return;
    this.turn?.abort();
    const { label } = this.constructor;
    const endpoint = this.constructor.endpoint ?? this.endpoint;
    const turn = pending?.controller ?? new AbortController();
    this.turn = turn;
    try {
      if (audio && this.speech.recognize) {
        this.arm();
        this.status("Transcribing locally…");
        text = await this.speech.transcript(audio, turn.signal, pending);
        if (turn.signal.aborted) return;
        if (!text) return noTranscript(this);
        this.partial?.(text);
        if (revision) text = revision(text);
        this.goalKnown?.(text);
        const workflow = this.workflow?.(text);
        if (workflow) {
          const result = await workflow;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        const step = this.shortcuts.match(text, this.language);
        const numbered = this.numbers?.(text);
        if (numbered) {
          const result = await numbered;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        if (step) {
          const result = await this.act(validate([step]), true);
          if (turn.signal.aborted) return;
          this.shortcuts.completed(step);
          this.done(result || "Done · " + text);
          return;
        }
        if (this.point && (await this.point(text))) {
          if (!turn.signal.aborted) this.done("Marked");
          return;
        }
        if (turn.signal.aborted) return;
        audio = null;
      }
      const dialogue =
        !audio && conversation(text, this.history, this.preferences);
      const messages = dialogue || [
        {
          role: "system",
          content:
            instructions +
            "\n" +
            this.preferences +
            (this.persist ? "\n" + persistence.guide : ""),
        },
        ...this.history,
      ];
      const prompt = audio
        ? {
            type: "input_audio",
            input_audio: { format: "wav", data: audio.split(",")[1] },
          }
        : { type: "text", text };

      const seen = new Set();
      let rejected = 0;
      if (!dialogue) timing.newTask();
      let steps = 0,
        // Single inputs, not calls: one call can hold many.
        inputs = 0,
        // Whether the last drawing is on screen in full.
        drawn = true;
      // The done-contract, todo list and resume snapshot of this task.
      const resume = dialogue ? null : this.persist?.takeResume?.(text);
      const state =
        dialogue || !this.persist
          ? null
          : resume
            ? persistence.TaskState.from(resume, this.platform)
            : new persistence.TaskState(
                typeof text === "string" && text ? text : "the spoken request",
                this.platform,
              );
      if (state) this.persist?.store?.begin(state);
      try {
        const stepLimit = state
          ? (this.stepLimit ?? DEFAULT_STEPS)
          : LEGACY_STEPS;
        // Where the request sits, and what the provider counts beyond our
        // estimate (tool schemas mostly).
        const start = messages.length;
        let overhead = 0;
        let requests = state ? stepLimit * 2 : LEGACY_REQUESTS;
        let allowed = stepLimit;
        // Automatic step limit: go on for another round while a reviewer sees
        // progress, within the totals of limits.js.
        const spent = () =>
          state && this.maxTokens && state.tokens >= this.maxTokens;
        const within = (i) => i < requests && steps < allowed && !spent();
        const more = async (i) => {
          if (!state || spent() || !(steps < this.maxSteps)) return false;
          this.arm();
          this.status(this.tr?.("Checking progress…") ?? "Checking progress…");
          const check = await persistence.checkpoint(
            state,
            this.reviewer(state, turn.signal),
            turn.signal,
          );
          if (turn.signal.aborted) return false;
          this.persist?.store?.event(state.id, "checkpoint", {
            progress: check.progress,
            ...(check.unavailable ? { unavailable: true } : {}),
            steps: state.steps,
            tokens: state.tokens,
            unmet: state.unmet().length,
          });
          if (check.unavailable) return false;
          if (!check.progress) throw Error(persistence.stuck(state, stepLimit));
          messages.splice(start + 1, Infinity, {
            role: "assistant",
            content: persistence.roundNote(state),
          });
          overhead = 0;
          requests = i + stepLimit * 2;
          allowed = Math.min(steps + stepLimit, this.maxSteps);
          return true;
        };
        for (let i = 0; within(i) || (await more(i)); i++) {
          this.arm();
          if (!dialogue) {
            timing.begin();
            this.status("Looking…");
            const url = await timing.time("frame", () => this.frame());
            if (turn.signal.aborted) return;
            const hint =
              this.observe &&
              (await timing.time("observe", () => this.observe(url)));
            if (turn.signal.aborted) return;
            const content = [
              i
                ? { type: "text", text: "Updated screen after your actions." }
                : prompt,
              ...(hint ? [{ type: "text", text: hint }] : []),
              ...(state ? [{ type: "text", text: state.block() }] : []),
              { type: "image_url", image_url: { url } },
            ];
            messages.push({ role: "user", content });
            if (state) trim(messages, start, this.contextWindow, overhead);
          }
          const sent = estimate(messages);
          let counted = false;
          const driverTools = dialogue
            ? []
            : (await (this.nativeCatalog?.current?.() ?? this.nativeCatalog)) ||
              localTools;
          const tools = dialogue
            ? driverTools
            : [
                ...driverTools,
                ...(state ? [persistence.finishingPlanTool] : []),
              ];
          if (turn.signal.aborted) return;
          this.status("Thinking…");
          const { stream } = this.constructor;
          let message,
            whole = this.whole,
            retried = false;
          while (true) {
            const asked = performance.now();
            const streamed = stream && !whole;
            // Each try has its own time. A reply that keeps arriving goes on.
            const patience = new Patience(streamed ? 90000 : 180000);
            const requestSignal = AbortSignal.any([
              turn.signal,
              patience.signal,
            ]);
            const res = await timing
              .time("request", () =>
                requestModel(this.request, endpoint, {
                  method: "POST",
                  redirect: "error",
                  signal: requestSignal,
                  headers: {
                    ...(this.key
                      ? { Authorization: "Bearer " + this.key }
                      : {}),
                    "Content-Type": "application/json",
                    ...this.constructor.headers,
                  },
                  body: JSON.stringify({
                    model: this.model,
                    ...(streamed ? { stream: true } : {}),
                    messages,
                    tools: dialogue
                      ? undefined
                      : tools.map(({ type, ...fn }) => ({
                          type,
                          function: fn,
                        })),
                    ...this.options?.(),
                  }),
                }),
              )
              .catch((e) => {
                patience.end();
                throw Error(this.failure(e));
              });
            // A gateway of the person's own may not stream, or stream in its own
            // way. Nothing has run yet, so ask once more for a whole reply.
            const again = streamed && stream === "try";
            counted = false;
            if (!res.ok) {
              const after = Math.round(performance.now() - asked);
              const { status } = res;
              const why = await refusal(res, this.key);
              patience.end();
              if (turn.signal.aborted) return;
              timing.note({ refused: status });
              this.persist?.store?.event(state?.id, "refused", {
                status,
                after,
                why,
              });
              // No tool has run for this step, so asking again is safe. A
              // long task shouldn't end on one bad answer.
              if (
                !retried &&
                (passing.includes(status) || (status === 400 && this.replied))
              ) {
                retried = true;
                await delay(1000, undefined, { signal: turn.signal });
                continue;
              }
              if (again && noStream.includes(status)) {
                timing.note({ whole: status });
                whole = true;
                continue;
              }
              throw Error(
                {
                  401: "Check your " + label + " API key.",
                  402: label + " needs more credits.",
                  429: label + " rate limit reached. Try again shortly.",
                }[res.status] ||
                  label +
                    " returned " +
                    res.status +
                    ". Check model availability.",
              );
            }
            try {
              message = await timing.time("response", () =>
                readMessage(
                  res,
                  requestSignal,
                  (partial) => {
                    if (!turn.signal.aborted) this.status(partial, true);
                  },
                  label,
                  (usage) => {
                    counted = !!usage;
                    timing.note({
                      tokens: {
                        in: usage?.prompt_tokens,
                        cached: usage?.prompt_tokens_details?.cached_tokens,
                        out: usage?.completion_tokens,
                      },
                    });
                    if (state && usage) state.tokens += spend(usage) || sent;
                    if (usage?.prompt_tokens)
                      overhead = Math.max(0, usage.prompt_tokens - sent);
                    this.usage?.(usage);
                  },
                  (tool) => {
                    if (!turn.signal.aborted) this.writing?.(tool);
                  },
                  // Some send token counts just after the reply. One that
                  // didn't isn't waited for again.
                  again && !this.uncounted ? 250 : 0,
                  () => patience.more(),
                ),
              );
              if (again && !counted) this.uncounted = true;
              // Remembered only once it helped.
              this.whole = whole;
              this.replied = true;
              break;
            } catch (error) {
              if (
                !again ||
                requestSignal.aborted ||
                error instanceof IncompleteResponseError ||
                error instanceof CutOffError ||
                !/event-stream/i.test(res.headers?.get?.("content-type") ?? "")
              )
                throw error;
              timing.note({ whole: error.message });
              whole = true;
            } finally {
              patience.end();
            }
          }
          if (turn.signal.aborted) return;
          if (state && !counted) state.tokens += sent;
          if (!message) throw Error("No response from " + label + ".");
          // A finishing plan with no action left to run is the answer itself.
          // Asking the model to say it again would cost a request.
          const claim = state?.steps ? loneFinish(message) : null;
          if (claim) {
            timing.note({ finish: "alone" });
            state.setPlan(claim);
            message.content = claim.finish.trim();
            delete message.tool_calls;
          }
          if (!message.tool_calls?.length) {
            if (typeof message.content !== "string" || !message.content.trim())
              return unconfirmed(this, seen.size);
            // After acting, a plain-text answer is a request to finish. A
            // question for the person passes through; anything else must pass
            // the done-checks first. One input without a contract doesn't: the
            // model has just seen its result, and a second look costs a request.
            if (
              state &&
              !asks(message.content) &&
              !onlyShown(state, inputs, drawn) &&
              (state.contract.length || state.resumed
                ? state.steps
                : inputs > 1)
            ) {
              state.note("answer", "");
              const verdict = await this.verifyDone(
                state,
                message.content,
                turn.signal,
              );
              if (turn.signal.aborted) return;
              if (verdict.unavailable) {
                state.status = "awaiting_user";
                this.persist?.store?.event(state.id, "verify", {
                  ok: false,
                  unavailable: true,
                });
                timing.end({ answer: true, gate: "unavailable" });
                this.done(
                  unchecked(message.content, this.tr),
                  true,
                  "Check result",
                );
                return;
              }
              if (!verdict.ok) {
                messages.at(-1).content.splice(1);
                if (state.retries++ >= persistence.RETRIES) {
                  state.status = "failed";
                  timing.end({ answer: true, gate: "not done" });
                  this.done(persistence.notDone(state), true, "Not done");
                  return;
                }
                this.persist?.store?.event(state.id, "verify", {
                  ok: false,
                  unmet: state.unmet().length,
                });
                messages.push(message, {
                  role: "user",
                  content: persistence.sendBack(verdict),
                });
                continue;
              }
              this.persist?.store?.event(state.id, "verify", { ok: true });
              state.status = "done";
            } else if (state)
              state.status = asks(message.content) ? "awaiting_user" : "done";
            this.remember(text, message.content);
            timing.end({ answer: true });
            let answer = message.content;
            if (!dialogue && desktopAsText(answer)) {
              const hint =
                "The model sent steps as text, so nothing ran. Choose a model with tool calls.";
              answer += "\n\n" + (this.tr?.(hint) ?? hint);
            }
            this.done(answer, true);
            return;
          }
          const allCalls = message.tool_calls;
          if (dialogue || !Array.isArray(allCalls) || allCalls.length > 20)
            throw Error("Unsupported tool request.");
          // plan calls only write the contract and todo list. They never act.
          const planResults = new Map();
          let finish = null;
          for (const call of allCalls) {
            if (!state || call?.function?.name !== "plan") continue;
            if (typeof call.id !== "string" || seen.has(call.id))
              throw Error("Paused · Duplicate tool request.");
            seen.add(call.id);
            let args = {};
            try {
              args = JSON.parse(call.function.arguments);
            } catch {
              // An unreadable plan saves nothing and the model is told so.
            }
            planResults.set(call.id, state.setPlan(args));
            if (typeof args?.finish === "string" && args.finish.trim())
              finish = { id: call.id, answer: args.finish.trim() };
            this.persist?.store?.event(state.id, "plan", {
              conditions: state.contract.length,
              todo: state.todo.length,
            });
          }
          const calls = allCalls.filter(
            (c) => !state || c?.function?.name !== "plan",
          );
          if (finish)
            timing.note({ finish: calls.length ? "acting" : "early" });
          const replies = (reply) =>
            allCalls.map((call) => ({
              role: "tool",
              tool_call_id: call.id,
              content: planResults.get(call.id) ?? reply(call),
            }));
          if (!calls.length) {
            messages.at(-1).content.splice(1);
            messages.push(message, ...replies(() => ""));
            this.persist?.store?.save(state);
            continue;
          }
          // Validate the entire response before the first input.
          const batches = calls.map((call) => {
            if (!call?.id || !native.supports(driverTools, call.function?.name))
              throw Error("Unsupported tool request.");
            if (typeof call.id !== "string" || seen.has(call.id))
              throw Error("Paused · Duplicate tool request.");
            seen.add(call.id);
            let parsed;
            try {
              parsed = JSON.parse(call.function.arguments);
            } catch {
              throw Error("Invalid tool arguments from " + label + ".");
            }
            // A plan that breaks a rule (say a native tool mixed with other
            // steps) ran nothing, so the model may fix it, twice per request.
            try {
              return native.actions(driverTools, call.function.name, parsed);
            } catch (e) {
              if (rejected >= 2) throw e;
              return { rejected: e.message };
            }
          });
          const invalid = batches.find((b) => b.rejected);
          if (invalid) {
            rejected++;
            messages.at(-1).content.splice(1);
            messages.push(
              message,
              ...replies(
                () =>
                  "Rejected, nothing ran: " +
                  invalid.rejected +
                  ". Send one valid tool call.",
              ),
            );
            continue;
          }
          // Calls run in order, each against the checks of a single call. The
          // first one that is held, fails to run or leaves a result to look at
          // ends the message: the later calls assumed it had worked.
          const results = new Map();
          const ran = new Set();
          for (const [n, batch] of batches.entries()) {
            const read = readOnly(batch);
            if (!read && steps >= allowed) break;
            const held = this.hold(state, batch, read);
            if (held) {
              results.set(calls[n].id, held);
              break;
            }
            ran.add(calls[n].id);
            if (!read) {
              steps++;
              const marks = pointing(batch);
              if (!marks) inputs += batch.length;
              if (state) {
                state.steps++;
                if (marks) state.pointed = (state.pointed || 0) + 1;
              }
            }
            state?.note(persistence.describe(batch, stepName), message.content);
            // Write ahead: an intent with no matching done is an unknown
            // outcome.
            const key = persistence.logIntent(
              this.persist?.store,
              state,
              batch,
              { tool: stepName(batch[0]), read },
            );
            const result = await timing.time("act", () => this.act(batch));
            if (turn.signal.aborted) return;
            this.persist?.store?.event(state?.id, "action_done", { key });
            if (state) this.persist?.store?.save(state);
            results.set(calls[n].id, result || "Executed");
            const mark = batch[0]?.action === "annotate" ? batch[0] : null;
            if (mark) drawn = mark.drawn !== false;
            // The model said these marks finish the request, and they are all
            // up. Asking it again would only have it draw them once more.
            if (
              state &&
              mark?.done &&
              mark.drawn &&
              n === batches.length - 1 &&
              onlyShown(state, inputs, true)
            ) {
              const answer = mark.say || (this.tr?.("Done") ?? "Done");
              state.status = "done";
              this.history = [
                ...this.history,
                { role: "user", content: text || "Previous spoken request" },
                { role: "assistant", content: answer },
              ].slice(-8);
              timing.note({ tool: calls[n].function?.name, ran });
              timing.end({ answer: true });
              this.done(answer, true);
              return;
            }
            // A client that can't tell gets a new screen after every call.
            if (this.needsScreen?.() ?? true) break;
          }
          timing.note({
            tool: calls[0].function?.name,
            calls: calls.length,
            ran: ran.size,
          });
          // The model expects this reply to complete the task. Review it now
          // instead of asking the model to look first. Anything but a clear
          // yes goes on as usual and doesn't use up a retry.
          if (
            finish &&
            state.contract.length &&
            state.early < persistence.RETRIES &&
            !this.bound &&
            !asks(finish.answer) &&
            calls.every((c) => ran.has(c.id)) &&
            // Several steps that end on an unclear result were cut short.
            !(batches.at(-1).length > 1 && this.needsScreen?.())
          ) {
            state.early++;
            const verdict = await this.finishEarly(
              state,
              finish.answer,
              turn.signal,
            );
            if (turn.signal.aborted) return;
            this.persist?.store?.event(state.id, "verify", {
              ok: verdict.ok,
              early: true,
              ...(verdict.unavailable ? { unavailable: true } : {}),
            });
            if (verdict.ok) {
              state.status = "done";
              this.remember(text, finish.answer);
              timing.end({ answer: true, early: true });
              this.done(finish.answer, true);
              return;
            }
            if (!verdict.unavailable)
              planResults.set(finish.id, persistence.sendBack(verdict));
          }
          messages.at(-1).content.splice(1);
          messages.push(
            message,
            ...replies((call) => results.get(call.id) ?? skipped),
          );
        }
        if (turn.signal.aborted) return;
        if (!state)
          throw Error(
            "Stopped · Step limit. 20 steps without finishing. Check the window and ask again.",
          );
        state.status = "paused";
        throw Error(persistence.budget(state));
      } catch (e) {
        if (state) state.status = turn.signal.aborted ? "paused" : "failed";
        throw e;
      } finally {
        if (state) {
          if (state.status === "running") state.status = "paused";
          this.persist?.store?.save(state);
        }
      }
    } catch (e) {
      timing.end({ error: String(e?.message).slice(0, 120) });
      if (turn.signal.aborted) return;
      this.fail(
        e?.name === "TimeoutError" ||
          e instanceof IncompleteResponseError ||
          e instanceof CutOffError
          ? this.failure(e)
          : e.message,
      );
    }
  }
  // Text for the model when this call must not run. Throws to end the task.
  hold(state, steps, read) {
    if (!state) return null;
    // One action needs no plan. The second one is sent back once for it.
    // Pointing at something needs none.
    if (
      state.steps > (state.pointed || 0) &&
      !state.contract.length &&
      !state.nudged &&
      !read &&
      !pointing(steps)
    ) {
      state.nudged = true;
      return persistence.planFirst;
    }
    if (state.discards(steps)) return persistence.keepShape;
    // The same action again and again is no progress: replan, then stop.
    const loop = state.repeat(persistence.hash(steps));
    if (loop === "stop") throw Error(persistence.noProgress);
    return loop && persistence.replan;
  }
  remember(request, answer) {
    this.history = [
      ...this.history,
      { role: "user", content: request || "Previous spoken request" },
      { role: "assistant", content: answer },
    ].slice(-8);
  }
  // The same screen goes to the reviewer and to the input checks, which would
  // otherwise still wait for a look at the last action's result.
  async finishEarly(state, answer, signal) {
    const url = await timing.time("frame", () => this.frame());
    if (signal.aborted || !url) return { ok: false, unavailable: true };
    await this.observe?.(url, false);
    if (signal.aborted) return { ok: false, unavailable: true };
    return this.verifyDone(state, answer, signal, url);
  }
  // The done-gate for "finish": file checks first, then a fresh screenshot and
  // a separate, sceptical judge call for the rest.
  verifyDone(state, claim, signal, seen) {
    this.status(this.tr?.("Checking the result…") ?? "Checking the result…");
    const ask = this.reviewer(state, signal, seen);
    return timing.time("review", () =>
      persistence.review(state, claim, ask, signal),
    );
  }
  // A separate request with a fresh screenshot and none of the conversation.
  // `seen` is a screenshot that was taken for this review already.
  reviewer(state, signal, seen) {
    const endpoint = this.constructor.endpoint ?? this.endpoint;
    return async (request) => {
      // In background-window mode the image is only a placeholder.
      if (this.bound) return null;
      const url = seen || (await this.frame());
      if (signal.aborted || !url) return null;
      const { system, prompt, frame } = await reviewView(
        this.persist,
        request,
        url,
      );
      const res = await requestModel(this.request, endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
        headers: {
          ...(this.key ? { Authorization: "Bearer " + this.key } : {}),
          "Content-Type": "application/json",
          ...this.constructor.headers,
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: system },
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: frame } },
              ],
            },
          ],
          ...this.options?.(),
        }),
      });
      if (!res.ok) return null;
      const body = await res.json();
      if (body?.usage) {
        state.tokens += spend(body.usage);
        this.usage?.(body.usage);
      }
      return body?.choices?.[0]?.message?.content;
    };
  }
  failure(error) {
    const text = requestFailure(error);
    const values = { provider: this.constructor.label };
    return (
      this.tr?.(text, values) ?? text.replace("{provider}", values.provider)
    );
  }
  interrupt() {
    this.turn?.abort();
    this.speech.reset();
    this.cancel();
  }
  close() {
    this.closed = true;
    this.turn?.abort();
    this.speech.reset();
    this.history = [];
  }
  fail(message) {
    if (this.closed) return;
    this.close();
    this.error(message);
  }
}
module.exports = ChatCompletions;
