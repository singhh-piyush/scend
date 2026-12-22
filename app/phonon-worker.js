// Phonon's worker thread (phonon.js): text in, 24 kHz mono PCM16 out, one
// piece of 80 ms at a time. The engine is WebAssembly and opens no
// connections; it reads only the files it is given.
const { parentPort, workerData, Worker } = require("node:worker_threads");
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");

// How far speech may run ahead of listening. A stopped reply then wastes
// little work, and the player's queue stays short.
const AHEAD = 15;
// Phonon's defaults. A fixed seed gives a text the same sound every time.
const TEMPERATURE = 0.3;
const SEED = 4242424242424242n;

const cancelled = new Set();
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// A file changed since its download never reaches the engine.
function read({ path, sha256 }) {
  const bytes = fs.readFileSync(path);
  if (crypto.createHash("sha256").update(bytes).digest("hex") !== sha256)
    throw Error("The voice files changed. Download them again.");
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// The engine starts its helper threads as a browser's Web Workers.
globalThis.self = globalThis;
globalThis.addEventListener = () => {};
globalThis.Worker = class {
  constructor(url) {
    this.worker = new Worker(require.resolve("./phonon-thread"), {
      workerData: url.href,
      env: {},
    });
  }
  postMessage(message) {
    this.worker.postMessage(message);
  }
  addEventListener(_, fn) {
    this.worker.on("message", (data) => fn({ data }));
  }
  removeEventListener() {}
};

async function load() {
  const wasm = await import("phonon-tts/raw-threads");
  wasm.initSync({
    module: fs.readFileSync(
      require.resolve("phonon-tts/wasm-threads/phonon_tts_bg.wasm"),
    ),
  });
  // Three threads in all, as the package does: more costs more than it saves.
  const helpers = Math.min(3, os.availableParallelism()) - 1;
  if (helpers > 0) {
    await wasm.initThreadPool(helpers);
    wasm.start_cpu_pool(helpers);
  }
  const { weights, tokenizer, config } = workerData.files;
  return wasm.Model.load(
    read(weights),
    read(tokenizer),
    read(config),
    "q8",
    "en",
    undefined,
    undefined,
    "cpu",
  );
}

const loading = load();
loading.catch(() => {});
const added = new Map();
async function voiceIndex(model, name) {
  if (!added.has(name)) {
    added.set(name, model.add_voice(read(workerData.voices[name])));
    await model.flush();
  }
  return added.get(name);
}

function pcm16(samples) {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++)
    out[i] = Math.max(-1, Math.min(1, samples[i])) * 32767;
  return new Uint8Array(out.buffer);
}

async function speak({ id, text, voice }) {
  const model = await loading;
  const index = await voiceIndex(model, voice);
  // A warm-up: the model and the voice are ready.
  if (!text) return;
  const rate = model.sample_rate();
  model.start_generation(index, text, TEMPERATURE, SEED);
  const start = performance.now();
  let seconds = 0;
  try {
    while (!cancelled.has(id) && model.next_chunk() !== undefined)
      while (!cancelled.has(id)) {
        const samples = await model.generation_step();
        if (!samples) break;
        seconds += samples.length / rate;
        const pcm = pcm16(samples);
        parentPort.postMessage({ id, pcm }, [pcm.buffer]);
        // Also lets a cancel message in.
        await new Promise(setImmediate);
        while (
          !cancelled.has(id) &&
          seconds - (performance.now() - start) / 1000 > AHEAD
        )
          await delay(100);
      }
  } finally {
    model.stop_generation();
  }
}

// One reply at a time, in order.
let turn = Promise.resolve();
parentPort.on("message", (message) => {
  if (message.cancel) return cancelled.add(message.cancel);
  turn = turn
    .then(() => (cancelled.has(message.id) ? null : speak(message)))
    .then(
      () => parentPort.postMessage({ id: message.id, end: true }),
      (e) =>
        parentPort.postMessage({
          id: message.id,
          error: String(e?.message || e),
        }),
    )
    .finally(() => cancelled.delete(message.id));
});
