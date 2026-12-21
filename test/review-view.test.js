const test = require("node:test");
const assert = require("node:assert/strict");
const { TaskRun, pointing, reviewView } = require("../app/task-run");
const { planFirst } = require("../app/persistence");

const point = [{ action: "annotate", marks: [{ kind: "circle" }] }];
const sketch = [{ action: "annotate", marks: [{ kind: "sketch" }] }];
const click = [{ action: "click", x: 1, y: 2 }];

test("the reviewer sees Scend's drawings, which no screenshot has", async () => {
  const request = { system: "s", prompt: "p" };
  const persist = {
    onScreen: async (url) => ({ note: "A rocket.", url: url + "+rocket" }),
  };
  assert.deepEqual(await reviewView(persist, request, "shot"), {
    system: "s",
    prompt: "p\nA rocket.",
    frame: "shot+rocket",
  });
  for (const none of [{}, { onScreen: async () => null }])
    assert.deepEqual(await reviewView(none, request, "shot"), {
      ...request,
      frame: "shot",
    });
});

test("drawing twice needs no plan and no review, a second action does", () => {
  assert.equal(pointing(point), true);
  assert.equal(pointing(sketch), true);
  assert.equal(pointing(click), false);
  const run = new TaskRun({ persist: {} }, "where is Save");
  for (let i = 0; i < 2; i++) {
    assert.ok(!run.hold(point));
    run.intent(point);
  }
  assert.equal(run.needsReview("There."), false);
  assert.ok(!run.hold(click));
  run.intent(click);
  assert.ok(!run.hold(sketch));
  assert.equal(run.hold(click), planFirst);
});
