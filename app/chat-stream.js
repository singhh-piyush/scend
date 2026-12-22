const { createParser } = require("eventsource-parser");
// One event may hold this much, and a whole reply maxStream. Gateways wrap
// each token in 200 bytes or more, so a long drawing alone passes 1 MB.
const maxBytes = 1024 * 1024;
const maxStream = 32 * maxBytes;

class IncompleteResponseError extends Error {}
// The reply hit the model's length limit. Asking again would hit it again.
class CutOffError extends Error {
  constructor() {
    super("The model reached its reply limit.");
  }
}

function invalid() {
  throw Error("The model sent an invalid response.");
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    // JSON parse errors can include private text from the model.
    invalid();
  }
}

const object = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);

// SSE events end on a blank line. A transport chunk can split a UTF-8
// character, a CRLF, a field, or the middle of a tool argument.
async function* events(body, signal, onUsage, onData) {
  if (!body?.getReader) invalid();
  const reader = body.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  signal?.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let open = 0; // bytes since the last whole event
  let trailingCR = false;
  const messages = [];
  const parser = createParser({ onEvent: (message) => messages.push(message) });
  try {
    while (true) {
      signal?.throwIfAborted();
      let chunk;
      try {
        chunk = await reader.read();
      } catch (error) {
        // A read can reject with AbortError even when the deadline fired.
        signal?.throwIfAborted();
        if (error?.name === "TimeoutError") throw error;
        // A dropped connection is an early end, just like EOF before a finish.
        break;
      }
      signal?.throwIfAborted();
      const { done, value } = chunk;
      if (done) break;
      onData?.();
      size += value.byteLength;
      open += value.byteLength;
      if (size > maxStream) throw Error("The model response was too large.");
      let text = decoder.decode(value, { stream: true });
      if (!text) continue;
      // The parser holds a final CR for a possible LF. A provider can end
      // with CR alone and keep the socket open for accounting events.
      if (trailingCR && text.startsWith("\n")) text = text.slice(1);
      trailingCR = text.endsWith("\r");
      parser.feed(trailingCR ? text + "\n" : text);
      if (messages.length) open = 0;
      if (open > maxBytes) throw Error("The model response was too large.");
      // Some gateways put accounting in a separate event in the same read.
      // Never wait on an open stream once we have a complete answer.
      if (onUsage) {
        for (const { data } of messages) {
          if (!data.includes('"usage"')) continue;
          let accounting;
          try {
            accounting = JSON.parse(data)?.usage;
          } catch {
            continue;
          }
          if (accounting) {
            onUsage(accounting);
            onUsage = undefined;
            break;
          }
        }
      }
      for (const { event, data } of messages) {
        signal?.throwIfAborted();
        if (event?.trim().toLowerCase() === "error")
          throw Error("The model stream failed.");
        if (data.trim() === "[DONE]") return;
        yield parse(data);
      }
      messages.length = 0;
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    // Do not wait for accounting frames, [DONE], or a remote disconnect.
    cancel();
    reader.releaseLock();
  }
}

// One reply can hold several calls. Each fragment names its call by index,
// and a new call always takes the next one. A gateway that omits the index
// sends a single call.
const maxCalls = 20;
function appendTool(calls, part) {
  const index = part?.index === undefined ? 0 : part?.index;
  if (
    !object(part) ||
    !Number.isInteger(index) ||
    index < 0 ||
    index > calls.length ||
    index >= maxCalls ||
    (part.type != null && part.type !== "function")
  )
    throw Error("Unsupported tool request.");
  const call = (calls[index] ??= {
    id: "",
    type: "function",
    function: { name: "", arguments: "" },
  });
  if (part.id != null) {
    if (typeof part.id !== "string" || (call.id && call.id !== part.id))
      throw Error("Unsupported tool request.");
    call.id = part.id;
  }
  const fn = part.function ?? {};
  if (!object(fn)) invalid();
  for (const key of ["name", "arguments"]) {
    if (fn[key] == null) continue;
    if (typeof fn[key] !== "string") invalid();
    call.function[key] += fn[key];
  }
  // Some providers require a signature on the tool in the next turn.
  if (part.extra_content != null) call.extra_content = part.extra_content;
}

async function readMessage(
  response,
  signal,
  onText,
  label = "the model",
  onUsage,
  onTool,
  // How long to wait for token counts sent after the reply, in ms.
  usageWait = 0,
  // Called for every piece that arrives.
  onData,
) {
  const type = response.headers?.get?.("content-type") ?? "";
  if (!/^\s*text\/event-stream\s*(?:;|$)/i.test(type)) {
    signal?.throwIfAborted();
    let result;
    try {
      result = await response.json();
    } catch {
      signal?.throwIfAborted();
      throw Error("Invalid response from " + label + ".");
    }
    signal?.throwIfAborted();
    if (result?.usage) onUsage?.(result.usage);
    const choice = result?.choices?.[0];
    const message = choice?.message;
    if (!message) return message;
    if (choice.finish_reason === "length") throw new CutOffError();
    // Some gateways omit finish_reason. When present, it must match the
    // reply before we save an answer in history or dispatch a tool.
    const expected = message.tool_calls?.length ? "tool_calls" : "stop";
    if (
      !Array.isArray(result.choices) ||
      result.choices.length !== 1 ||
      result.error != null ||
      result.type === "error" ||
      choice.error != null ||
      (choice.index !== undefined && choice.index !== 0) ||
      (choice.finish_reason !== undefined &&
        choice.finish_reason !== expected) ||
      message.error != null ||
      message.refusal ||
      (message.role != null && message.role !== "assistant") ||
      message.function_call != null ||
      (message.tool_calls != null && !Array.isArray(message.tool_calls))
    )
      invalid();
    return message;
  }

  const message = { role: "assistant", content: null };
  const calls = [];
  let generation;
  let counted = !usageWait || !onUsage;
  const tail = new AbortController();
  const stream = events(
    response.body,
    usageWait
      ? AbortSignal.any([tail.signal, ...(signal ? [signal] : [])])
      : signal,
    onUsage &&
      ((usage) => {
        counted = true;
        onUsage(usage);
      }),
    onData,
  );
  for await (const chunk of stream) {
    signal?.throwIfAborted();
    if (chunk?.error != null || chunk?.type === "error")
      throw Error("The model stream failed.");
    if (!Array.isArray(chunk?.choices)) invalid();
    if (!chunk.choices.length) continue; // usage only
    if (chunk.id != null) {
      generation ??= chunk.id;
      if (typeof chunk.id !== "string" || generation !== chunk.id) invalid();
    }
    const [choice] = chunk.choices;
    if (
      chunk.choices.length !== 1 ||
      !object(choice) ||
      choice.error != null ||
      (choice.index !== undefined && choice.index !== 0)
    )
      invalid();
    const delta = choice.delta ?? {};
    if (
      !object(delta) ||
      choice.message != null ||
      delta.error != null ||
      delta.function_call != null ||
      delta.refusal ||
      (delta.role != null && delta.role !== "assistant")
    )
      invalid();

    for (const key of ["content", "reasoning", "reasoning_content"]) {
      if (delta[key] == null) continue;
      if (typeof delta[key] !== "string") invalid();
      message[key] = (message[key] ?? "") + delta[key];
    }
    if (delta.reasoning_details != null) {
      if (!Array.isArray(delta.reasoning_details)) invalid();
      message.reasoning_details ??= [];
      for (const detail of delta.reasoning_details)
        message.reasoning_details.push(detail);
    }
    if (delta.tool_calls != null) {
      if (!Array.isArray(delta.tool_calls))
        throw Error("Unsupported tool request.");
      const before = calls.length;
      for (const part of delta.tool_calls) appendTool(calls, part);
      // Its name comes first, whole, before its arguments.
      if (calls.length > before) onTool?.(calls.at(-1).function.name);
    }
    if (delta.content) onText?.(message.content);
    signal?.throwIfAborted();

    // Even valid JSON may be followed by another tool, an error, or more
    // arguments. Only an explicit, matching finish reason commits the choice.
    if (choice.finish_reason == null) continue;
    if (choice.finish_reason === "length") throw new CutOffError();
    if (calls.length) {
      if (
        choice.finish_reason !== "tool_calls" ||
        new Set(calls.map((call) => call.id)).size !== calls.length ||
        calls.some(
          (call) =>
            !call.id.trim() ||
            !call.function.name.trim() ||
            !object(parse(call.function.arguments)),
        )
      )
        throw Error("Unsupported tool request.");
      message.tool_calls = calls;
    } else if (choice.finish_reason !== "stop") invalid();
    // The reply is complete. Whatever goes wrong from here can't spoil it.
    if (!counted) {
      const timer = setTimeout(() => tail.abort(), usageWait);
      try {
        while (!counted && !(await stream.next()).done);
      } catch {
      } finally {
        clearTimeout(timer);
      }
      signal?.throwIfAborted();
    }
    return message;
  }
  throw new IncompleteResponseError("The model response ended early.");
}

module.exports = { readMessage, IncompleteResponseError, CutOffError };
