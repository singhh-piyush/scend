const { requestModel } = require("./live-recovery");
const { unconfirmed, skipped } = require("./turn-result");
const native = require("./driver-tools");
const { conversation } = require("./conversation");
const { Speech, noTranscript, beginUtterance } = require("./speech");
const { readMessage, IncompleteResponseError } = require("./chat-stream");
const { instructions } = require("./realtime");
const { localTools, validate, LocalCommands } = require("./commands");
const timing = require("./step-timing");
const { toolName } = require("./tasks");
const { readTools } = require("./approvals");
const persistence = require("./persistence");

// A native read (list_windows, get_window_state…) only looks. It never
// counts as a step, so a model that checks its work isn't stopped for it.
const readOnly = (batch) =>
  Array.isArray(batch) &&
  batch.length === 1 &&
  batch[0]?.action === "cua" &&
  readTools.has(toolName(batch[0]));
// Pointing at things or writing next to them changes nothing, so it needs no
// done-contract. A picture does.
const pointing = (batch) =>
  batch.length === 1 &&
  batch[0]?.action === "annotate" &&
  !batch[0].marks.some((m) => ["sketch", "path"].includes(m.kind));
// At most 30 steps that act, and 60 model requests in all. Running out ends
// the task as "budget used up", and "continue" resumes it.
const STEPS = 30,
  REQUESTS = 60;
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
    );
  }
  audio(data) {
    if (!this.closed) this.speech.push(data);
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
      let steps = 0;
      // The done-contract, todo list and resume snapshot of this task.
      const resume = dialogue ? null : this.persist?.takeResume?.();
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
        const stepLimit = state ? STEPS : LEGACY_STEPS;
        for (
          let i = 0;
          i < (state ? REQUESTS : LEGACY_REQUESTS) && steps < stepLimit;
          i++
        ) {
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
          }
          const driverTools = dialogue
            ? []
            : (await (this.nativeCatalog?.current?.() ?? this.nativeCatalog)) ||
              localTools;
          const tools = dialogue
            ? driverTools
            : [...driverTools, ...(state ? [persistence.planTool] : [])];
          if (turn.signal.aborted) return;
          this.status("Thinking…");
          const requestSignal = AbortSignal.any([
            turn.signal,
            AbortSignal.timeout(90000),
          ]);
          const res = await timing
            .time("request", () =>
              requestModel(this.request, endpoint, {
                method: "POST",
                redirect: "error",
                signal: requestSignal,
                headers: {
                  ...(this.key ? { Authorization: "Bearer " + this.key } : {}),
                  "Content-Type": "application/json",
                  ...this.constructor.headers,
                },
                body: JSON.stringify({
                  model: this.model,
                  ...(this.constructor.stream ? { stream: true } : {}),
                  messages,
                  tools: dialogue
                    ? undefined
                    : tools.map(({ type, ...fn }) => ({ type, function: fn })),
                  ...this.options?.(),
                }),
              }),
            )
            .catch((e) => {
              throw Error(this.failure(e));
            });
          if (!res.ok)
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
          const message = await timing.time("response", () =>
            readMessage(
              res,
              requestSignal,
              (partial) => {
                if (!turn.signal.aborted) this.status(partial, true);
              },
              label,
              (usage) => {
                timing.note({
                  tokens: {
                    in: usage?.prompt_tokens,
                    cached: usage?.prompt_tokens_details?.cached_tokens,
                    out: usage?.completion_tokens,
                  },
                });
                this.usage?.(usage);
              },
            ),
          );
          if (turn.signal.aborted) return;
          if (!message) throw Error("No response from " + label + ".");
          if (!message.tool_calls?.length) {
            if (typeof message.content !== "string" || !message.content.trim())
              return unconfirmed(this, seen.size);
            // After acting, a plain-text answer is a request to finish. A
            // question for the person passes through; anything else must pass
            // the done-checks first.
            if (
              state &&
              (steps || state.steps) &&
              !/\?\s*$/.test(message.content.trim())
            ) {
              state.note("answer", "");
              const verdict = await this.verifyDone(
                state,
                message.content,
                turn.signal,
                requestSignal,
              );
              if (turn.signal.aborted) return;
              if (!verdict.ok) {
                messages.at(-1).content.splice(1);
                if (state.retries++ >= persistence.RETRIES) {
                  state.status = "failed";
                  timing.end({ answer: true, gate: "not done" });
                  this.done(
                    "Not done: " +
                      state.unmet().join("; ") +
                      ". Say continue to keep going.",
                    true,
                    "Not done",
                  );
                  return;
                }
                this.persist?.store?.event(state.id, "verify", {
                  ok: false,
                  unmet: state.unmet().length,
                });
                messages.push(message, {
                  role: "user",
                  content:
                    "Not finished. A reviewer checked the screen and these are unmet:\n" +
                    verdict.critique +
                    "\nKeep working on them. Do not claim success until you can see it.",
                });
                continue;
              }
              this.persist?.store?.event(state.id, "verify", { ok: true });
              state.status = "done";
            } else if (state)
              state.status = /\?\s*$/.test(message.content.trim())
                ? "awaiting_user"
                : "done";
            this.history = [
              ...this.history,
              { role: "user", content: text || "Previous spoken request" },
              { role: "assistant", content: message.content },
            ].slice(-8);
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
          // Only the first acting call of a message runs (the rest are skipped),
          // so it is the step. Extra calls don't count.
          if (dialogue || !Array.isArray(allCalls) || allCalls.length > 20)
            throw Error("Unsupported tool request.");
          // plan calls only write the contract and todo list. They never act.
          const planResults = new Map();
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
            this.persist?.store?.event(state.id, "plan", {
              conditions: state.contract.length,
              todo: state.todo.length,
            });
          }
          const calls = allCalls.filter(
            (c) => !state || c?.function?.name !== "plan",
          );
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
          // Validate the entire response before the first input. Subsequent
          // tools were planned against the same snapshot. Request a fresh plan
          // rather than applying stale coordinates or discarding the turn.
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
          // Without a contract the first acting call is sent back once.
          if (
            state &&
            !state.contract.length &&
            !state.nudged &&
            !readOnly(batches[0]) &&
            !pointing(batches[0])
          ) {
            state.nudged = true;
            messages.at(-1).content.splice(1);
            messages.push(
              message,
              ...replies(
                () =>
                  "Nothing ran. Call plan first with 1-6 checkable done-conditions and a short todo, then act.",
              ),
            );
            continue;
          }
          // The same action again and again is no progress: replan, then stop.
          const loop = state?.repeat(persistence.hash(batches[0]));
          if (loop === "stop")
            throw Error(
              "Stopped · No progress. The same action kept being tried. Check the window and ask again.",
            );
          if (loop === "replan") {
            messages.at(-1).content.splice(1);
            messages.push(
              message,
              ...replies(
                () =>
                  "Nothing ran. That exact action was tried " +
                  persistence.REPEATS +
                  " times with no change. Replan: choose a different approach and rewrite your todo with plan.",
              ),
            );
            continue;
          }
          const first = batches[0]?.[0] ?? batches[0];
          const name =
            first?.action === "cua"
              ? toolName(first)
              : first?.action || calls[0].function?.name;
          timing.note({ tool: calls[0].function?.name, calls: calls.length });
          if (!readOnly(batches[0])) {
            steps++;
            if (state) state.steps++;
          }
          state?.note(name, message.content);
          // Write ahead: an intent with no matching done is an unknown outcome.
          const key = persistence.hash([batches[0], state?.steps, Date.now()]);
          this.persist?.store?.event(state?.id, "action_intent", {
            tool: name,
            key,
            risk: persistence.riskOf(name, readOnly(batches[0])),
          });
          const result = await timing.time("act", () => this.act(batches[0]));
          if (turn.signal.aborted) return;
          this.persist?.store?.event(state?.id, "action_done", { key });
          if (state) this.persist?.store?.save(state);
          messages.at(-1).content.splice(1);
          messages.push(
            message,
            ...replies((call) =>
              call === calls[0] ? result || "Executed" : skipped,
            ),
          );
        }
        if (!state)
          throw Error(
            "Stopped · Step limit. 20 steps without finishing. Check the window and ask again.",
          );
        state.status = "paused";
        throw Error(
          "Stopped · Step limit. Budget used up after " +
            state.steps +
            " steps" +
            (state.unmet().length
              ? "; unmet: " + state.unmet().join("; ")
              : "") +
            ". Say continue to resume.",
        );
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
        e?.name === "TimeoutError" || e instanceof IncompleteResponseError
          ? this.failure(e)
          : e.message,
      );
    }
  }
  // The done-gate for "finish": file checks first, then a fresh screenshot and
  // a separate, sceptical judge call for the rest.
  verifyDone(state, claim, signal) {
    const { label } = this.constructor;
    const endpoint = this.constructor.endpoint ?? this.endpoint;
    this.status("Checking the result…");
    const judge = async (conditions) => {
      const unknown = (why) =>
        conditions.map(() => ({ met: false, evidence: why }));
      const url = await this.frame();
      if (signal.aborted) return unknown("Stopped.");
      if (!url) return unknown("No fresh screenshot to check.");
      // Scend's own drawings are never in a screenshot. The review sees them.
      const drawn = await this.persist?.onScreen?.(url);
      try {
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
              { role: "system", content: persistence.judgeSystem },
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text:
                      persistence.judgePrompt(state, claim, conditions) +
                      (drawn ? "\n" + drawn.note : ""),
                  },
                  { type: "image_url", image_url: { url: drawn?.url || url } },
                ],
              },
            ],
            ...this.options?.(),
          }),
        });
        if (!res.ok) return unknown(label + " could not review the result.");
        const body = await res.json();
        return persistence.parseVerdicts(
          body?.choices?.[0]?.message?.content,
          conditions.length,
        );
      } catch (e) {
        if (signal.aborted) throw e;
        return unknown("The review did not complete.");
      }
    };
    return persistence.gate(state, { judge });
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
