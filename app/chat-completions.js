const { requestModel } = require("./live-recovery");
const { unconfirmed, skipped } = require("./turn-result");
const native = require("./driver-tools");
const { conversation } = require("./conversation");
const { Speech, noTranscript, beginUtterance } = require("./speech");
const { readMessage, IncompleteResponseError } = require("./chat-stream");
const { instructions } = require("./realtime");
const { tool, narrateTool, validate, LocalCommands } = require("./commands");
const timing = require("./step-timing");
const { toolName } = require("./tasks");
const { readTools } = require("./approvals");

// A native read (list_windows, get_window_state…) only looks. It never
// counts as a step, so a model that checks its work isn't stopped for it.
const readOnly = (batch) =>
  Array.isArray(batch) &&
  batch.length === 1 &&
  batch[0]?.action === "cua" &&
  readTools.has(toolName(batch[0]));
// At most 20 steps that act, and 40 model requests in all.
const STEPS = 20,
  REQUESTS = 40;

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
        { role: "system", content: instructions + "\n" + this.preferences },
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
      for (let i = 0; i < REQUESTS && steps < STEPS; i++) {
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
            { type: "image_url", image_url: { url } },
          ];
          messages.push({ role: "user", content });
        }
        const tools = dialogue
          ? []
          : (await (this.nativeCatalog?.current?.() ?? this.nativeCatalog)) || [
              tool,
              narrateTool,
            ];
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
              label + " returned " + res.status + ". Check model availability.",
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
        const calls = message.tool_calls;
        // Only the first call of a message runs (the rest are skipped), so
        // it is the step. Extra calls don't count.
        if (dialogue || !Array.isArray(calls) || calls.length > 20)
          throw Error("Unsupported tool request.");
        // Validate the entire response before the first input. Subsequent
        // tools were planned against the same snapshot. Request a fresh plan
        // rather than applying stale coordinates or discarding the turn.
        const batches = calls.map((call) => {
          if (!call?.id || !native.supports(tools, call.function?.name))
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
            return native.actions(tools, call.function.name, parsed);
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
            ...calls.map((call) => ({
              role: "tool",
              tool_call_id: call.id,
              content:
                "Rejected, nothing ran: " +
                invalid.rejected +
                ". Send one valid tool call.",
            })),
          );
          continue;
        }
        timing.note({ tool: calls[0].function?.name, calls: calls.length });
        if (!readOnly(batches[0])) steps++;
        const result = await timing.time("act", () => this.act(batches[0]));
        if (turn.signal.aborted) return;
        messages.at(-1).content.splice(1);
        messages.push(
          message,
          ...calls.map((call, index) => ({
            role: "tool",
            tool_call_id: call.id,
            content: index ? skipped : result || "Executed",
          })),
        );
      }
      throw Error(
        "Stopped · Step limit. 20 steps without finishing. Check the window and ask again.",
      );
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
