const test = require("node:test");
const assert = require("node:assert/strict");
const { launched } = require("../app/controls/early-launch");
const { StepTiming } = require("../app/step-timing");

const notepad = (hwnd = 9) => ({
  hwnd,
  app: { name: "Notepad" },
  title: "Untitled - Notepad",
});
// Each look at the screen shows the next window, then the last one again.
function run(windows, { name = "Notepad", sent = () => true, ...rest } = {}) {
  let answer, fail;
  const pending = new Promise((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  let looks = 0;
  const result = launched(pending, name, {
    front: () => windows[Math.min(looks++, windows.length - 1)],
    before: new Set([1]),
    sent,
    sleep: () => new Promise(setImmediate),
    ...rest,
  });
  return { result, answer, fail, looks: () => looks };
}
const turns = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise(setImmediate);
};

test("a launch goes on when its new window stays in front", async () => {
  const early = { active: true, early: true };
  const r = run([{ hwnd: 1, title: "Mail" }, notepad()]);
  assert.deepEqual(await r.result, early);
  // The driver's late failure is not an error any more.
  r.fail(Error("late"));
  await turns(3);
  const paint = {
    hwnd: 5,
    app: { name: "mspaint" },
    title: "Untitled - Paint",
  };
  assert.deepEqual(await run([paint], { name: "Paint" }).result, early);
});

test("any other window waits for the driver's answer", async () => {
  for (const [windows, options] of [
    [[notepad(1)]], // was open before
    [[{ hwnd: 7, app: { name: "Teams" }, title: "Call" }]],
    [[null]],
    [[notepad()], { sent: () => false }], // the card is still open
    [[notepad(8), notepad(9), notepad(8), null]], // never the same twice
  ]) {
    const r = run(windows, options);
    let done = false;
    r.result.then(() => (done = true));
    await turns();
    assert.equal(done, false);
    r.answer({ windows: [], active: false });
    assert.deepEqual(await r.result, { windows: [], active: false });
  }
});

test("a declined or failed launch still fails, and looking stops", async () => {
  const r = run([null]);
  r.fail(Error("Action cancelled"));
  await assert.rejects(r.result, /Action cancelled/);
  await turns(3);
  const looks = r.looks();
  await turns(5);
  assert.equal(r.looks(), looks);
});

test("stopping the task ends the wait", async () => {
  const controller = new AbortController();
  const r = run([null], { signal: controller.signal, sleep: undefined });
  controller.abort();
  await assert.rejects(r.result, /abort/i);
});

test("a launch that answers late is not counted in the next step", async () => {
  const lines = [];
  const timing = new StepTiming("x", (_, line) => lines.push(JSON.parse(line)));
  timing.newTask();
  timing.begin();
  let answer;
  const slow = timing.time("launch", () => new Promise((r) => (answer = r)));
  timing.begin();
  answer();
  await slow;
  timing.end();
  assert.deepEqual(
    lines.map((l) => l.phases),
    [{}, {}],
  );
});
