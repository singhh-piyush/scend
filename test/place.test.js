const test = require("node:test");
const assert = require("node:assert/strict");
const {
  nearestFree,
  beside,
  edgeToward,
  MARGIN,
  GAP,
} = require("../app/place");

const screen = { width: 800, height: 600 };
const size = { width: 120, height: 40 };

function clear(a, b, gap = 0) {
  return (
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}

function fits(box, wanted, bounds, obstacles, message) {
  assert.equal(box.width, wanted.width, message);
  assert.equal(box.height, wanted.height, message);
  assert.ok(box.x >= MARGIN && box.y >= MARGIN, message);
  assert.ok(box.x + box.width <= bounds.width - MARGIN, message);
  assert.ok(box.y + box.height <= bounds.height - MARGIN, message);
  for (const obstacle of obstacles) assert.ok(clear(box, obstacle), message);
}

test("a free box stays where it was wanted", () => {
  const want = { x: 150, y: 90, ...size };
  const other = { x: 150, y: 160, ...size };
  assert.deepEqual(nearestFree(want, [other], screen), want);
});

test("off-screen boxes stop at the margins", () => {
  assert.deepEqual(nearestFree({ x: -40, y: -10, ...size }, [], screen), {
    x: 8,
    y: 8,
    ...size,
  });
  assert.deepEqual(nearestFree({ x: 900, y: 700, ...size }, [], screen), {
    x: 672,
    y: 552,
    ...size,
  });
});

test("a box moves only as far as needed to clear a neighbour", () => {
  const want = { x: 120, y: 135, ...size };
  const other = { x: 120, y: 100, ...size };
  assert.deepEqual(nearestFree(want, [other], screen), { ...want, y: 148 });
});

test("a free spot is found in 500 seeded layouts", () => {
  let seed = 0x51ced;
  function int(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  }
  for (let i = 0; i < 500; i++) {
    const bounds = { width: 320 + int(800), height: 200 + int(600) };
    const width = 40 + int(160),
      height = 20 + int(60);
    const reserved = {
      x: MARGIN + int(bounds.width - width - 2 * MARGIN + 1),
      y: MARGIN + int(bounds.height - height - 2 * MARGIN + 1),
      width,
      height,
    };
    const obstacles = Array.from({ length: 20 }, () => ({
      x: int(bounds.width),
      y: int(bounds.height),
      width: 20 + int(240),
      height: 20 + int(120),
    })).filter((box) => clear(reserved, box, GAP));
    const want = { x: int(bounds.width), y: int(bounds.height), width, height };
    const box = nearestFree(want, obstacles, bounds);
    fits(
      box,
      want,
      bounds,
      obstacles,
      `layout ${i}, got ${JSON.stringify(box)}`,
    );
  }
});

test("on a full screen the box covers as little as possible", () => {
  const wall = { x: 0, y: 0, width: 988, height: 600 };
  const want = { x: 8, y: 100, ...size };
  const bounds = { width: 1016, height: 600 };
  // Only the rightmost 20 usable pixels are clear.
  const box = nearestFree(want, [wall], bounds);
  assert.equal(box.x + box.width, 1008);
});

test("a label prefers the requested side", () => {
  const target = { x: 350, y: 250, width: 100, height: 50 };
  for (const side of ["left", "right", "above", "below"]) {
    const box = beside(size, target, { screen, side });
    fits(box, size, screen, [target], side);
    if (side === "left") assert.ok(box.x + box.width <= target.x);
    if (side === "right") assert.ok(box.x >= target.x + target.width);
    if (side === "above") assert.ok(box.y + box.height <= target.y);
    if (side === "below") assert.ok(box.y >= target.y + target.height);
  }
});

test("a blocked side gives way to a clear spot", () => {
  const target = { x: 300, y: 250, width: 100, height: 50 };
  const wall = { x: 400, y: 0, width: 400, height: 600 };
  const box = beside(size, target, {
    screen,
    obstacles: [wall],
    side: "right",
  });
  fits(box, size, screen, [target, wall]);
});

test("labels fit beside all four screen corners", () => {
  for (const x of [0, 776]) {
    for (const y of [0, 576]) {
      const target = { x, y, width: 24, height: 24 };
      fits(
        beside(size, target, { screen }),
        size,
        screen,
        [target],
        `${x},${y}`,
      );
    }
  }
});

test("a full-width target leaves room above or below", () => {
  const target = { x: 0, y: 250, width: 800, height: 100 };
  const banner = { x: 0, y: 0, width: 800, height: 250 };
  const box = beside(size, target, {
    screen,
    obstacles: [banner],
    side: "above",
  });
  fits(box, size, screen, [target, banner]);
});

test("a surrounded target gets a label farther away", () => {
  const target = { x: 350, y: 250, width: 100, height: 100 };
  const obstacles = [
    { x: 0, y: 150, width: 800, height: 100 },
    { x: 0, y: 350, width: 800, height: 100 },
    { x: 0, y: 250, width: 350, height: 100 },
    { x: 450, y: 250, width: 350, height: 100 },
  ];
  const box = beside(size, target, { screen, obstacles });
  fits(box, size, screen, [target, ...obstacles]);
});

test("a leader leaves the box on the edge facing its point", () => {
  const box = { x: 20, y: 30, width: 100, height: 40 };
  assert.deepEqual(edgeToward(box, { x: 70, y: 0 }), { x: 70, y: 30 });
  assert.deepEqual(edgeToward(box, { x: -30, y: 50 }), { x: 20, y: 50 });
  assert.deepEqual(edgeToward(box, { x: 170, y: 70 }), { x: 120, y: 60 });
  assert.deepEqual(edgeToward(box, { x: 50, y: 90 }), { x: 60, y: 70 });
});
