// Opt-in live adapter check. Only two bundled images and fixed instructions
// leave this process. No desktop or microphone, no native input dispatch.
const fs = require("node:fs");
const path = require("node:path");
const { createAgent } = require("../app/agent");
const { Cua } = require("../app/cua");
const { guide } = require("../app/cua-actions");
const { defaults, readKey } = require("../app/providers");

async function scenario(provider, key, model = defaults[provider]) {
  if (!Object.hasOwn(defaults, provider) || provider === "minicpm")
    throw Error("Choose a provider with typed tool support.");
  if (!key && !["chatgpt", "studio", "ollama"].includes(provider))
    throw Error("Configure the provider API key in the environment.");
  const fixture = (color) =>
    "data:image/jpeg;base64," +
    fs
      .readFileSync(path.join(__dirname, "../test/fixtures", color + ".jpg"))
      .toString("base64");
  const frames = [fixture("red"), fixture("blue")];
  const driver = new Cua(
    path.join(__dirname, "../vendor", process.platform + "-" + process.arch),
  );
  // Discovery only. No session, cursor or actual desktop actions.
  const source = { available: driver.available, connect: () => driver.start() };
  const result = Promise.withResolvers();
  let calls = 0,
    waits = 0,
    firstMs,
    observed = false,
    client;
  const start = performance.now();
  const timer = setTimeout(() => result.reject(Error("Timed out.")), 60000);
  try {
    client = createAgent(key, source, {
      model,
      provider,
      preferences: guide,
      baseUrl: process.env.SCEND_CUSTOM_BASE_URL,
      frame: async () => {
        if (calls === 1) observed = true;
        return frames[Number(calls > 0)];
      },
      status() {},
      arm() {},
      cancel() {},
      act: async (steps) => {
        // Waiting for another observation has no side effect. Still fail
        // repeated labels, extra inputs or an unbounded polling loop.
        const actions = steps.filter((s) => s.action !== "wait");
        waits += steps.length - actions.length;
        if (waits > 2) return result.reject(Error("Too many waits"));
        if (!actions.length) return "Fresh screen attached.";
        const first = actions[0];
        if (
          ++calls !== 1 ||
          actions.length !== 1 ||
          first.action !== "label" ||
          !/\bred\b/i.test(first.text)
        )
          return result.reject(
            Error(
              "Unexpected action #" +
                calls +
                " (" +
                steps.length +
                " steps, " +
                first?.action +
                ", " +
                (first?.text?.match(/red|blue|rouge|bleu/i)?.[0] ||
                  "no color") +
                ")",
            ),
          );
        firstMs = Math.round(performance.now() - start);
        return "Label shown. Inspect the new screen. Reply with its new background color only.";
      },
      error: (message) =>
        result.reject(
          Error(
            "Provider check failed: " +
              (String(message).match(
                /(sign in|unknown tool|timed out|invalid schema|invalid tool|unsupported|unexpected action|validation|connection|authentication|permission|quota|unavailable|model|interrupted|context window|too large|too long|invalid request|disconnected|invalid_function_parameters|invalid)/i,
              )?.[0] || "unclassified error"),
          ),
        ),
      done: (text) => {
        if (calls === 1 && observed && /\bblue\b/i.test(text)) result.resolve();
        else
          result.reject(Error("Expected one red label and a blue follow-up."));
      },
    });
    const question =
      "Use the desktop tool to display exactly one label at the center of the screen with the current background color in English. Then inspect the updated screenshot and answer with its new background color in English. Never add a second label.";
    client.ask(question).catch(() => result.reject(Error("Request failed.")));
    await result.promise;
    return {
      provider,
      calls,
      waits,
      firstMs,
      elapsedMs: Math.round(performance.now() - start),
    };
  } finally {
    clearTimeout(timer);
    client?.close();
    await driver.close();
  }
}
if (require.main === module) {
  const [, , provider, model] = process.argv;
  scenario(provider, readKey(provider, {}, null), model)
    .then(console.log)
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
module.exports = { scenario };
