const test = require("node:test");
const assert = require("node:assert/strict");
const {
  barState,
  outcomeLabel,
  isProgress,
  isWaiting,
  writingStep,
  SpokenWords,
  SteadyView,
  LongWait,
} = require("../app/bar-state");
const { Spring, TideMotion, voiceLines, penAt } = require("../app/bar-motion");
const { translate } = require("../app/i18n");
const { wave, smallTide, smoothWave, barTide } = require("../app/tide");
test("active work wins over stale voice, pause and completion events", () => {
  assert.equal(barState({}), "input");
  assert.equal(barState({ voice: true }), "listening");
  assert.equal(barState({ speaking: true }), "listening");
  // Talking starts a turn at once. The bar still says that it hears you.
  assert.equal(
    barState({ busy: true, voice: true, hearing: true }),
    "listening",
  );
  assert.equal(barState({ busy: true, voice: true }), "thinking");
  assert.equal(barState({ paused: true, voice: true }), "paused");
  assert.equal(
    barState({ busy: true, paused: true, outcome: "Finished" }),
    "thinking",
  );
  assert.equal(
    barState({ busy: true, progress: { action: "click" } }),
    "working",
  );
  assert.equal(
    barState({ busy: true, progress: { action: "line" } }),
    "drawing",
  );
  assert.equal(
    barState({ progress: { action: "line" }, outcome: "Finished" }),
    "done",
  );
  for (const outcome of [
    "Simulated",
    "Check result",
    "Cancelled",
    "Stopped · Input check",
    "Failed",
  ]) {
    assert.equal(barState({ outcome }), "result");
    assert.notEqual(outcomeLabel(outcome), "Done");
  }
});
test("Tide keeps phase through interruptions, freezes and resumes smoothly", () => {
  const tide = barTide();
  const t = new TideMotion(tide);
  const step = (state, n) => {
    for (let i = 0; i < n; i++)
      t.advance(1000 / 60, state, (i * 1000) / 60, 0.4);
  };
  step("thinking", 60);
  assert(Math.abs(t.phase[0] - 1000 / tide.layers[0].ms) < 1e-8);
  step("working", 45);
  assert(t.rate > 1.5);
  assert(t.y < -10);
  step("drawing", 45);
  assert(t.sweep > 1.7);
  step("paused", 60);
  const held = [...t.phase];
  const y = t.y;
  step("paused", 30);
  assert.deepEqual(t.phase, held);
  assert.equal(t.y, y);
  step("listening", 1);
  assert(t.phase[1] !== held[1]);
  assert(Math.abs(t.phase[1] - held[1]) < 0.001);
  step("done", 25);
  assert(t.y < -20);
  assert.equal(t.tide.layers.length, 3);
});
test("the bar springs to its exact size and keeps its speed when that changes", () => {
  const spring = new Spring();
  const size = { width: 190, height: 34 };
  const target = { width: 300, height: 34 };
  const widths = [];
  for (let i = 0; i < 6; i++) {
    spring.step(size, target, 1000 / 60);
    widths.push(size.width);
  }
  const speed = widths[5] - widths[4];
  assert(speed > 3);
  // A wider target halfway: the next frame carries on, without a stop or jolt.
  target.width = 320;
  spring.step(size, target, 1000 / 60);
  const next = size.width - widths[5];
  assert(next > speed * 0.8 && next < speed * 1.5, speed + " then " + next);
  let frames = 0,
    widest = 0;
  while (!spring.step(size, target, 1000 / 60)) {
    widest = Math.max(widest, size.width);
    assert(++frames < 60);
  }
  assert.deepEqual(size, target);
  assert(widest < 323);
  // A long pause between frames can't throw it off.
  target.width = 190;
  spring.step(size, target, 5000);
  assert(size.width > 180 && size.width < 320);
});
test("bar controls and states have all three translations", () => {
  for (const locale of ["ko", "zh-Hans", "zh-Hant"])
    for (const key of [
      "Control computer",
      "Mic off",
      "Unmute microphone",
      "Thinking",
      "Working",
      "Still thinking",
      "Still thinking · {minutes} min",
      "Drawing",
      "Listening",
      "Paused",
      "Done",
      "Check result",
      "Stopped",
      "Failed",
      "Simulated",
      "Preparing voice…",
      "Step {n}",
    ])
      assert.notEqual(translate(locale, key), key);
});
test("progress messages are the pill's state, never a reply", () => {
  for (const text of ["Thinking…", "Looking…", "Listening…", "Checking…"])
    assert.equal(isProgress(text), true, text);
  assert.equal(isProgress("Done"), false);
  assert.equal(isProgress("The file is saved."), false);
  const ko = (text) => translate("ko", text);
  assert.equal(isProgress(ko("Thinking…"), ko), true);
});

test("each Tide wave layer loops after exactly its scroll distance", () => {
  assert.equal(wave(0, 10, 4, [2], 2, 20), "M0 10 q2 -2 4 0 q2 2 4 0 V20 H0 Z");
  for (const layer of Object.values(smallTide)) {
    const half = Number(layer.d.match(/q(\S+)/)[1]) * 2;
    // Four alternating crests make one repeat.
    assert.equal(Math.abs(layer.shift), half * 4);
    // The layer starts one repeat outside the box, so the scroll never
    // shows an edge.
    assert.equal(Number(layer.d.match(/^M(-?\d+)/)[1]), -Math.abs(layer.shift));
  }
});

test("the bar's Tide waves are smooth, wide and loop without a seam", () => {
  {
    const name = "bar";
    for (const layer of barTide().layers) {
      const { period } = layer;
      // One repeat beyond each side of the 96–224 window.
      assert.equal(Number(layer.d.match(/^M(-?[\d.]+)/)[1]), 96 - period);
      assert.equal(Math.abs(layer.shift), period);
      // At most two crests per repeat that is wider than the circle:
      // never more than about two crests across the mark.
      assert(period >= 192, name);
      // Each joint is smooth: both handles have the same slope.
      const numbers = layer.d
        .match(/C[^C]+/g)
        .map((c) => c.slice(1).trim().split(/\s+/).map(Number));
      for (let j = 1; j < numbers.length; j++) {
        const [, , x2, y2, x, y] = numbers[j - 1];
        const [x1, y1] = numbers[j];
        const bend = (y - y2) / (x - x2) - (y1 - y) / (x1 - x);
        assert(Math.abs(bend) < 0.01, name + " joint " + j);
      }
    }
  }
  // A whole number of steps per repeat keeps the loop exact.
  const d = smoothWave({ base: 60, period: 160, harmonics: [[1, 4, 0]] }, 8);
  assert.match(d, /^M-64 62.35 C/);
  // It reaches one repeat past the right edge (224 + 160).
  const end = d.match(/ ([\d.]+) [\d.]+ V200 H-64 Z$/);
  assert(Number(end[1]) >= 384);
});

test("Drawing shows while the drawing is written or drawn, not while it thinks", () => {
  const during = (tool) =>
    barState({ busy: true, progress: writingStep(tool) });
  assert.equal(during("annotate"), "drawing");
  // Named once it runs. Until then nothing happened yet.
  for (const tool of ["desktop", "run_steps", "plan", "", undefined])
    assert.equal(during(tool), "thinking");
  assert(isWaiting("Thinking…"));
  assert(isWaiting("Looking…"));
  assert(!isWaiting("Waiting for Cua Driver…"));
});

test("the lines follow the voice, and ripple a little in silence", () => {
  const quiet = voiceLines(Array(5).fill(0.14), 500);
  assert.equal(quiet.length, 18);
  assert(quiet.every((h) => h > 0.05 && h < 0.25));
  assert.notDeepEqual(quiet, voiceLines(Array(5).fill(0.14), 900));
  // A low voice moves the middle, not the ends.
  const low = voiceLines([1, 0.8, 0.14, 0.14, 0.14], 500);
  assert(low[8] > 0.5 && low[0] < 0.25 && low[17] < 0.25);
  assert(voiceLines(Array(5).fill(9), 0).every((h) => h <= 1));
});

test("the pen writes its line, then goes back as the line fades", () => {
  assert.deepEqual(penAt(0), { drawn: 0, back: 0, ink: 1 });
  assert.deepEqual(penAt(1400), { drawn: 1, back: 0, ink: 1 });
  const { drawn, back, ink } = penAt(2099);
  assert(drawn === 1 && back > 0.99 && ink === 0);
  assert.equal(penAt(2100).drawn, 0);
});

test("your words are sure once two reads agree, and the final ones stay a moment", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let changes = 0;
  const line = new SpokenWords(() => changes++);
  const seen = () =>
    line.words.map(({ word, sure }) => (sure ? word : `(${word})`)).join("");
  line.read("Open your door");
  assert.equal(seen(), "(Open )(your )(door)");
  assert(!line.held);
  line.read("open YouTube and");
  assert.equal(seen(), "open (YouTube )(and)");
  line.ended();
  assert(line.held);
  line.read("Open YouTube, and play.", true);
  assert.equal(seen(), "Open YouTube, and play.");
  t.mock.timers.tick(SpokenWords.hold - 1);
  assert(line.held);
  t.mock.timers.tick(1);
  assert(!line.held);
  assert.deepEqual(line.words, []);
  assert.equal(changes, 1);
  // No words yet, or nothing understood: nothing to keep.
  line.ended();
  line.read("", true);
  assert(!line.held);
});
test("languages without spaces are split into words too", () => {
  assert(SpokenWords.split("打开浏览器。").length > 1);
  assert.equal(SpokenWords.split("打开浏览器。").join(""), "打开浏览器。");
  assert.deepEqual(SpokenWords.split("  "), []);
});
test("your last words go before Thinking, but never before a question or a pause", () => {
  const task = { busy: true, voice: true, heard: true };
  assert.equal(barState(task), "listening");
  assert.equal(barState({ ...task, asking: true }), "asking");
  assert.equal(barState({ ...task, busy: false, paused: true }), "paused");
  assert.equal(barState({ ...task, speaking: true }), "listening");
  assert.equal(barState({ ...task, heard: false }), "thinking");
});

const mocked = (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  return (ms) => t.mock.timers.tick(ms);
};
test("a word stays long enough to read, and the newest one comes next", (t) => {
  const tick = mocked(t);
  const seen = [];
  let want;
  const steady = new SteadyView(() => say(want));
  const say = (text, sign = "") => {
    want = text;
    const { text: shown } = steady.show({ state: text, text, sign });
    if (seen.at(-1) !== shown) seen.push(shown);
  };
  say("Thinking");
  tick(50);
  // The first word gives way at once, so a quick command names its step.
  say("Opening Notepad");
  // Then the work changes every 100 ms for two seconds.
  for (let i = 0; i < 20; i++) {
    say(i % 2 ? "Thinking" : "Typing");
    tick(100);
  }
  assert.deepEqual(seen, ["Thinking", "Opening Notepad", "Thinking"]);
  say("Drawing");
  tick(SteadyView.least);
  assert.equal(seen.at(-1), "Drawing");
  // A countdown shows each second on time.
  say("Sending in 4", "wait");
  assert.equal(seen.at(-1), "Sending in 4");
  say("Sending in 3", "wait");
  assert.equal(seen.at(-1), "Sending in 3");
  say("Clicking");
  assert.equal(seen.at(-1), "Clicking");
  steady.clear();
  say("Thinking");
  assert.equal(seen.at(-1), "Thinking");
});
test("a long wait says that it still thinks, and for how long", (t) => {
  const tick = mocked(t);
  const tr = (text) => text;
  const seen = [];
  const wait = new LongWait(() => seen.push(wait.text(tr)));
  wait.start();
  tick(LongWait.long - 1);
  assert.equal(wait.text(tr), "Thinking");
  wait.start();
  tick(1);
  tick(60000 - LongWait.long);
  tick(60000);
  tick(60000);
  assert.deepEqual(seen, [
    "Still thinking",
    "Still thinking · 1 min",
    "Still thinking · 2 min",
    "Still thinking · 3 min",
  ]);
  // Anything else in between starts the count again.
  wait.stop();
  tick(600000);
  assert.equal(seen.length, 4);
  wait.start();
  assert.equal(wait.text(tr), "Thinking");
  wait.stop();
});
