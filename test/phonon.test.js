const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { Phonon, speaks, voiceFor, voices, files } = require("../app/phonon");
const { engineFor } = require("../app/reader");
const ReplyAudio = require("../app/speaker");

const sha = (data) => crypto.createHash("sha256").update(data).digest("hex");
function fixture({ broken } = {}) {
  const pin = (file) => ({
    file,
    url: "https://huggingface.co/" + file,
    size: file.length,
    sha256: sha(file),
  });
  const workers = [];
  const phonon = new Phonon(
    fs.mkdtempSync(path.join(os.tmpdir(), "scend-phonon-")),
    {
      pins: {
        files: { weights: pin("model.gguf"), config: pin("config.json") },
        voices: { ann: pin("voices/ann.bin") },
      },
      fetch: async (url) =>
        new Response(
          broken ? "?" : url.slice("https://huggingface.co/".length),
        ),
      createWorker: (data) => {
        const worker = Object.assign(new EventEmitter(), {
          data,
          sent: [],
          postMessage: (m) => worker.sent.push(m),
          terminate: () => (worker.ended = true),
        });
        workers.push(worker);
        return worker;
      },
    },
  );
  return { phonon, workers };
}

test("the voice files are pinned to a commit, with a size and a hash", () => {
  assert.deepEqual(Object.keys(files), ["weights", "tokenizer", "config"]);
  for (const pin of [...Object.values(files), ...Object.values(voices)]) {
    assert.match(
      pin.url,
      /^https:\/\/huggingface\.co\/gradium\/phonon-(31m-en|voices)\/resolve\/[0-9a-f]{40}\//,
    );
    assert.match(pin.sha256, /^[0-9a-f]{64}$/);
    assert(pin.size > 1000);
  }
  const kinds = Object.values(voices).map((v) => v.kind);
  assert(kinds.some((k) => k.startsWith("Female")));
  assert(kinds.some((k) => k.startsWith("Male")));
  assert.equal(voiceFor({}), Object.keys(voices)[0]);
  assert.equal(voiceFor({ phononVoice: "constructor" }), voiceFor({}));
});

test("installs every file with progress, and nothing on a wrong checksum", async () => {
  const { phonon } = fixture();
  assert.equal(await phonon.installed(), false);
  let last;
  await phonon.install({ progress: (p) => (last = p) });
  assert.equal(last.received, last.total);
  assert.equal(await phonon.installed(), true);

  const bad = fixture({ broken: true }).phonon;
  await assert.rejects(bad.install(), { code: "DOWNLOAD_CHECKSUM" });
  assert.equal(await bad.installed(), false);
  assert.deepEqual(fs.readdirSync(bad.dir), []);
});

test("speech arrives in pieces, and a stopped reply sends no more", async () => {
  const { phonon, workers } = fixture();
  phonon.warm("ann");
  const [worker] = workers;
  assert.equal(worker.sent[0].voice, "ann");
  assert.equal(worker.data.files.weights.sha256, sha("model.gguf"));

  const heard = [];
  const control = new AbortController();
  const options = {
    voice: "ann",
    signal: control.signal,
    audio: (data) => heard.push(data),
  };
  const first = phonon.speak("Hi", options);
  const { id } = worker.sent.at(-1);
  worker.emit("message", { id, pcm: new Uint8Array([1, 2]) });
  worker.emit("message", { id, end: true });
  await first;
  assert.deepEqual(heard, ["AQI="]);

  const second = phonon.speak("Again", options);
  const next = worker.sent.at(-1).id;
  control.abort(Error("stopped"));
  await assert.rejects(second, /stopped/);
  assert.deepEqual(worker.sent.at(-1), { cancel: next });
  worker.emit("message", { id: next, pcm: new Uint8Array([1, 2]) });
  assert.equal(heard.length, 1);
  assert.equal(workers.length, 1);
  phonon.close();
  assert(worker.ended);
});

test("a voice that crashes fails the reply and starts afresh next time", async () => {
  const { phonon, workers } = fixture();
  const speech = phonon.speak("Hi", {
    signal: new AbortController().signal,
    audio() {},
  });
  workers[0].emit("error", Error("out of memory"));
  await assert.rejects(speech, /out of memory/);
  phonon.warm("ann");
  assert.equal(workers.length, 2);
  phonon.close();
});

test("only English goes to Phonon", () => {
  for (const text of [
    "Done. I opened Notepad.",
    "Notepad opened",
    "Opened café-menu.pdf",
    "The file 데스크톱 is on your desktop, and I left it open.",
  ])
    assert(speaks(text, "auto"), text);
  for (const text of [
    "메모장을 열었습니다.",
    "已打开记事本。",
    "メモ帳を開きました。",
    "He abierto el Bloc de notas para que puedas escribir.",
    "J’ai ouvert le Bloc-notes pour vous.",
    "Ich habe den Editor geöffnet und die Liste ist fertig.",
  ])
    assert(!speaks(text, "auto"), text);
  assert(speaks("Bonjour", "en"));
  assert(!speaks("Opened Notepad", "fr"));
});

test("once downloaded, Phonon reads unless another voice was chosen", () => {
  assert.equal(engineFor({}, "chatgpt"), "system");
  assert.equal(engineFor({ phonon: true }, "chatgpt"), "phonon");
  const readers = { chatgpt: "system", custom: "gemini-3.8-flash-tts" };
  assert.equal(engineFor({ phonon: true, readers }, "chatgpt"), "system");
  assert.equal(
    engineFor({ phonon: true, readers }, "custom"),
    "gemini-3.8-flash-tts",
  );
});

test("the bar stays speaking between pieces and ends after the last one", async () => {
  const nodes = [];
  const player = new ReplyAudio(() => ({
    state: "running",
    currentTime: 0,
    createBuffer: (_, length) => ({
      duration: length / 24000,
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: () => {
      const node = { connect() {}, disconnect() {}, start() {}, stop() {} };
      nodes.push(node);
      return node;
    },
  }));
  await player.narrate({ pending: true });
  await player.narrate({ pcm: "AQI=" });
  assert.equal(player.pending, false);
  nodes[0].onended();
  assert(player.active);
  await player.narrate({ pcm: "AQI=" });
  await player.narrate({ end: true });
  assert(player.active);
  nodes[1].onended();
  assert(!player.active);
  player.stop();
  await player.narrate({ pcm: "AQI=" });
  assert.equal(nodes.length, 2);
});
