const test = require("node:test");
const assert = require("node:assert/strict");
const { look, find, luma } = require("../app/quiet");
const { brief, readingTime, Narration, REPLY } = require("../app/narrate");

// A white 1280 x 720 screen at half size, with stripes of "words" in boxes.
const screen = { x: 0, y: 0, width: 1280, height: 720 };
function page(boxes, back = 255) {
  const width = 640,
    height = 360;
  const v = new Uint8Array(width * height).fill(back);
  for (const b of boxes)
    for (let y = b.y >> 1; y < (b.y + b.height) >> 1; y++)
      for (let x = b.x >> 1; x < (b.x + b.width) >> 1; x++)
        if (y % 10 < 6 && x % 4 < 2) v[y * width + x] = 255 - back;
  return look({ luma: v, width, height }, screen.width);
}
const sizes = [
  { width: 400, height: 140 },
  { width: 300, height: 190 },
  { width: 540, height: 110 },
];
const home = { x: 640, y: 60 };
const over = (a, b) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

test("an answer stays at the bar when nothing is there", () => {
  assert.equal(find(page([]), sizes, home, screen), null);
  const low = page([{ x: 0, y: 400, width: 1280, height: 300 }]);
  assert.equal(find(low, sizes, home, screen), null);
  // Also at a bar on the lower edge, where it hangs above.
  const high = page([{ x: 0, y: 0, width: 1280, height: 300 }]);
  assert.equal(
    find(high, sizes, { x: 640, y: 660, above: true }, screen),
    null,
  );
});

test("a long answer steps aside a little, on light and dark", () => {
  const text = { x: 0, y: 50, width: 560, height: 660 };
  for (const back of [255, 0]) {
    const at = find(page([text], back), sizes, home, screen);
    const box = { ...sizes[at.size], x: at.x, y: at.y };
    assert.equal(over(box, text), false);
    assert.ok(Math.abs(box.x + box.width / 2 - home.x) <= 240);
    assert.equal(box.y, home.y);
  }
  // A header under the bar: just below it.
  const header = { x: 0, y: 50, width: 1280, height: 60 };
  const low = find(page([header]), sizes, home, screen);
  assert.ok(low.y > 110 && low.y <= 200);
});

test("it never goes to a far corner", () => {
  // Empty only at the sides, or only at the bottom: it stays at the bar.
  for (const text of [
    { x: 300, y: 50, width: 640, height: 660 },
    { x: 0, y: 0, width: 1280, height: 450 },
    { x: 0, y: 0, width: 1280, height: 720 },
  ])
    assert.equal(find(page([text]), sizes, home, screen), null);
  // The same at a bar on the lower edge.
  const top = { x: 0, y: 260, width: 1280, height: 460 };
  const low = { x: 640, y: 660, above: true };
  assert.equal(find(page([top]), sizes, low, screen), null);
});

test("one word at the edge counts, a thin line doesn't", () => {
  const map = page([{ x: 100, y: 100, width: 24, height: 12 }]);
  assert.equal(map.empty({ x: 110, y: 90, width: 400, height: 140 }), false);
  assert.equal(map.empty({ x: 200, y: 90, width: 400, height: 140 }), true);
  const v = new Uint8Array(640 * 360).fill(255);
  for (let y = 0; y < 360; y++) v[y * 640 + 200] = 221;
  const line = look({ luma: v, width: 640, height: 360 }, 1280);
  assert.equal(line.empty({ x: 300, y: 90, width: 400, height: 140 }), true);
});

test("it never covers a mark", () => {
  const text = { x: 0, y: 50, width: 560, height: 660 };
  const mark = { x: 580, y: 50, width: 700, height: 60 };
  const at = find(page([text]), sizes, home, screen, { avoid: [mark] });
  assert.equal(over({ ...sizes[at.size], ...at }, mark), false);
  assert.ok(at.y >= 110);
});

test("brightness works for both byte orders", () => {
  assert.deepEqual(
    [...luma(Uint8Array.from([255, 255, 255, 255, 0, 0, 0, 255]))],
    [254, 0],
  );
});

test("about three lines is brief", () => {
  assert.equal(brief("Yes, it went out this morning."), true);
  assert.equal(brief("word ".repeat(26)), true);
  assert.equal(brief("word ".repeat(40)), false);
  assert.equal(brief("One\nTwo\nThree\nFour"), false);
  assert.equal(brief("你".repeat(60)), true);
  assert.equal(brief("你".repeat(80)), false);
  assert.ok(readingTime("Yes.") >= 10000);
  assert.ok(readingTime("a".repeat(130)) > readingTime("Yes."));
});

test("an answer that moved no longer hangs from the bar", () => {
  const n = new Narration();
  n.reply("A long answer", { x: 600, y: 50 }, { x: 400, y: 50, w: 200, h: 90 });
  n.settle({ x: 700, y: 100, w: 200, h: 200 }, "light");
  n.hang({ x: 10, y: 10 }, { x: 0, y: 0, w: 1, h: 1 });
  const reply = n.blocks.get(REPLY);
  assert.equal(reply.at, undefined);
  assert.equal(reply.area.x, 700);
  assert.equal(reply.tone, "light");
});
