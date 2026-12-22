const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { CleanShot, CHANGES, CRASHES } = require("../app/clean-shot");

const rect = { x: 0, y: 0, width: 2, height: 1 };
const handle = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
function helpers(answer) {
  const started = [];
  const shot = new CleanShot(() => {
    const child = new EventEmitter();
    child.asked = [];
    child.kill = () => (child.killed = true);
    child.postMessage = (m) => {
      child.asked.push(m);
      setImmediate(() => answer(child, m));
    };
    started.push(child);
    return child;
  });
  return { shot, started };
}
const picture = { width: 2, height: 1, data: Buffer.alloc(8) };
const good = (child, { id }) => child.emit("message", { id, image: picture });

test("one helper serves every screenshot, whatever the window order", async () => {
  const { shot, started } = helpers(good);
  assert.equal(await shot.grab(rect, [handle(7), handle(3)]), picture);
  assert.equal(await shot.grab(rect, [handle(3), handle(7)]), picture);
  assert.equal(started.length, 1);
  assert.deepEqual(started[0].asked[0].windows, ["3", "7"]);
  assert.deepEqual(started[0].asked[1].windows, ["3", "7"]);
});

test("a helper that crashes gives null, and is given up after a few", async () => {
  const { shot, started } = helpers((child) => child.emit("exit", 1));
  for (let i = 0; i < CRASHES + 2; i++)
    assert.equal(await shot.grab(rect, [handle(1)]), null);
  assert.equal(started.length, CRASHES);
  assert.equal(shot.available, false);
});

test("the helper starts over after many window changes", async () => {
  const { shot, started } = helpers(good);
  for (let i = 1; i <= CHANGES + 1; i++)
    assert.equal(await shot.grab(rect, [handle(i)]), picture);
  assert.equal(started.length, 2);
  assert.equal(started[0].killed, true);
  assert.equal(shot.available, true);
});

test("a helper that can't start never stops the task", async () => {
  let starts = 0;
  const shot = new CleanShot(() => {
    starts++;
    throw new Error("no helper");
  });
  for (let i = 0; i < CRASHES + 2; i++) shot.ready();
  assert.equal(starts, CRASHES);
  assert.equal(shot.available, false);
  assert.equal(await shot.grab(rect, [handle(1)]), null);
});
