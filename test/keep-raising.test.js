const test = require("node:test");
const assert = require("node:assert/strict");
const { keepRaising } = require("../app/visibility");

test("Scend's windows are raised by handle number until the drag ends", async () => {
  const win = (id, state = {}) => ({
    isDestroyed: () => !!state.gone,
    isVisible: () => !state.hidden,
    getNativeWindowHandle() {
      const bytes = Buffer.alloc(8);
      bytes.writeBigUInt64LE(id);
      return bytes;
    },
  });
  const raised = [];
  const stop = keepRaising(
    () => [
      win(11n),
      null,
      win(12n, { hidden: true }),
      win(13n, { gone: true }),
      win(14n),
    ],
    (handle) => raised.push(handle),
    5,
  );
  await new Promise((resolve) => setTimeout(resolve, 60));
  stop();
  assert.ok(raised.length >= 4);
  assert.deepEqual(raised.slice(0, 2), [11n, 14n]);
  const count = raised.length;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(raised.length, count);
});
