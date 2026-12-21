const test = require("node:test");
const assert = require("node:assert/strict");
const { summarize } = require("../scripts/score-turns");
const cues = [
  "Scroll down",
  "Point to title",
  "How much flour?",
  "Press space",
  "Scroll up",
  "How much milk?",
].map((text, i) => ({ text, start: i * 5, lastSpeechMs: i * 5000 + 1000 }));
const act = (t, value) => ({ kind: "act", t, value });
const events = [
  act(2, { action: "scroll", dy: 600 }),
  act(8, { action: "label" }),
  { t: 8.1, kind: "hit", value: true },
  { t: 12, kind: "preview" },
  { t: 13, kind: "done", value: "500g" },
  act(17, { action: "press", text: "Space" }),
  act(23, { action: "scroll", dy: -600 }),
  { t: 29, kind: "done", value: "250g" },
];
test("synthetic speech turns measure the first visible reply and action", () => {
  const result = summarize(events, cues);
  assert.deepEqual(
    result.rows.map((row) => row.ms),
    [1000, 2000, 1000, 1000, 2000, 3000],
  );
  assert.deepEqual(
    [result.correct, result.median, result.visual],
    [6, 1500, 2000],
  );
  assert.equal(summarize([], cues).median, null);
});
test("duplicate, reversed, missed or wrong actions fail their own turn", () => {
  for (const tape of [
    [...events, events[0]],
    [act(2, { action: "scroll", dy: -600 }), ...events.slice(1)],
    events.filter((e) => e.kind !== "hit"),
    events.slice(0, -1),
    [...events, act(14, { action: "scroll", dy: 600 })],
  ])
    assert.equal(summarize(tape, cues).correct, 5);
});
