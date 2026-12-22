const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const {
  Whisper,
  supported,
  server,
  models,
  modelUrl,
} = require("../app/whisper-install");

const sha = (data) => crypto.createHash("sha256").update(data).digest("hex");

// Small stand-ins for the real files, with pins that match them.
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-whisper-"));
  const files = { "whisper-server.exe": "exe", "whisper.dll": "dll" };
  const zip = Buffer.from("zip bytes");
  const model = Buffer.from("model bytes");
  const pins = {
    server: {
      url: "https://github.com/x.zip",
      size: zip.length,
      sha256: sha(zip),
      files: Object.fromEntries(
        Object.entries(files).map(([f, c]) => [f, sha(c)]),
      ),
    },
    models: {
      base: { file: "ggml-base.bin", size: model.length, sha256: sha(model) },
    },
    modelUrl: () => "https://huggingface.co/x.bin",
  };
  const fetched = [];
  const bodies = {
    "https://github.com/x.zip": zip,
    "https://huggingface.co/x.bin": model,
  };
  const fetch = async (url) => {
    fetched.push(url);
    return new Response(bodies[url]);
  };
  // Writes the files a real zip would hold.
  const extract = async (_zip, into) => {
    fs.mkdirSync(path.join(into, "Release"), { recursive: true });
    for (const [f, c] of Object.entries(files))
      fs.writeFileSync(path.join(into, "Release", f), c);
  };
  const runs = [];
  const run = (file, args, options) => {
    const child = Object.assign(new EventEmitter(), {
      exitCode: null,
      kill() {
        this.exitCode = 0;
        this.emit("exit");
      },
    });
    runs.push({ file, args, options, child });
    return child;
  };
  const whisper = new Whisper(dir, { fetch, extract, run, pins, threads: 2 });
  return { dir, whisper, fetched, runs, bodies, files };
}

test("the pins name the official sources and real hashes", () => {
  assert.match(
    server.url,
    /^https:\/\/github\.com\/ggml-org\/whisper\.cpp\/releases\/download\/v[\d.]+\/whisper-bin-x64\.zip$/,
  );
  assert.match(
    modelUrl("base"),
    /^https:\/\/huggingface\.co\/ggerganov\/whisper\.cpp\/resolve\/[0-9a-f]{40}\/ggml-base\.bin$/,
  );
  for (const pin of [
    server,
    ...Object.values(models),
    ...Object.values(server.files).map((sha256) => ({ sha256 })),
  ])
    assert.match(pin.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(models), ["base", "small"]);
  assert.equal(supported("win32", "x64"), true);
  assert.equal(supported("linux", "x64"), false);
  assert.equal(supported("win32", "arm64"), false);
});

test("install downloads, checks and starts the server on 127.0.0.1 only", async () => {
  const { whisper, fetched, runs, dir } = fixture();
  const seen = [];
  await whisper.install("base", { progress: (p) => seen.push(p) });
  assert.deepEqual(fetched, [
    "https://github.com/x.zip",
    "https://huggingface.co/x.bin",
  ]);
  assert.equal(await whisper.installed("base"), true);
  assert.deepEqual(seen.at(-1), { received: 20, total: 20 });
  assert.equal(fs.existsSync(path.join(dir, "download")), false);
  await whisper.start("base");
  const [{ file, args, options }] = runs;
  assert.equal(path.basename(file), "whisper-server.exe");
  assert.equal(args[args.indexOf("--host") + 1], "127.0.0.1");
  assert.equal(args[args.indexOf("--port") + 1], "8178");
  assert.equal(options.windowsHide, true);
  await whisper.start("base"); // already running
  assert.equal(runs.length, 1);
  whisper.stop();
  assert.equal(runs[0].child.exitCode, 0);
  // A second install skips the model it already has.
  await whisper.install("base");
  assert.equal(fetched.filter((u) => u.endsWith(".bin")).length, 1);
});

test("a download that doesn't match its pin is never installed", async () => {
  const { whisper, bodies, dir } = fixture();
  bodies["https://huggingface.co/x.bin"] = Buffer.from("model bytez");
  await assert.rejects(whisper.install("base"), { code: "DOWNLOAD_CHECKSUM" });
  assert.equal(await whisper.installed("base"), false);
  assert.equal(
    fs.existsSync(path.join(dir, "models", "ggml-base.bin.part")),
    false,
  );
  // Too long fails as soon as it passes the pinned size.
  const longer = fixture();
  longer.bodies["https://github.com/x.zip"] = Buffer.from("zip bytes and more");
  await assert.rejects(longer.whisper.install("base"), {
    code: "DOWNLOAD_CHECKSUM",
  });
  assert.equal(fs.existsSync(path.join(longer.dir, "bin")), false);
});

test("a changed file stops the server from starting", async () => {
  const { whisper, runs } = fixture();
  await whisper.install("base");
  fs.writeFileSync(path.join(whisper.bin, "whisper.dll"), "DLL");
  await assert.rejects(whisper.start("base"), { code: "DOWNLOAD_CHECKSUM" });
  assert.equal(runs.length, 0);
  await assert.rejects(whisper.start("small"), /isn’t installed/);
});
