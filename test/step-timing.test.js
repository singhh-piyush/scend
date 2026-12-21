const test = require("node:test");
const assert = require("node:assert/strict");
const { StepTiming } = require("../app/step-timing");

test("step timing is off without a file and writes nothing", async () => {
  const lines = [];
  const t = new StepTiming(undefined, (_, line) => lines.push(line));
  t.newTask();
  t.begin();
  assert.equal(await t.time("request", async () => 7), 7);
  t.end();
  assert.deepEqual(lines, []);
});

test("each step is one line of phase durations, with no screen data", async () => {
  const lines = [];
  const t = new StepTiming("timing.jsonl", (file, line) => {
    assert.equal(file, "timing.jsonl");
    lines.push(JSON.parse(line));
  });
  t.newTask();
  t.begin();
  await t.time("request", () => new Promise((r) => setTimeout(r, 5)));
  t.add("encode", 2.4);
  t.add("encode", 1.2);
  t.note({ tool: "click" });
  t.begin(); // the next step ends the previous one
  t.end({ answer: true });
  assert.equal(lines.length, 2);
  assert.equal(lines[0].task, 1);
  assert.equal(lines[0].step, 1);
  assert.equal(lines[0].tool, "click");
  assert.equal(lines[0].phases.encode, 4);
  assert.ok(lines[0].phases.request >= 4);
  assert.ok(lines[0].total >= lines[0].phases.request);
  assert.equal(lines[1].step, 2);
  assert.equal(lines[1].answer, true);
});
