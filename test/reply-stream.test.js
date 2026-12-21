const test = require("node:test");
const assert = require("node:assert/strict");
const replyStream = require("../app/reply-stream");

test("emit the first preview now, coalesce bursts and never overwrite a final answer", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const output = [];
  const stream = replyStream((...args) => output.push(args));
  stream.preview("A");
  for (let i = 1; i <= 200; i++) stream.preview("A" + i);
  assert.deepEqual(output, [["previewReply", "A"]]);
  t.mock.timers.tick(40);
  assert.deepEqual(output.at(-1), ["previewReply", "A200"]);
  stream.preview("stale");
  stream.status("Finished.");
  t.mock.timers.tick(200);
  assert.deepEqual(output.at(-1), ["status", "Finished."]);
  assert.equal(output.length, 3);
  stream.preview("next");
  stream.preview("discard");
  stream.cancel();
  t.mock.timers.tick(100);
  assert.deepEqual(output.at(-1), ["previewReply", "next"]);
});
