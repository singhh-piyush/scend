// One-click local Whisper on Windows. Scend downloads whisper.cpp's server
// from its GitHub release and a speech model from the ggerganov/whisper.cpp
// page on Hugging Face, checks both against the SHA-256 hashes pinned here,
// and runs the server on 127.0.0.1 only. It stops when Scend quits.
//
// The server's files are checked again before every start, so a changed
// file never runs. Other platforms keep the manual setup guide.
const fs = require("node:fs");
const fsp = fs.promises;
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile, spawn } = require("node:child_process");
const { download, ChecksumError } = require("./download");

const server = {
  version: "v1.8.4",
  url: "https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.4/whisper-bin-x64.zip",
  size: 4078768,
  sha256: "74f973345cb52ef5ba3ec9e7e7af8e48cc8c71722d1528603b80588a11f82e3e",
  // The files kept from the zip's Release folder.
  files: {
    "whisper-server.exe":
      "ee35f75fef210e4e33ea9f210d1b14f2f548a11ae309174fb8700c0c5b571e58",
    "whisper.dll":
      "ce1958796ebd9d03aafc56cdc2f04c21f214a9c7623889a0a23bc6c162976e87",
    "ggml.dll":
      "9f2b124cbe1d002dc25de9a5ff9813c4fec7ef9f3bb9f41035fc6b46fb77bfa0",
    "ggml-base.dll":
      "138a2b1a03b7dd757d764f60b39a8b32a08137e21fce4d3d78fbac6c5e716f9d",
    "ggml-cpu.dll":
      "9a74d977527dbac38d96900fd7ce422aebbf96001aff5be6a05d7c547dcb9bcb",
  },
};
// Multilingual models, so every Whisper language works. Base is the default.
const revision = "5359861c739e955e79d9a303bcbc70fb988958b1";
const models = {
  base: {
    file: "ggml-base.bin",
    size: 147951465,
    sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
  },
  small: {
    file: "ggml-small.bin",
    size: 487601967,
    sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
  },
};
const modelUrl = (name) =>
  `https://huggingface.co/ggerganov/whisper.cpp/resolve/${revision}/${models[name].file}`;

function supported(platform = process.platform, arch = process.arch) {
  return platform === "win32" && arch === "x64";
}

async function hashFile(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

// files: [path, { sha256, size }]. Every one is there with the pinned size.
async function present(files) {
  for (const [file, { size }] of files) {
    const stat = await fsp.stat(file).catch(() => null);
    if (!stat?.isFile() || (size != null && stat.size !== size)) return false;
  }
  return true;
}
// Every one is there and unchanged.
async function intact(files) {
  if (!(await present(files))) return false;
  for (const [file, { sha256 }] of files)
    if ((await hashFile(file)) !== sha256) return false;
  return true;
}
// Stops a server. Its port is free once this resolves, or after 3 seconds.
function ended(child) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 3000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill();
  });
}

class Whisper {
  constructor(
    dir,
    {
      fetch = globalThis.fetch,
      run = spawn,
      extract = unpack,
      port = 8178,
      pins = { server, models, modelUrl },
      threads = Math.max(
        1,
        Math.min(8, (os.availableParallelism?.() || 4) - 1),
      ),
    } = {},
  ) {
    this.dir = dir;
    this.pins = pins;
    this.fetch = fetch;
    this.run = run;
    this.extract = extract;
    this.port = port;
    this.threads = threads;
    this.child = null;
    this.installing = null;
  }
  get bin() {
    return path.join(this.dir, "bin");
  }
  modelPath(name) {
    return path.join(this.dir, "models", this.pins.models[name].file);
  }
  serverFiles() {
    return Object.entries(this.pins.server.files).map(([name, sha256]) => [
      path.join(this.bin, name),
      { sha256 },
    ]);
  }
  modelFile(name) {
    return [this.modelPath(name), this.pins.models[name]];
  }
  // Present and the right size. start() checks the hashes.
  async installed(name) {
    if (!this.pins.models[name]) return false;
    return present([...this.serverFiles(), this.modelFile(name)]);
  }
  download(url, dest, pin, signal, progress) {
    return download(url, dest, pin, { fetch: this.fetch, signal, progress });
  }
  async install(name, { signal, progress } = {}) {
    if (!this.pins.models[name]) throw Error("Unknown Whisper model");
    if (this.installing) return this.installing;
    this.installing = (async () => {
      const total = this.pins.server.size + this.pins.models[name].size;
      let done = 0;
      const step = (base) => (received) =>
        progress?.({ received: base + received, total });
      // Changing the model keeps a good server, and it goes on answering
      // while the new model downloads.
      if (!(await intact(this.serverFiles()))) {
        const tmp = path.join(this.dir, "download");
        await fsp.rm(tmp, { recursive: true, force: true });
        const zip = path.join(tmp, "whisper-bin-x64.zip");
        await this.download(
          this.pins.server.url,
          zip,
          this.pins.server,
          signal,
          step(done),
        );
        const unpacked = path.join(tmp, "unpacked");
        await fsp.mkdir(unpacked, { recursive: true });
        await this.extract(
          zip,
          unpacked,
          Object.keys(this.pins.server.files).map((f) => "Release/" + f),
        );
        // Each kept file must match too, before it replaces the old one.
        for (const [file, sha] of Object.entries(this.pins.server.files))
          if ((await hashFile(path.join(unpacked, "Release", file))) !== sha)
            throw new ChecksumError();
        await this.stop();
        await fsp.rm(this.bin, { recursive: true, force: true });
        await fsp.rename(path.join(unpacked, "Release"), this.bin);
        await fsp.rm(tmp, { recursive: true, force: true });
      }
      done += this.pins.server.size;
      if (!(await intact([this.modelFile(name)])))
        await this.download(
          this.pins.modelUrl(name),
          this.modelPath(name),
          this.pins.models[name],
          signal,
          step(done),
        );
      progress?.({ received: total, total });
    })().finally(() => {
      this.installing = null;
    });
    return this.installing;
  }
  // Every file is checked before the server starts, then it listens on
  // 127.0.0.1 only.
  async start(name) {
    if (this.child) return;
    if (!(await this.installed(name))) throw Error("Whisper isn’t installed.");
    if (!(await intact([...this.serverFiles(), this.modelFile(name)])))
      throw new ChecksumError();
    if (this.child) return;
    const child = this.run(
      path.join(this.bin, "whisper-server.exe"),
      [
        "--model",
        this.modelPath(name),
        "--host",
        "127.0.0.1",
        "--port",
        String(this.port),
        "--language",
        "auto",
        "--threads",
        String(this.threads),
      ],
      { cwd: this.bin, windowsHide: true, stdio: "ignore" },
    );
    this.child = child;
    child.once("exit", () => {
      if (this.child === child) this.child = null;
    });
    child.once("error", () => {
      if (this.child === child) this.child = null;
    });
  }
  stop() {
    const child = this.child;
    this.child = null;
    return child && child.exitCode == null ? ended(child) : Promise.resolve();
  }
}

// Windows 10 and 11 ship bsdtar, which reads zip files too.
function unpack(archive, into, entries) {
  const tar = path.join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "tar.exe",
  );
  return new Promise((resolve, reject) =>
    execFile(
      tar,
      ["-xf", archive, "-C", into, ...entries],
      { windowsHide: true, timeout: 60000 },
      (error) =>
        error ? reject(Error("Couldn’t unpack the download.")) : resolve(),
    ),
  );
}

module.exports = {
  Whisper,
  ChecksumError,
  present,
  intact,
  unpack,
  ended,
  supported,
  server,
  models,
  modelUrl,
  revision,
};
