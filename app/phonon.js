// Phonon by Gradium: a natural English voice that runs on this computer. The
// engine is WebAssembly from the phonon-tts package. The model and the voices
// come from Hugging Face on request and are checked against the SHA-256
// hashes pinned here. Speech is made in a worker thread (phonon-worker.js).
const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { download } = require("./download");
const { languageCode } = require("./languages");
const { files, voices } = require("./phonon-files");

const IDLE = 5 * 60000;

function voiceFor(config) {
  return Object.hasOwn(voices, config.phononVoice)
    ? config.phononVoice
    : Object.keys(voices)[0];
}

// Phonon only speaks English and mispronounces the rest, so other replies
// stay with the system voice.
const english =
  /\b(?:the|and|is|are|was|were|you|your|i|it|its|this|that|to|of|for|with|not|now|here|there|have|has|what|can|can’t|can't|done|opened|open|in|on)\b/gi;
const others =
  /(?<!\p{L})(?:el|los|las|que|está|para|una|por|le|les|des|est|dans|vous|une|pour|der|die|das|und|ist|nicht|ein|eine|não|você|uma|com|os|il|che|di|per|sono|het|een|niet|van|och|är|att|det|jest|nie|się|ve|bir|için)(?!\p{L})/giu;
function speaks(text, language) {
  const code = languageCode(language);
  if (code !== "auto") return code.split("-")[0] === "en";
  const letters = text.match(/\p{L}/gu)?.length || 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length || 0;
  if (latin < letters * 0.9) return false;
  return (
    (text.match(others)?.length || 0) <= (text.match(english)?.length || 0)
  );
}

class Phonon {
  constructor(
    dir,
    {
      fetch = globalThis.fetch,
      pins = { files, voices },
      idle = IDLE,
      createWorker = (workerData) =>
        new Worker(require.resolve("./phonon-worker"), {
          workerData,
          stdout: true,
          stderr: true,
          env: {},
        }),
    } = {},
  ) {
    this.dir = dir;
    this.fetch = fetch;
    this.pins = pins;
    this.idle = idle;
    this.createWorker = createWorker;
    this.jobs = new Map();
    this.nextId = 0;
  }
  // Every file with its pin: the model's own and one per voice.
  get all() {
    return [
      ...Object.values(this.pins.files),
      ...Object.values(this.pins.voices),
    ];
  }
  get size() {
    return this.all.reduce((sum, pin) => sum + pin.size, 0);
  }
  file(pin) {
    return path.join(this.dir, pin.file);
  }
  // Present and the right size. The worker checks the hashes.
  async installed() {
    for (const pin of this.all) {
      const stat = await fsp.stat(this.file(pin)).catch(() => null);
      if (!stat?.isFile() || stat.size !== pin.size) return false;
    }
    return true;
  }
  install({ signal, progress } = {}) {
    return (this.installing ??= (async () => {
      const total = this.size;
      let done = 0;
      this.close();
      for (const pin of this.all) {
        await download(pin.url, this.file(pin), pin, {
          fetch: this.fetch,
          signal,
          progress: (received) =>
            progress?.({ received: done + received, total }),
        });
        done += pin.size;
      }
      progress?.({ received: total, total });
    })().finally(() => {
      this.installing = null;
    }));
  }
  // Loads the model and the voice ahead of a reply, so speech starts sooner.
  warm(voice) {
    if (!this.worker) this.start()?.postMessage({ id: ++this.nextId, voice });
  }
  start() {
    if (this.installing) return null;
    this.rest();
    if (this.worker) return this.worker;
    const place = (pin) => ({ path: this.file(pin), sha256: pin.sha256 });
    const worker = (this.worker = this.createWorker({
      files: Object.fromEntries(
        Object.entries(this.pins.files).map(([k, pin]) => [k, place(pin)]),
      ),
      voices: Object.fromEntries(
        Object.entries(this.pins.voices).map(([k, pin]) => [k, place(pin)]),
      ),
    }));
    worker.on("message", ({ id, pcm, error }) => {
      const job = this.jobs.get(id);
      if (!job) return;
      if (pcm) return job.audio(Buffer.from(pcm).toString("base64"));
      job.finish(error && Error(error));
    });
    const gone = (error) => {
      if (this.worker === worker) this.close(error);
    };
    worker.on("error", gone);
    worker.on("exit", () => gone());
    worker.unref?.();
    return worker;
  }
  // Frees the model's memory after a while without speech.
  rest() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.jobs.size) this.rest();
      else this.close();
    }, this.idle);
    this.timer.unref?.();
  }
  // Calls audio(base64) with 24 kHz mono PCM16 as it is made.
  speak(text, { voice, signal, audio }) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      const worker = this.start();
      if (!worker) return reject(Error("Speech unavailable"));
      const id = ++this.nextId;
      const cancel = () => {
        worker.postMessage({ cancel: id });
        finish(signal.reason);
      };
      const finish = (error) => {
        this.jobs.delete(id);
        signal.removeEventListener("abort", cancel);
        if (error) reject(error);
        else resolve();
      };
      this.jobs.set(id, { audio, finish });
      signal.addEventListener("abort", cancel, { once: true });
      worker.postMessage({ id, text, voice });
    });
  }
  close(error = Error("Speech unavailable")) {
    clearTimeout(this.timer);
    const worker = this.worker;
    this.worker = null;
    for (const job of [...this.jobs.values()]) job.finish(error);
    worker?.terminate();
  }
}

module.exports = { Phonon, speaks, voiceFor, voices, files };
