const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { Vad, block } = require("../app/vad");
const { Ears, Hearing, Speech, listening, pauses } = require("../app/speech");
const { HoldToTalk } = require("../app/hold-to-talk");
const { instant } = require("../app/commands");

const file = fs.readFileSync(
  path.join(__dirname, "fixtures/speech/sentence.pcm"),
);
const sentence = new Int16Array(new Uint8Array(file).buffer);
const seconds = (n) => new Int16Array(n * 16000);
const join = (...parts) => Int16Array.from(parts.flatMap((p) => [...p]));
const louder = (audio, by) => audio.map((v) => v * by);
let seed = 1;
const random = () =>
  ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function fan(audio, rms) {
  let low = 0;
  return audio.map((v) => v + (low = 0.9 * low + 0.1 * random()) * rms * 7.4);
}
function typing(audio) {
  return audio.map((v, i) => v + random() * 6000 * Math.exp(-(i % 2400) / 500));
}
// What Scend makes of a recording: when it hears someone, when it takes the
// sentence as finished, and how long each clip is.
function hear(audio, { pause = "normal", sensitivity, rate = 16000 } = {}) {
  const starts = [],
    ends = [];
  let at = 0;
  const speech = new Speech(
    () => starts.push(at),
    () => ends.push(at),
    undefined,
    rate,
    pauses[pause],
  );
  const ears = new Ears(rate, sensitivity);
  const size = rate / 50;
  for (let i = 0; i + size <= audio.length; i += size) {
    at = i / rate;
    const bytes = Buffer.from(audio.slice(i, i + size).buffer);
    speech.push(bytes, ears.push(bytes));
  }
  return { starts, ends };
}

test("the speech model gives the published model's results", () => {
  // From silero_vad_16k_op15.onnx in onnxruntime on the same clip.
  const expected = [
    0.01082, 0.07033, 0.08356, 0.03429, 0.08385, 0.04183, 0.04617, 0.04925,
    0.02944, 0.03637, 0.86949, 0.96857, 0.96282, 0.92799, 0.98157, 0.99499,
    0.99518, 0.99177, 0.97905, 0.96713, 0.93251, 0.99341, 0.99738, 0.99789,
    0.99735, 0.9936, 0.99446, 0.99452, 0.9899, 0.99204, 0.99088, 0.98752,
    0.99717, 0.99832, 0.9982, 0.99673, 0.99554, 0.99844, 0.99904, 0.99547,
    0.9799, 0.93846, 0.90862, 0.99558, 0.99815, 0.99915, 0.999, 0.99857,
    0.99937, 0.99853, 0.9993, 0.99937, 0.99917, 0.99685, 0.99951, 0.99973,
    0.99825, 0.99931, 0.99928, 0.99789, 0.99859, 0.99963, 0.99582, 0.97936,
    0.89828, 0.97831, 0.85944, 0.64848, 0.18504, 0.02738, 0.01677, 0.01386,
    0.01376, 0.02047, 0.01891, 0.0226, 0.0324, 0.02843, 0.02028, 0.01852,
  ];
  const vad = new Vad();
  for (const [i, want] of expected.entries()) {
    const part = sentence.subarray(i * block, (i + 1) * block);
    const got = vad.probability(Float32Array.from(part, (v) => v / 32768));
    assert(Math.abs(got - want) < 0.0001, `${i}: ${got} is not ${want}`);
  }
});

const scene = join(seconds(1), sentence, seconds(2));
for (const [name, audio] of [
  ["a normal voice", scene],
  ["a quiet voice", louder(scene, 0.05)],
  ["a voice over a loud fan", fan(scene, 500)],
  ["a voice over typing", typing(scene)],
])
  test(`${name} is heard from its start, and its end is noticed`, () => {
    const { starts, ends } = hear(audio, { pause: "long" });
    assert.equal(starts.length, 1);
    assert(starts[0] > 1.2 && starts[0] < 1.6, String(starts));
    assert.equal(ends.length, 1);
  });

test("silence, a fan, typing and a hum are not speech", () => {
  const quiet = seconds(6);
  for (const audio of [
    quiet,
    fan(quiet, 500),
    fan(quiet, 900),
    typing(quiet),
    quiet.map((_, i) => 3000 * Math.sin(i / 20)),
  ])
    assert.deepEqual(hear(audio), { starts: [], ends: [] });
});

test("the chosen pause decides whether a break splits a sentence", () => {
  assert.equal(hear(scene, { pause: "short" }).ends.length, 2);
  assert.equal(hear(scene, { pause: "long" }).ends.length, 1);
});

test("24 kHz audio is heard like 16 kHz audio", () => {
  const audio = Int16Array.from({ length: scene.length * 1.5 }, (_, i) => {
    const at = i / 1.5;
    const low = Math.floor(at);
    return scene[low] + ((scene[low + 1] ?? 0) - scene[low]) * (at - low);
  });
  const { starts, ends } = hear(audio, { rate: 24000, pause: "long" });
  assert.equal(starts.length, 1);
  assert.equal(ends.length, 1);
});

test("a speech model that can't load falls back to loudness", (t) => {
  t.mock.method(console, "warn", () => {});
  const load = () => {
    throw Error("missing");
  };
  const ears = new Ears(16000, "normal", load);
  assert.equal(ears.push(Buffer.alloc(640, 20)), true);
  assert.equal(ears.push(Buffer.alloc(640)), false);
});

test("the pill shows hearing after a moment of speech until the pause", () => {
  const hearing = new Hearing(100);
  const push = (talking, n) => {
    for (let i = 0; i < n; i++) hearing.push(talking);
    return hearing.active;
  };
  assert.equal(push(true, 3), false);
  assert.equal(push(true, 1), true);
  assert.equal(push(false, 4), true);
  assert.equal(push(true, 1), true);
  assert.equal(push(false, 4), true);
  assert.equal(push(false, 1), false);
});

test("a held key keeps the sentence open until it is let go", () => {
  let sent = 0;
  const speech = new Speech(
    () => {},
    () => sent++,
    undefined,
    16000,
    pauses.short,
  );
  speech.held = true;
  const push = (talking, n) => {
    for (let i = 0; i < n; i++) speech.push(Buffer.alloc(640), talking);
  };
  speech.finish();
  assert.equal(sent, 0);
  push(true, 10);
  push(false, 100);
  push(true, 10);
  assert.equal(sent, 0);
  speech.finish();
  assert.equal(sent, 1);
  assert.equal(speech.active, false);
});

test("only a complete built-in command skips the full pause", async () => {
  for (const [text, blocks] of [
    ["scroll down", 14],
    ["open chrome", 35],
  ]) {
    let sent = 0;
    const speech = new Speech(
      () => {},
      () => sent++,
      undefined,
      16000,
      pauses.normal,
    );
    speech.useLocalTranscription(async () => text, undefined, instant);
    for (let i = 0; i < 10; i++) speech.push(Buffer.alloc(640), true);
    let used = 0;
    while (!sent && used < 60) {
      speech.push(Buffer.alloc(640), false);
      used++;
      await null;
      await null;
    }
    assert(Math.abs(used - blocks) <= 1, `${text}: ${used}`);
  }
});

test("a short press opens the bar and holding talks, once each", async () => {
  const calls = [];
  let down = true;
  const hold = new HoldToTalk({
    down: () => down,
    tap: () => calls.push("tap"),
    start: () => calls.push("start"),
    end: () => calls.push("end"),
    after: 60,
  });
  hold.press();
  hold.press();
  down = false;
  await delay(60);
  assert.deepEqual(calls, ["tap"]);
  down = true;
  hold.press();
  await delay(150);
  hold.press();
  assert.deepEqual(calls, ["tap", "start"]);
  down = false;
  await delay(60);
  assert.deepEqual(calls, ["tap", "start", "end"]);
});

test("unknown voice settings use the defaults", () => {
  assert.deepEqual(listening({ voicePause: "toString", micSensitivity: 3 }), {
    pause: "normal",
    sensitivity: "normal",
  });
});
