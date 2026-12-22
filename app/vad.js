// Tells speech from other sound on this computer. This runs Silero VAD's
// 16 kHz model (MIT, assets/vad) in plain JavaScript: 310,000 numbers, no
// native module and no network. One 32 ms block takes well under 1 ms.
const fs = require("node:fs");
const path = require("node:path");
const file = path.join(
  __dirname,
  "..",
  "assets",
  "vad",
  "silero_vad_16k.safetensors",
);
const block = 512; // 32 ms at 16 kHz
const context = 64;

function load(name = file) {
  const data = fs.readFileSync(name);
  const start = 8 + Number(data.readBigUInt64LE(0));
  const header = JSON.parse(data.toString("utf8", 8, start));
  const tensors = {};
  for (const [key, { dtype, data_offsets: at }] of Object.entries(header)) {
    if (key === "__metadata__") continue;
    if (dtype !== "F32") throw Error("Unexpected speech model.");
    // Copied, because Float32Array needs an aligned start.
    tensors[key] = new Float32Array(
      new Uint8Array(data.subarray(start + at[0], start + at[1])).buffer,
    );
  }
  return tensors;
}

// x holds `inputs` rows of `length` values. Weights are [out][in][kernel].
// Every layer after the first is followed by a ReLU.
function conv(x, inputs, length, weight, bias, stride) {
  const outputs = bias.length;
  const steps = Math.floor((length - 1) / stride) + 1;
  const y = new Float32Array(outputs * steps);
  for (let o = 0; o < outputs; o++)
    for (let t = 0; t < steps; t++) {
      let sum = bias[o];
      const at = t * stride;
      for (let i = 0; i < inputs; i++) {
        const w = (o * inputs + i) * 3;
        const v = i * length + at;
        if (at > 0) sum += weight[w] * x[v - 1];
        sum += weight[w + 1] * x[v];
        if (at + 1 < length) sum += weight[w + 2] * x[v + 1];
      }
      y[o * steps + t] = sum > 0 ? sum : 0;
    }
  return y;
}
const sigmoid = (v) => 1 / (1 + Math.exp(-v));

let shared;
class Vad {
  constructor(weights = (shared ??= load())) {
    this.w = weights;
    this.reset();
  }
  reset() {
    this.h = new Float32Array(128);
    this.c = new Float32Array(128);
    // The last 64 samples of the block before, the new block, and 64
    // mirrored ones, as the model expects.
    this.x = new Float32Array(context + block + 64);
  }
  // How likely it is that these 512 samples, -1 to 1, hold speech.
  probability(samples) {
    const { w, x } = this;
    x.copyWithin(0, block, block + context);
    x.set(samples, context);
    const end = context + block;
    for (let i = 0; i < 64; i++) x[end + i] = x[end - 2 - i];
    // The spectrum of four overlapping windows.
    const stft = w["stft_conv.weight"];
    const spectrum = new Float32Array(129 * 4);
    for (let t = 0; t < 4; t++)
      for (let f = 0; f < 129; f++) {
        let re = 0,
          im = 0;
        const a = f * 256,
          b = (f + 129) * 256,
          at = t * 128;
        for (let i = 0; i < 256; i++) {
          re += stft[a + i] * x[at + i];
          im += stft[b + i] * x[at + i];
        }
        spectrum[f * 4 + t] = Math.sqrt(re * re + im * im);
      }
    const layer = (y, inputs, length, n, stride) =>
      conv(
        y,
        inputs,
        length,
        w[`conv${n}.weight`],
        w[`conv${n}.bias`],
        stride,
      );
    let y = layer(spectrum, 129, 4, 1, 1);
    y = layer(y, 128, 4, 2, 2);
    y = layer(y, 64, 2, 3, 2);
    y = layer(y, 64, 1, 4, 1);
    return this.remember(y);
  }
  // One LSTM step, then the output layer.
  remember(y) {
    const { w, h, c } = this;
    const fromInput = w["lstm_cell.weight_ih"],
      fromState = w["lstm_cell.weight_hh"],
      b1 = w["lstm_cell.bias_ih"],
      b2 = w["lstm_cell.bias_hh"];
    const gates = new Float32Array(512);
    for (let g = 0; g < 512; g++) {
      let sum = b1[g] + b2[g];
      for (let i = 0; i < 128; i++)
        sum += fromInput[g * 128 + i] * y[i] + fromState[g * 128 + i] * h[i];
      gates[g] = sum;
    }
    const out = w["final_conv.weight"];
    let score = w["final_conv.bias"][0];
    for (let i = 0; i < 128; i++) {
      c[i] =
        sigmoid(gates[128 + i]) * c[i] +
        sigmoid(gates[i]) * Math.tanh(gates[256 + i]);
      h[i] = sigmoid(gates[384 + i]) * Math.tanh(c[i]);
      if (h[i] > 0) score += out[i] * h[i];
    }
    return sigmoid(score);
  }
}
module.exports = { Vad, block };
