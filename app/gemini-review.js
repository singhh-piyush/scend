// The done-check for Gemini Live. A Live session can't answer on the side, so
// the reviewer is a second, short session on the same endpoint with the same
// key and model. It sees one screenshot and one prompt, has a single
// function to report with, and closes as soon as it has answered.
const jpeg = "data:image/jpeg;base64,";
const verdictTool = {
  type: "function",
  name: "verdict",
  description: "Report the review. One entry per condition, in order.",
  parameters: {
    type: "object",
    required: ["verdicts"],
    properties: {
      verdicts: {
        type: "array",
        items: {
          type: "object",
          required: ["met", "evidence"],
          properties: {
            met: { type: "boolean" },
            evidence: {
              type: "string",
              description: "What you see, or what is missing.",
            },
          },
        },
      },
    },
  },
};

function geminiReview({
  Socket,
  wire,
  direct,
  frame,
  system,
  prompt,
  signal,
  timeout = 30000,
}) {
  return new Promise((resolve, reject) => {
    if (signal.aborted || !frame?.startsWith(jpeg))
      return reject(Error("Review unavailable"));
    const ws = new Socket(wire.url, {
      headers: wire.headers,
      perMessageDeflate: false,
      handshakeTimeout: 10000,
    });
    let closed = false,
      asked = false,
      reply = "";
    const finish = (text) => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      ws.close();
      // Never pass on the provider's own error text.
      if (text) resolve(text);
      else reject(Error("Review unavailable"));
    };
    const stop = () => finish();
    const timer = setTimeout(stop, timeout);
    signal.addEventListener("abort", stop, { once: true });
    const send = (message) => {
      if (!closed && ws.readyState === 1) ws.send(JSON.stringify(message));
    };
    const setup = () =>
      send(
        wire.setup(
          null,
          [verdictTool],
          system + "\nReport by calling verdict once. Do not speak.",
        ),
      );
    // An error can still arrive after close. Keep listening.
    ws.on("error", stop);
    ws.on("close", stop);
    ws.on("unexpected-response", (_, res) => {
      res.resume();
      stop();
    });
    ws.on("open", () => direct && setup());
    ws.on("message", (data) => {
      if (closed) return;
      let event;
      try {
        event = wire.read(JSON.parse(data));
      } catch {
        return stop();
      }
      if (event.error) return stop();
      if (event.setup) return setup();
      if (event.ready && !asked) {
        asked = true;
        const image = frame.slice(jpeg.length);
        if (!direct) send(wire.image(image));
        for (const message of wire.text(prompt, image)) send(message);
        return;
      }
      const call = event.calls?.find((c) => c.name === verdictTool.name);
      if (call) return finish(JSON.stringify(call.args ?? {}));
      if (event.delta) reply += event.delta;
      if (event.done) finish(reply);
    });
  });
}
module.exports = { geminiReview, verdictTool };
