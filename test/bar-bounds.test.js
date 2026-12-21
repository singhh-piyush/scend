const test = require("node:test");
const assert = require("node:assert/strict");
const {
  frame,
  barFrame,
  draggedPill,
  review,
  reviewHeight,
  reviewBounds,
} = require("../app/bar-bounds");

const area = { x: -1440, y: 30, width: 1440, height: 850 };

test("the bar window is fixed and the pill starts at the top centre", () => {
  const { bounds, pill, inside } = barFrame(area, null);
  assert.deepEqual(bounds, { x: -1000, y: 30, ...frame });
  assert.deepEqual(pill, { x: -720, y: 42, up: false });
  assert.deepEqual(inside, { x: 280, y: 12, up: false });
});

test("the same pill position always gives the same window", () => {
  const first = barFrame(area, { x: -300, y: 300, up: false });
  assert.deepEqual(barFrame(area, first.pill), first);
});

test("near a display edge the pill moves inside the window, not off screen", () => {
  // Dragged against the right edge: the window stops, the pill keeps its place.
  const right = barFrame(area, { x: -250, y: 42, up: false });
  assert.equal(right.bounds.x + right.bounds.width, area.x + area.width);
  assert.equal(right.pill.x, -250);
  assert.equal(right.inside.x, 310);
  // Too close to fit the widest state: the pill is pulled in.
  assert.equal(barFrame(area, { x: -5, y: 42 }).pill.x, -242);
  // A pill that grows down keeps room for the tallest state below it.
  const low = barFrame(area, { x: -720, y: 870, up: false });
  assert.equal(low.pill.y, area.y + area.height - 184);
  assert.equal(low.bounds.y + low.bounds.height, area.y + area.height);
});

test("a pill in the lower half grows up, with its bottom edge as the anchor", () => {
  const window = { x: -1000, y: 160, ...frame };
  const pill = draggedPill(area, window, {
    x: 100,
    y: 668,
    width: 360,
    height: 56,
  });
  assert.deepEqual(pill, { x: -720, y: 884, up: true });
  const placed = barFrame(area, pill);
  assert.deepEqual(placed.pill, { x: -720, y: 876, up: true });
  assert.equal(placed.bounds.y + placed.bounds.height, area.y + area.height);
  assert.equal(placed.inside.y, 716);
  // Back in the upper half, it grows down again.
  const up = draggedPill(area, placed.bounds, {
    x: 100,
    y: 100 - 56,
    width: 360,
    height: 56,
  });
  assert.equal(up.up, false);
});

test("a small display shrinks the window to its work area", () => {
  const small = { x: 0, y: 22, width: 350, height: 514 };
  const { bounds, pill } = barFrame(small, null);
  assert.deepEqual(bounds, small);
  assert.equal(pill.x, 175);
});

test("the approval card is laid over the pill, which fits inside it", () => {
  const secondary = { x: 983, y: 1080, width: 1536, height: 816 };
  const pill = { x: 1310, y: 1092, width: 320, height: 34 };
  assert.deepEqual(reviewBounds(secondary, pill, 220), {
    x: 1300,
    y: 1092,
    width: 340,
    height: 220,
    up: false,
    from: { x: 10, y: 0, width: 320, height: 34 },
  });
  // A pill that grows up keeps its bottom edge; the card grows upwards.
  const low = { ...pill, y: 1700 };
  const above = reviewBounds(secondary, low, 220, true);
  assert.equal(above.y + above.height, 1734);
  assert.deepEqual(above.from, { x: 10, y: 186, width: 320, height: 34 });
  assert.equal(above.up, true);
  // The thinking circle starts the morph from its own place.
  const circle = { x: 1502, y: 1092, width: 56, height: 56 };
  assert.deepEqual(reviewBounds(secondary, circle, 200).from, {
    x: 142,
    y: 0,
    width: 56,
    height: 56,
  });
  // It never leaves the work area beside a display edge.
  assert.equal(reviewBounds(area, { ...pill, x: -1500, y: 40 }).x, -1440);
  assert.equal(reviewBounds(area, { ...pill, x: -290, y: 40 }).x, -340);
});

test("a tall pill makes the card at least as tall, within the limit", () => {
  const pill = { x: 100, y: 40, width: 460, height: 376 };
  const bounds = reviewBounds(area, pill, 180);
  assert.equal(bounds.height, 376);
  assert.equal(bounds.from.height, 376);
  assert.equal(reviewBounds(area, { ...pill, height: 900 }, 180).height, 480);
});

test("approval fits a small work area, centred without a pill", () => {
  const small = { x: 0, y: 0, width: 1100, height: 300 };
  const pill = { x: 10, y: 120, width: 320, height: 56 };
  const near = reviewBounds(small, pill, 200);
  assert.equal(near.x, 0);
  assert.equal(near.y, 100);
  assert.equal(near.from.y, 20);
  assert.deepEqual(reviewBounds(small, null, 200), {
    x: 380,
    y: 50,
    width: 340,
    height: 200,
    up: false,
    from: { x: 10, y: 0, width: 320, height: 34 },
  });
});

test("the card's measured height is kept inside the range the exposure check expects", () => {
  assert.equal(reviewHeight(undefined), review.fallback);
  assert.equal(reviewHeight(NaN), review.fallback);
  assert.equal(reviewHeight(40), 170);
  assert.equal(reviewHeight(260.4), 260);
  assert.equal(reviewHeight(9000), 480);
});
