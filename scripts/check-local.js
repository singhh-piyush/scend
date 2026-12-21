// Opt-in. The real clients get synthetic audio, static fixtures and a recording
// action callback. No microphone, display, credentials or input driver.
process.on("uncaughtException", (e) => {
  console.error(e);
  process.exit(1);
});
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const LocalVision = require("../app/local-vision");
const MiniCPM = require("../app/minicpm");
const { defaults } = require("../app/providers");
const { studioModel } = require("../app/local-services");
const { isLoud } = require("../app/speech");

const fixtures = path.resolve(__dirname, "../test/fixtures");
const now = () => performance.now();
const elapsed = (start) => Math.round(now() - start);
const callbacks = { cancel() {}, arm() {}, status() {}, preferences: "" };
const picture = (bytes, type = "jpeg") =>
  "data:image/" + type + ";base64," + bytes.toString("base64");
const log = (entry) => console.log(JSON.stringify(entry));

const {
  fixtureVersion,
  controls,
  windows,
  score,
  fixture,
} = require("./pointing");
const electron = process.versions.electron ? require("electron") : null;
const limit = Number(process.env.SCEND_TEST_EDGE || 0);
function sample(png) {
  if (!electron || !limit) return picture(png, "png");
  let img = electron.nativeImage.createFromBuffer(png);
  const { width, height } = img.getSize();
  if (Math.max(width, height) > limit)
    img = img.resize(width > height ? { width: limit } : { height: limit });
  return picture(img.toJPEG(78));
}
async function point(provider, model, set) {
  let frame, point, error;
  const client = new LocalVision(null, {
    ...callbacks,
    provider,
    model,
    frame: async () => frame,
    done() {},
    error: (message) => (error = message),
    act: async (steps) => {
      if (steps.length !== 1 || steps[0].action !== "label")
        throw Error("Unexpected action");
      point = [steps[0].x, steps[0].y];
    },
  });
  try {
    frame = picture(fs.readFileSync(path.join(fixtures, "blue.jpg")));
    const start = now();
    await client.ask("point to the blue area");
    log({
      provider,
      model,
      fixtureVersion,
      set: set === "windows" ? "windows" : "scend",
      edge: electron ? limit : 0,
      warmupMs: elapsed(start),
      error,
    });
    for (const [screen, target, box] of set === "windows"
      ? windows
      : controls) {
      const png = fs.readFileSync(fixture(screen));
      frame = sample(png);
      point = null;
      error = undefined;
      const time = now();
      await client.ask("point to the " + target);
      const ms = elapsed(time);
      const { hit } = score(png, box, point);
      log({ screen, target, box, point, hit, ms, error });
    }
  } finally {
    client.close();
  }
}
function phrase(file) {
  const root = process.env.SCEND_TEST_CLIPS;
  if (!root)
    throw Error(
      "Set SCEND_TEST_CLIPS to a synthetic 16 kHz mono PCM16 fixture directory.",
    );
  const bytes = fs.readFileSync(path.join(root, file));
  if (bytes.length > 320000 || bytes.length % 2)
    throw Error("Expected up to ten seconds of PCM16.");
  const blocks = [];
  for (let i = 0; i < bytes.length; i += 640) {
    const part = Buffer.alloc(640);
    bytes.copy(part, 0, i, i + 640);
    blocks.push(part);
  }
  const end = (blocks.findLastIndex(isLoud) + 1) * 20;
  if (!end) throw Error("No speech in the generated clip.");
  return { blocks, end };
}
async function play(client, clip, ms, start, onTick) {
  for (let time = 20; time <= ms; time += 20) {
    await wait(Math.max(0, start + time - now()));
    onTick?.(time);
    client.audio(clip.blocks[time / 20 - 1] || Buffer.alloc(640));
  }
}
async function live() {
  const prompt = "What color is the big circle now? Answer with one word.";
  const clip = phrase("circle.pcm");
  const colors = ["red", "blue", "green", "red", "green", "blue", "red"];
  const images = colors.map((c) =>
    picture(fs.readFileSync(path.join(fixtures, "circle-" + c + ".jpg"))),
  );
  let frame = images[0],
    result,
    start,
    failure;
  const client = new MiniCPM(null, {
    ...callbacks,
    frame: async () => frame,
    done: (text) => {
      result ??= { text, ms: elapsed(start) - clip.end };
    },
    error: (message) => (failure = Error(message)),
  });
  try {
    const setup = now();
    await client.voiceReady();
    log({
      provider: "minicpm",
      readyMs: elapsed(setup),
      prompt,
      lastVoicedMs: clip.end,
    });
    for (let i = 1; i < colors.length; i++) {
      result = null;
      start = now();
      await play(client, clip, 8000, start, (time) => {
        if (failure) throw failure;
        if (time > 2000) frame = images[i];
      });
      const expected = colors[i];
      log({
        from: colors[i - 1],
        expected,
        reply: result?.text ?? null,
        ms: result?.ms ?? null,
        hit: result?.text.toLowerCase().replace(/[^a-z]/g, "") === expected,
      });
    }
  } finally {
    client.close();
  }
}
async function whisper() {
  const prompt = "Scroll down.";
  const clip = phrase("down.pcm");
  log({ provider: "whisper", prompt, lastVoicedMs: clip.end });
  for (let i = 1; i <= 6; i++) {
    let start,
      frames = 0,
      reply;
    const client = new LocalVision(null, {
      ...callbacks,
      provider: "ollama",
      model: defaults.ollama,
      frame: async () => {
        frames++;
        throw Error("Unexpected capture");
      },
      act: async ([step]) => {
        reply = {
          ms: elapsed(start) - clip.end,
          step,
          hit: step.action === "scroll" && step.dy === 600,
        };
      },
      done: (message) => (reply ??= { message, hit: false }),
      error: (message) => (reply = { message, hit: false }),
    });
    try {
      await client.voiceReady();
      start = now();
      await play(client, clip, clip.end + 500, start);
      while (!reply && elapsed(start) < 10000) await wait(25);
      log({
        trial: i,
        frames,
        ...(reply ?? { hit: false, error: "No action" }),
      });
    } finally {
      client.close();
    }
  }
}
async function run(provider, model, set) {
  if (provider === "minicpm") return live();
  if (provider === "whisper") return whisper();
  if (provider === "studio") return point(provider, await studioModel());
  if (provider === "ollama")
    return point(provider, model || defaults.ollama, set);
  throw Error("Choose studio, ollama [model], whisper or minicpm.");
}
(electron ? electron.app.whenReady() : Promise.resolve())
  .then(() => {
    // "windows" picks the harder set, before or after the model. start.js
    // may put a "--" first (see there).
    const args = process.argv.slice(2).filter((a) => a !== "--");
    const set = args.includes("windows") ? "windows" : undefined;
    const [provider, model] = args.filter((a) => a !== "windows");
    return run(provider, model, set);
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => electron?.app.exit(process.exitCode || 0));
