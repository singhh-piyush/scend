const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const { Parakeet, engine, files, fileUrl } = require("../app/parakeet");
const { createServer, readWave } = require("../app/parakeet-host");
const { speechLanguage } = require("../app/languages");
const { wave } = require("../app/speech");

const sha = (data) => crypto.createHash("sha256").update(data).digest("hex");
const clip = (bytes, rate) =>
  Buffer.from(wave(bytes, rate).split(",")[1], "base64");

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-parakeet-"));
  const bodies = {
    "https://registry.npmjs.org/x.tgz": Buffer.from("engine archive"),
    "https://huggingface.co/a.onnx": Buffer.from("model bytes"),
  };
  const pin = (url) => ({ size: bodies[url].length, sha256: sha(bodies[url]) });
  const [archive, model] = Object.keys(bodies);
  const pins = {
    engine: { url: archive, ...pin(archive), files: { "x.node": sha("node") } },
    files: { "a.onnx": pin(model) },
    fileUrl: (name) => "https://huggingface.co/" + name,
  };
  const fetched = [];
  const children = [];
  const parakeet = new Parakeet(dir, {
    pins,
    threads: 2,
    fetch: async (url) => {
      fetched.push(url);
      return new Response(bodies[url]);
    },
    extract: async (_, into, entries) => {
      assert.deepEqual(entries, ["package/x.node"]);
      fs.mkdirSync(path.join(into, "package"));
      fs.writeFileSync(path.join(into, "package", "x.node"), "node");
    },
    fork: () => {
      const child = Object.assign(new EventEmitter(), {
        sent: [],
        postMessage: (message) => child.sent.push(message),
        kill: () => setTimeout(() => child.emit("exit"), 20),
      });
      children.push(child);
      return child;
    },
  });
  return { dir, parakeet, bodies, fetched, children };
}

test("the pins name the official sources and real hashes", () => {
  assert.match(
    engine.url,
    /^https:\/\/registry\.npmjs\.org\/sherpa-onnx-win-x64\/-\/sherpa-onnx-win-x64-[\d.]+\.tgz$/,
  );
  assert.match(
    fileUrl("tokens.txt"),
    /^https:\/\/huggingface\.co\/csukuangfj\/[\w.-]+\/resolve\/[0-9a-f]{40}\/tokens\.txt$/,
  );
  for (const hash of [
    engine.sha256,
    ...Object.values(engine.files),
    ...Object.values(files).map((f) => f.sha256),
  ])
    assert.match(hash, /^[0-9a-f]{64}$/);
});

test("Parakeet installs, starts once and leaves its port when stopped", async () => {
  const { dir, parakeet, fetched, children } = fixture();
  const seen = [];
  await parakeet.install("parakeet", { progress: (p) => seen.push(p) });
  assert.equal(fetched.length, 2);
  assert.deepEqual(seen.at(-1), { received: 25, total: 25 });
  assert.equal(await parakeet.installed(), true);
  await parakeet.start();
  await parakeet.start();
  assert.equal(children.length, 1);
  assert.deepEqual(children[0].sent, [{ dir, port: 8178, threads: 2 }]);
  let gone = false;
  children[0].once("exit", () => (gone = true));
  await parakeet.stop();
  assert.equal(gone, true);
  // Everything is here already.
  await parakeet.install("parakeet");
  assert.equal(fetched.length, 2);
});

test("a wrong download or a changed file never runs", async () => {
  const bad = fixture();
  bad.bodies["https://huggingface.co/a.onnx"] = Buffer.from("model bytez");
  await assert.rejects(bad.parakeet.install("parakeet"), {
    code: "DOWNLOAD_CHECKSUM",
  });
  await assert.rejects(bad.parakeet.start(), /isn’t installed/);
  const { parakeet, children } = fixture();
  await parakeet.install("parakeet");
  fs.writeFileSync(path.join(parakeet.bin, "x.node"), "edon");
  await assert.rejects(parakeet.start(), { code: "DOWNLOAD_CHECKSUM" });
  assert.equal(children.length, 0);
});

test("the server answers like whisper-server, one clip at a time", async (t) => {
  const heard = [];
  let release;
  const first = new Promise((r) => (release = r));
  const server = createServer(async (wav) => {
    heard.push(wav.samples.length);
    if (heard.length === 1) await first;
    return "Open Notepad.";
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  assert.deepEqual(await (await fetch(url + "/health")).json(), {
    status: "ok",
  });
  const send = (samples, options) => {
    const form = new FormData();
    form.append("file", new Blob([clip(Buffer.alloc(samples * 2), 16000)]));
    form.append("language", "en");
    return fetch(url + "/inference", {
      method: "POST",
      body: form,
      ...options,
    });
  };
  const one = send(100);
  while (!heard.length) await new Promise((r) => setTimeout(r, 5));
  // Dropped while it waits, so it is never read.
  const control = new AbortController();
  const two = send(200, { signal: control.signal });
  await new Promise((r) => setTimeout(r, 50));
  control.abort();
  await assert.rejects(two);
  const three = send(300);
  await new Promise((r) => setTimeout(r, 50));
  release();
  assert.deepEqual(await (await one).json(), { text: "Open Notepad." });
  assert.equal((await three).status, 200);
  assert.deepEqual(heard, [100, 300]);
  // Web pages can't use it.
  const page = await send(100, { headers: { origin: "https://example.com" } });
  assert.equal(page.status, 403);
  const bad = await fetch(url + "/inference", { method: "POST", body: "x" });
  assert.equal(bad.status, 400);
});

test("a clip keeps its rate and its samples", () => {
  const bytes = Buffer.alloc(4);
  bytes.writeInt16LE(16384, 0);
  bytes.writeInt16LE(-32768, 2);
  const { sampleRate, samples } = readWave(clip(bytes, 24000));
  assert.equal(sampleRate, 24000);
  assert.deepEqual([...samples], [0.5, -1]);
  assert.throws(() => readWave(Buffer.from("RIFF")), /WAV/);
});

test("Parakeet only takes the languages it knows", () => {
  assert.equal(speechLanguage("en", "parakeet"), "en");
  assert.equal(speechLanguage("auto", "parakeet"), "auto");
  assert.equal(speechLanguage("pt-BR", "parakeet"), "pt");
  assert.equal(speechLanguage("hi", "parakeet"), null);
  assert.equal(speechLanguage("hi", "base"), "hi");
  assert.equal(speechLanguage("ig", undefined), null);
});
