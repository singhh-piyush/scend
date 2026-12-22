const test = require("node:test");
const assert = require("node:assert/strict");
const { mayContinue } = require("../app/controls/new-window");
const { Guard } = require("../app/controls/guard");

const type = (text = "hello") => ({ action: "type", text });
const press = { action: "press", text: "primary+s" };
const click = { action: "click", x: 5, y: 5 };
function desk(change = {}) {
  const seen = { reads: 0, sleeps: 0 };
  return {
    seen,
    opened: () => 7,
    active: () => 7,
    app: () => ({ name: "Notepad" }),
    blank: async () => (seen.reads++, true),
    sleep: async () => seen.sleeps++,
    ...change,
  };
}

test("typing goes on only in the empty field of the window just opened", async () => {
  assert.equal(await mayContinue([type(), press], desk()), true);
  for (const change of [
    { opened: () => undefined },
    { active: () => 8 },
    { blank: async () => false },
    { blank: async () => null },
  ])
    assert.equal(await mayContinue([type()], desk(change)), false);
  // The field can get focus a moment after the window shows.
  let n = 0;
  const slow = desk({ blank: async () => ++n > 2 });
  assert.equal(await mayContinue([type()], slow), true);
  assert.equal(slow.seen.sleeps, 2);
  // Another window came up while the field was read.
  let front = 7;
  const moved = desk({
    active: () => front,
    blank: async () => ((front = 8), true),
  });
  assert.equal(await mayContinue([type()], moved), false);
});

test("steps planned for an unseen window wait, unless they only type", async () => {
  for (const steps of [
    [],
    [press],
    [click],
    [type(), click],
    [press, type()],
  ]) {
    const d = desk();
    assert.equal(await mayContinue(steps, d), false);
    assert.equal(d.seen.reads, 0);
  }
});

test("Calculator takes sums without a text field, but no other text", async () => {
  const calculator = {
    app: () => ({ name: "CalculatorApp" }),
    blank: async () => false,
  };
  assert.equal(await mayContinue([type("127*48=")], desk(calculator)), true);
  assert.equal(await mayContinue([type("hello")], desk(calculator)), false);
});

test("a cancelled task stops waiting for the field", async () => {
  const controller = new AbortController();
  const d = desk({
    signal: controller.signal,
    blank: async () => (controller.abort(), true),
  });
  await assert.rejects(mayContinue([type()], d), /abort/i);
});

test("the guard accepts the adopted window and still notices a later change", async () => {
  let window = 1;
  const guard = new Guard({
    access: { run: async () => null, close() {} },
    bounds: () => null,
    active: () => window,
    read: async () => "after",
    patchMatches: () => true,
    approve: async () => true,
  });
  guard.reset();
  await guard.observe("before");
  window = 2;
  guard.focusChanged({ action: "launch" });
  await assert.rejects(
    guard.before(type(), async () => {}),
    /new screen/,
  );
  guard.adopt("new window");
  assert.equal(guard.resultPending, false);
  await guard.before(type(), async () => {});
  window = 3;
  await assert.rejects(
    guard.before(type(), async () => {}),
    /Focus changed/,
  );
});
