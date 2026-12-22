// Downloads the real Parakeet (681 MB) into a folder you name, starts it as
// Scend does and reads a recorded sentence. It uses no microphone.
//   npm run test:speech -- <folder>
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { app, utilityProcess } = require("electron");
const { Parakeet, engine, files, fileUrl } = require("../app/parakeet");
const { ready, transcribe, endpoint } = require("../app/local-services");
const { wave } = require("../app/speech");

// Scend offers Parakeet on Windows only. This lets the check run on Linux.
const linux = {
  url: "https://registry.npmjs.org/sherpa-onnx-linux-x64/-/sherpa-onnx-linux-x64-2.0.4.tgz",
  size: 11957555,
  sha256: "12ea991d3532b9f0780071e52d706ff744b3badacd54600652ea667e9a98c7ab",
  files: {
    "sherpa-onnx.node":
      "bd5612398515636779d83c6c3a79ea3f81bb0b461b11afdb1884a9b36bdd468b",
    "libsherpa-onnx-c-api.so":
      "a90f21e18a473b0d026f8ad4ec8b01f1c4b4e78bb7f6e72aecc34b23f80de448",
    "libonnxruntime.so":
      "4b3607aebd1784b26b6f9b20e4bd974c7ab8287043e4d095cb7d2cb40b5e566e",
  },
};
process.on("unhandledRejection", (error) => {
  console.error(error);
  process.exit(1);
});
const dir = path.resolve(process.argv.at(-1));
process.env.SCEND_WHISPER_PORT ||= "8179";
app.whenReady().then(async () => {
  assert.notEqual(dir, path.resolve(__filename), "Name a folder");
  const onLinux = process.platform === "linux";
  const parakeet = new Parakeet(dir, {
    port: Number(new URL(endpoint("whisper")).port),
    pins: { engine: onLinux ? linux : engine, files, fileUrl },
    ...(onLinux && {
      extract: async (archive, into) =>
        require("node:child_process").execFileSync("tar", [
          "-xzf",
          archive,
          "-C",
          into,
        ]),
    }),
    fork: () =>
      utilityProcess.fork(path.join(__dirname, "../app/parakeet-host.js"), [], {
        stdio: "inherit",
        env: {
          ...process.env,
          ...(onLinux && { LD_LIBRARY_PATH: path.join(dir, "bin") }),
        },
      }),
  });
  await parakeet.install("parakeet");
  let start = performance.now();
  const lap = () => {
    const ms = Math.round(performance.now() - start);
    start = performance.now();
    return ms;
  };
  await parakeet.start();
  while (
    parakeet.child &&
    !(await ready("whisper").then(
      () => 1,
      () => 0,
    ))
  )
    await new Promise((r) => setTimeout(r, 100));
  assert(parakeet.child, "Parakeet stopped");
  console.log(`Ready after ${lap()} ms`);
  const sentence = fs.readFileSync(
    path.join(__dirname, "../test/fixtures/speech/sentence.pcm"),
  );
  for (let i = 0; i < 3; i++) {
    const text = await transcribe(
      wave(sentence, 16000),
      fetch,
      new AbortController().signal,
      "en",
    );
    console.log(`${lap()} ms: ${text}`);
    assert.match(text, /ask not/i);
  }
  await parakeet.stop();
  app.quit();
});
