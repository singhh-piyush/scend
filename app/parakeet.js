// NVIDIA's Parakeet, a speech model that understands more than Whisper Base
// and Small and answers sooner, on Windows. It has the same shape as Whisper
// in whisper-install.js, and its server answers like whisper-server.
//
// The engine is sherpa-onnx, from its npm package. The model comes from
// Hugging Face. Both are checked against the SHA-256 hashes pinned here, on
// download and before every start.
const os = require("node:os");
const path = require("node:path");
const fsp = require("node:fs").promises;
const { download, ChecksumError } = require("./download");
const { intact, present, unpack, ended } = require("./whisper-install");

const engine = {
  version: "2.0.4",
  url: "https://registry.npmjs.org/sherpa-onnx-win-x64/-/sherpa-onnx-win-x64-2.0.4.tgz",
  size: 9321134,
  sha256: "c06fd841b2b3c62b2c4f31b47a5262c4924d30872c2f4b6ba415f8cc40e44cee",
  // The files kept from the package folder.
  files: {
    "sherpa-onnx.node":
      "8501a425761496a0938d9cb53ee4f012dc69b1dfc4ea26c8fabac1dbf5d785fd",
    "sherpa-onnx-c-api.dll":
      "a04ecaa783110bb823e712e0b15f9c38382d793e40410ba9350929b6716c07ec",
    "onnxruntime.dll":
      "7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25",
  },
};
const revision = "47ae16ffe8296c615b38407145d645adf5f9e8c0";
const files = {
  "encoder.int8.onnx": {
    size: 653312901,
    sha256: "269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8",
  },
  "decoder.int8.onnx": {
    size: 11845274,
    sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
  },
  "joiner.int8.onnx": {
    size: 6355277,
    sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
  },
  "tokens.txt": {
    size: 93939,
    sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
  },
};
const fileUrl = (name) =>
  `https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/${revision}/${name}`;

class Parakeet {
  constructor(
    dir,
    {
      fork,
      port = 8178,
      fetch = globalThis.fetch,
      extract = unpack,
      pins = { engine, files, fileUrl },
      threads = Math.max(
        1,
        Math.min(4, (os.availableParallelism?.() || 4) - 1),
      ),
    } = {},
  ) {
    Object.assign(this, { dir, fork, port, fetch, extract, pins, threads });
    this.child = null;
    this.installing = null;
  }
  get bin() {
    return path.join(this.dir, "bin");
  }
  modelPath(name) {
    return path.join(this.dir, "models", "parakeet", name);
  }
  engineFiles() {
    return Object.entries(this.pins.engine.files).map(([name, sha256]) => [
      path.join(this.bin, name),
      { sha256 },
    ]);
  }
  modelFiles() {
    return Object.entries(this.pins.files).map(([name, pin]) => [
      this.modelPath(name),
      pin,
    ]);
  }
  // Present and the right size. start() checks the hashes.
  installed() {
    return present([...this.engineFiles(), ...this.modelFiles()]);
  }
  install(_, { signal, progress } = {}) {
    return (this.installing ??= (async () => {
      const { engine, files, fileUrl } = this.pins;
      const total =
        engine.size + Object.values(files).reduce((sum, f) => sum + f.size, 0);
      let done = 0;
      const get = async (url, dest, pin) => {
        await download(url, dest, pin, {
          fetch: this.fetch,
          signal,
          progress: (received) =>
            progress?.({ received: done + received, total }),
        });
      };
      if (!(await intact(this.engineFiles()))) {
        const tmp = path.join(this.dir, "download");
        await fsp.rm(tmp, { recursive: true, force: true });
        const archive = path.join(tmp, "engine.tgz");
        await get(engine.url, archive, engine);
        const names = Object.keys(engine.files);
        await this.extract(
          archive,
          tmp,
          names.map((name) => "package/" + name),
        );
        const unpacked = path.join(tmp, "package");
        if (
          !(await intact(
            names.map((name) => [
              path.join(unpacked, name),
              { sha256: engine.files[name] },
            ]),
          ))
        )
          throw new ChecksumError();
        await this.stop();
        await fsp.rm(this.bin, { recursive: true, force: true });
        await fsp.rename(unpacked, this.bin);
        await fsp.rm(tmp, { recursive: true, force: true });
      }
      done += engine.size;
      for (const [name, pin] of Object.entries(files)) {
        const dest = this.modelPath(name);
        if (!(await intact([[dest, pin]]))) await get(fileUrl(name), dest, pin);
        done += pin.size;
      }
      progress?.({ received: total, total });
    })().finally(() => {
      this.installing = null;
    }));
  }
  async start() {
    if (this.child) return;
    if (!(await this.installed())) throw Error("Parakeet isn’t installed.");
    if (!(await intact([...this.engineFiles(), ...this.modelFiles()])))
      throw new ChecksumError();
    if (this.child) return;
    const child = (this.child = this.fork());
    child.once("exit", () => {
      if (this.child === child) this.child = null;
    });
    child.postMessage({
      dir: this.dir,
      port: this.port,
      threads: this.threads,
    });
  }
  stop() {
    const child = this.child;
    this.child = null;
    return child ? ended(child) : Promise.resolve();
  }
}

module.exports = { Parakeet, engine, files, fileUrl };
