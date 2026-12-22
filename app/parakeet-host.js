// Runs Parakeet in a process of its own (parakeet.js), so a crash in the
// native engine never touches Scend. It answers like whisper-server does, on
// 127.0.0.1 only: GET /health, and POST /inference with a WAV clip.
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

// The longest clip is 30 s at 24 kHz, about 1.5 MB.
const LIMIT = 4e6;

// Mono PCM16 with a 44-byte header, as speech.js writes it.
function readWave(data) {
  if (
    data.length < 44 ||
    data.toString("latin1", 0, 4) !== "RIFF" ||
    data.toString("latin1", 36, 40) !== "data" ||
    data.readUInt16LE(22) !== 1 ||
    data.readUInt16LE(34) !== 16
  )
    throw Error("Expected a mono 16-bit WAV clip.");
  const samples = new Float32Array((data.length - 44) >> 1);
  for (let i = 0; i < samples.length; i++)
    samples[i] = data.readInt16LE(44 + i * 2) / 32768;
  return { sampleRate: data.readUInt32LE(24), samples };
}

async function readBody(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > LIMIT) throw Error("The clip is too long.");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

// recognize({ sampleRate, samples }) resolves with the text.
function createServer(recognize) {
  let turn = Promise.resolve();
  return http.createServer(async (req, res) => {
    const reply = (status, value) => {
      if (res.destroyed) return;
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    // Scend sends no Origin. A web page always does with a POST.
    if (req.headers.origin) return reply(403, { error: "Forbidden" });
    if (req.method === "GET" && req.url === "/health")
      return reply(200, { status: "ok" });
    if (req.method !== "POST" || req.url !== "/inference")
      return reply(404, { error: "Not found" });
    try {
      const form = await new Response(await readBody(req), {
        headers: { "content-type": req.headers["content-type"] || "" },
      }).formData();
      const clip = readWave(Buffer.from(await form.get("file").arrayBuffer()));
      // One clip at a time. Scend often drops a clip for a longer one, and a
      // dropped clip that still waits costs nothing.
      const text = (turn = turn
        .catch(() => {})
        .then(() => (res.destroyed ? "" : recognize(clip))));
      reply(200, { text: await text });
    } catch (error) {
      reply(400, { error: error.message });
    }
  });
}

async function load({ dir, threads }) {
  const engine = require(path.join(dir, "bin", "sherpa-onnx.node"));
  const file = (name) => path.join(dir, "models", "parakeet", name);
  const model = await engine.createOfflineRecognizerAsync({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: file("encoder.int8.onnx"),
        decoder: file("decoder.int8.onnx"),
        joiner: file("joiner.int8.onnx"),
      },
      tokens: file("tokens.txt"),
      modelType: "nemo_transducer",
      provider: "cpu",
      numThreads: threads,
    },
    decodingMethod: "greedy_search",
  });
  return async (clip) => {
    const stream = engine.createOfflineStream(model);
    engine.acceptWaveformOffline(stream, clip);
    return JSON.parse(await engine.decodeOfflineStreamAsync(model, stream))
      .text;
  };
}

if (process.parentPort)
  process.parentPort.once("message", async ({ data }) => {
    // Written at once, since the process ends before a console would print.
    const fail = (error) => {
      fs.writeSync(2, `Parakeet: ${error.message}\n`);
      process.exit(1);
    };
    try {
      const server = createServer(await load(data));
      const listen = () => server.listen(data.port, "127.0.0.1");
      // The model that ran before may need a moment to leave the port.
      let tries = 20;
      server.on("error", (error) =>
        error.code === "EADDRINUSE" && tries-- > 0
          ? setTimeout(listen, 500)
          : fail(error),
      );
      listen();
    } catch (error) {
      fail(error);
    }
  });

module.exports = { createServer, readWave };
