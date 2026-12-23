const test = require("node:test");
const assert = require("node:assert/strict");
const { Narration, clean, lumaGrid, tone } = require("../app/narrate");
const { validate } = require("../app/commands");
const { wrap, place } = require("../app/narrate-view");

test("narration is text only, three blocks at most, by id", () => {
  const n = new Narration();
  const add = (id) =>
    n.apply({ action: "narrate", id, text: "Opening Export.", x: 100, y: 200 });
  assert.deepEqual(add("a").view, {
    op: "set",
    id: "a",
    text: "Opening Export.",
    x: 100,
    y: 200,
    w: undefined,
    size: undefined,
    at: undefined,
    tone: "dark",
  });
  add("b");
  add("c");
  assert.throws(() => add("d"), /At most 3/);
  // Updating an existing block is not a new one.
  assert.equal(
    n.apply({ action: "narrate", id: "a", text: "Saving as PDF." }).view.text,
    "Saving as PDF.",
  );
  const moved = n.apply({ action: "narrate_move", id: "b", x: 500, y: 600 });
  assert.equal(moved.view.x, 500);
  assert.equal(moved.view.text, "Opening Export.");
  assert.equal(
    n.apply({ action: "narrate_resize", id: "b", w: 300 }).view.w,
    300,
  );
  assert.deepEqual(n.apply({ action: "narrate_remove", id: "c" }).view, {
    op: "remove",
    id: "c",
  });
  assert.throws(
    () => n.apply({ action: "narrate_move", id: "zz", x: 1, y: 1 }),
    /No narration block/,
  );
  assert.throws(
    () => n.apply({ action: "narrate", id: "new", text: "Hi" }),
    /with x and y/,
  );
  assert.equal(n.clear(), true);
  assert.equal(n.size, 0);
  assert.equal(n.clear(), false);
});

test("narration steps are checked like any other step", () => {
  assert.doesNotThrow(() =>
    validate([
      { action: "narrate", id: "step-1", text: "Hello", x: 10, y: 20, w: 300 },
      { action: "narrate_remove", id: "step-1" },
    ]),
  );
  const bad = [
    { action: "narrate", id: "has space", text: "x", x: 1, y: 1 },
    { action: "narrate", id: "a", text: "  ", x: 1, y: 1 },
    { action: "narrate", id: "a", text: "x", x: 1 },
    { action: "narrate_move", id: "a" },
    { action: "narrate_resize", id: "a", w: 20 },
    { action: "narrate_remove" },
  ];
  for (const step of bad) assert.throws(() => validate([step]));
});

test("narration text drops control and direction characters", () => {
  assert.equal(clean("a\u0007b\u202ec\r\n\n\nd   e"), "abc\nd e");
  assert.equal(clean("x".repeat(900)).length, 480);
});

test("the box takes the opposite tone of the screen behind it", () => {
  // Left half white, right half black.
  const grid = {
    width: 4,
    height: 2,
    luma: Uint8Array.from([255, 255, 0, 0, 255, 255, 0, 0]),
  };
  assert.equal(tone(grid, { x: 0, y: 0, w: 300, h: 100 }), "dark");
  assert.equal(tone(grid, { x: 600, y: 0, w: 300, h: 100 }), "light");
  assert.equal(tone(null, { x: 0, y: 0, w: 10, h: 10 }), "dark");
  const bitmap = Buffer.alloc(4 * 4 * 2, 255);
  const img = {
    resize: () => ({
      toBitmap: () => bitmap,
      getSize: () => ({ width: 4, height: 2 }),
    }),
  };
  assert.equal(lumaGrid(img).luma[0], 255);
});

test("lines wrap at the width, long words between characters", () => {
  const measure = (t) => t.length * 10;
  assert.deepEqual(wrap("one two three", 70, measure), ["one two", "three"]);
  assert.deepEqual(wrap("abcdefghij", 40, measure), ["abcd", "efgh", "ij"]);
  assert.deepEqual(wrap("a\nb", 100, measure), ["a", "b"]);
});

test("blocks stay on screen and clear of the cards", () => {
  const screen = { width: 1000, height: 800 };
  assert.deepEqual(place({ x: 990, y: 5, width: 200, height: 60 }, screen), {
    x: 792,
    y: 8,
  });
  const zone = { x: 400, y: 0, width: 200, height: 300 };
  // Beside the cards' area: the nearest free spot.
  assert.deepEqual(
    place({ x: 420, y: 100, width: 100, height: 50 }, screen, zone),
    { x: 276, y: 100 },
  );
  assert.deepEqual(
    place({ x: 100, y: 100, width: 100, height: 50 }, screen, zone),
    { x: 100, y: 100 },
  );
});

test("an answer makes room for a drawing without going under the pill", () => {
  const screen = { width: 1000, height: 800 };
  const pill = { x: 400, y: 10, width: 200, height: 34 };
  const picture = { x: 380, y: 60, width: 240, height: 400 };
  const answer = { x: 450, y: 54, width: 100, height: 40 };
  const free = (o, p) =>
    p.x + 100 <= o.x ||
    p.x >= o.x + o.width ||
    p.y + 40 <= o.y ||
    p.y >= o.y + o.height;
  const p = place(answer, screen, null, [pill, picture]);
  assert.ok(free(pill, p) && free(picture, p), JSON.stringify(p));
  // With nothing in the way it hangs right under the pill.
  assert.deepEqual(place(answer, screen, null, [pill]), { x: 450, y: 54 });
});

test("the narrate tool's calls become narrate steps", () => {
  const { actions } = require("../app/driver-tools");
  assert.deepEqual(
    actions([], "narrate", { op: "show", id: "a", text: "Hi", x: 5, y: 6 }),
    [{ id: "a", text: "Hi", x: 5, y: 6, action: "narrate" }],
  );
  assert.deepEqual(actions([], "narrate", { op: "remove", id: "a" }), [
    { id: "a", action: "narrate_remove" },
  ]);
  assert.throws(() => actions([], "narrate", { op: "draw", id: "a" }));
});

test("blocks stay until removed, and results say what is showing", () => {
  const n = new Narration();
  const shown = n.apply({
    action: "narrate",
    id: "fact",
    text: "Hi",
    x: 1,
    y: 1,
  });
  assert.equal(shown.result, 'Showing "fact". Showing: "fact".');
  assert.throws(
    () => n.apply({ action: "narrate_remove", id: "other" }),
    /Showing: "fact"/,
  );
  assert.equal(n.remove("fact"), true);
  n.apply({ action: "narrate", id: "a", text: "Hi", x: 1, y: 1 });
  assert.deepEqual(n.apply({ action: "narrate_clear" }).view, { op: "clear" });
  assert.equal(n.size, 0);
  const { actions } = require("../app/driver-tools");
  assert.deepEqual(actions([], "narrate", { op: "clear" }), [
    { action: "narrate_clear" },
  ]);
});

test("the reply is a block the model can change, outside the limit", () => {
  const n = new Narration();
  const at = { x: 960, y: 60, above: false };
  assert.deepEqual(n.reply("Hi there", at, "dark"), {
    op: "set",
    id: "reply",
    text: "Hi there",
    at,
    tone: "dark",
  });
  for (const id of ["a", "b", "c"])
    n.apply({ action: "narrate", id, text: "x", x: 1, y: 1 });
  assert.match(n.describe(), /"reply": "Hi there"; "a": "x"/);
  n.landed("a", { x: 1, y: 2, w: 3, h: 4 });
  assert.match(n.describe(), /"a" at 1,2,3,4: "x"/);
  const bigger = n.apply({ action: "narrate_resize", id: "reply", size: 34 });
  assert.equal(bigger.view.size, 34);
  assert.deepEqual(bigger.view.at, at);
  const moved = n.apply({
    action: "narrate_move",
    id: "reply",
    x: 100,
    y: 100,
  });
  assert.equal(moved.view.at, undefined);
  assert.throws(() =>
    validate([{ action: "narrate_resize", id: "reply", size: 200 }]),
  );
  assert.throws(() => validate([{ action: "narrate_resize", id: "reply" }]));
  assert.equal(new Narration().describe(), "");
  assert.equal(clean("a".repeat(500), 360).length, 360);
});

test("text that is too long ends after a whole word", () => {
  const essay =
    "Word is open with a short essay on horses. Part of the plan was skipped.";
  assert.equal(
    clean(essay, 68),
    "Word is open with a short essay on horses. Part of the plan was…",
  );
  assert.equal(clean(essay, essay.length), essay);
  for (let max = 20; max < essay.length; max++) {
    const cut = clean(essay, max);
    assert.ok(cut.length <= max && cut.endsWith("…"), cut);
    assert.match(essay.slice(cut.length - 1), /^\s/, cut);
  }
  // Without spaces, and never half a character.
  assert.equal(clean("马".repeat(30), 10), "马".repeat(9) + "…");
  assert.equal(clean("😀".repeat(9), 6), "😀😀…");
});

test("the answer stays until Scend acts for a later request", () => {
  const n = new Narration();
  const area = { x: 0, y: 0, w: 100, h: 50 };
  n.begin();
  n.reply("Hey!", { x: 1, y: 1 }, area);
  // Not old while its own request ends.
  assert.deepEqual(n.outdated(), []);
  assert.doesNotMatch(n.describe(), /last answer/);
  n.apply({ action: "narrate", id: "a", text: "x", x: 1, y: 1 });
  n.begin();
  assert.equal(n.size, 2);
  assert.match(n.describe(), /"reply" is your last answer/);
  assert.deepEqual(n.outdated(), ["reply"]);
  assert.deepEqual(n.outdated(), []);
  assert.deepEqual([...n.blocks.keys()], ["a"]);
  // One the model changed for this request is part of it.
  n.reply("Done", { x: 1, y: 1 }, area);
  n.begin();
  n.apply({ action: "narrate_resize", id: "reply", size: 30 });
  assert.deepEqual(n.outdated(), []);
  n.begin();
  assert.deepEqual(n.outdated(), ["reply"]);
});

test("text from earlier requests makes room for new text", () => {
  const n = new Narration();
  const show = (id) =>
    n.apply({ action: "narrate", id, text: "x", x: 1, y: 1 });
  n.begin();
  for (const id of ["a", "b", "c"]) show(id);
  assert.throws(() => show("d"), /At most 3/);
  n.begin();
  show("a");
  assert.deepEqual(show("d").drop, ["b"]);
  assert.deepEqual([...n.blocks.keys()], ["a", "c", "d"]);
});

test("the answer keeps hanging from the bar until the model moves it", () => {
  const n = new Narration();
  n.reply("Hi", { x: 5, y: 50 }, { x: 0, y: 0, w: 9, h: 9 });
  n.hang({ x: 5, y: 90 }, { x: 0, y: 5, w: 9, h: 9 });
  const resized = n.apply({ action: "narrate_resize", id: "reply", size: 20 });
  assert.deepEqual(resized.view.at, { x: 5, y: 90 });
  n.apply({ action: "narrate_move", id: "reply", x: 9, y: 9 });
  n.hang({ x: 5, y: 10 }, { x: 0, y: 0, w: 9, h: 9 });
  assert.equal(n.blocks.get("reply").at, undefined);
});

test("blocks take a new tone when the screen behind changes", () => {
  const n = new Narration();
  const grid = (v) => ({
    width: 2,
    height: 2,
    luma: new Uint8Array(4).fill(v),
  });
  n.seen(grid(250));
  n.apply({ action: "narrate", id: "a", text: "x", x: 1, y: 1 });
  assert.deepEqual(n.retone(), []);
  n.seen(grid(10));
  assert.deepEqual(n.retone(), [{ id: "a", tone: "light" }]);
});
