const test = require("node:test");
const assert = require("node:assert/strict");
const { sourceFor, displayHandler } = require("../app/screen-share");

const displays = [{ id: 11 }, { id: 22 }];
const source = (name, display_id) => ({ id: name, name, display_id });

test("the shared screen is the asked display, never a guess", () => {
  const one = source("one", "11"),
    two = source("two", "22"),
    blank = source("blank", ""),
    other = source("other", "");
  assert.equal(sourceFor([two, one], displays, 11), one);
  // The other screen is known, so the one without an id is this one.
  assert.equal(sourceFor([blank, two], displays, 11), blank);
  // Two unknown screens could be either.
  assert.equal(sourceFor([blank, other], displays, 11), null);
  // Only the other screen can be captured.
  assert.equal(sourceFor([two], displays, 11), null);
  // A single screen needs no id.
  assert.equal(sourceFor([blank], [{ id: 11 }], 11), blank);
  assert.equal(sourceFor([], displays, 11), null);
});

test("each request for the screen is answered once", async () => {
  // Like Electron: a second call throws, and so does an object without video.
  const ask = async (find) => {
    const answers = [],
      warnings = [];
    await displayHandler(find, (...args) => warnings.push(args.join(" ")))(
      {},
      (answer) => {
        answers.push(answer);
        if (answers.length > 1)
          throw TypeError("One-time callback was called more than once");
        if (answer && !answer.video)
          throw TypeError(
            "Video was requested, but no video stream was provided",
          );
      },
    );
    return { answers, warnings };
  };
  const video = source("one", "11");
  assert.deepEqual((await ask(async () => video)).answers, [{ video }]);
  assert.deepEqual(await ask(async () => null), {
    answers: [null],
    warnings: [],
  });
  assert.deepEqual(
    await ask(async () => {
      throw Error("no match");
    }),
    { answers: [null], warnings: ["Screen sharing: no match"] },
  );
});
