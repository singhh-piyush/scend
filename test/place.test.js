const test = require("node:test");
const assert = require("node:assert/strict");
const {
  nearestFree,
  beside,
  edgeToward,
  room,
  apart,
  within,
  overlap,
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

test("a picture stays where it was asked for when nothing is there", () => {
  const rect = { x: 300, y: 100, width: 200, height: 300 };
  const beside = { x: 500, y: 100, width: 100, height: 300 };
  assert.deepEqual(room(rect, [beside], screen), { ...rect, k: 1, free: true });
});

test("a picture moves clear of another, and shrinks only when it must", () => {
  const other = { x: 300, y: 100, width: 200, height: 400 };
  const moved = room({ ...other, width: 220 }, [other], screen);
  assert.equal(moved.k, 1);
  assert.ok(moved.free && !overlap(moved, other));
  const wide = room(
    { x: 200, y: 100, width: 400, height: 300 },
    [other],
    screen,
  );
  assert.ok(wide.k < 1 && wide.free && !overlap(wide, other));
  assert.ok(Math.abs(wide.width / wide.height - 4 / 3) < 1e-9);
});

test("a full screen gives the smallest picture and says it is not free", () => {
  const all = { x: 0, y: 0, ...screen };
  const r = room({ x: 100, y: 100, width: 300, height: 300 }, [all], screen);
  assert.equal(r.free, false);
  assert.equal(r.k, 0.5);
});

test("names written over small shapes go beside them, in a column", () => {
  const shapes = [0, 1, 2].map((i) => ({
    x: 100,
    y: 100 + i * 70,
    width: 90,
    height: 56,
  }));
  const names = shapes.map((s, i) => ({
    text: "Stage " + i,
    x: 90,
    y: s.y + 8,
    width: 200,
    height: 40,
  }));
  const out = apart(names, shapes);
  for (const [i, a] of out.entries()) {
    assert.equal(a.y, names[i].y);
    assert.equal(a.x, out[0].x);
    for (const s of shapes) assert.ok(!overlap(a, s));
  }
});

test("words in a shape, under a line or drawn twice stay", () => {
  const sign = { x: 100, y: 100, width: 200, height: 80 };
  const line = { x: 120, y: 160, width: 100, height: 6 };
  const title = { text: "Open", x: 130, y: 130, width: 140, height: 36 };
  const texts = [title, { ...title, x: 132, y: 132 }];
  assert.deepEqual(apart(texts, [sign, line]), texts);
});

test("a label keeps off what is on the screen when it can", () => {
  const screen = { x: 0, y: 0, width: 400, height: 400 };
  const target = { x: 180, y: 180, width: 40, height: 40 };
  const size = { width: 60, height: 20 };
  // With nothing there it goes to the right.
  assert.ok(beside(size, target, { screen }).x >= 220);
  // Everything right of the target is drawn on.
  const cell = 8,
    cols = 50,
    rows = 50;
  const cells = Uint8Array.from({ length: cols * rows }, (_, i) =>
    (i % cols) * cell >= 224 ? 1 : 0,
  );
  const kept = beside(size, target, {
    screen,
    map: { cell, cols, rows, cells },
  });
  assert.ok(kept.x + kept.width <= 224);
});

test("a label without an arrow lines up with its own target", () => {
  const screen = { x: 0, y: 0, width: 800, height: 400 };
  const field = { x: 40, y: 100, width: 160, height: 30 };
  const size = { width: 90, height: 20 };
  // A heading under the first half of the field, and a second field.
  const cell = 5,
    cols = 160,
    rows = 80;
  const cells = Uint8Array.from({ length: cols * rows }, (_, i) => {
    const x = (i % cols) * cell,
      y = Math.floor(i / cols) * cell;
    const heading = x < 105 && y >= 135 && y < 165;
    const above = x < 420 && y >= 60 && y < 95;
    const next = x >= 220 && x < 420 && y >= 100 && y < 130;
    return heading || above || next || x < 35 ? 1 : 0;
  });
  const spot = beside(size, field, {
    screen,
    near: 10,
    far: 52,
    map: { cell, cols, rows, cells },
  });
  assert.equal(spot.x + spot.width, field.x + field.width);
  assert.equal(spot.y, field.y + field.height + 10);
});

test("letters that stand for a part of a shape stay inside it", () => {
  const cell = { x: 100, y: 100, width: 250, height: 120 };
  const x = { x: 95, y: 130, width: 120, height: 50 };
  assert.deepEqual(within(x, [cell]), { ...x, x: 130 });
  const middle = { ...x, x: 165 };
  assert.deepEqual(within(middle, [cell]), middle);
  // Beside it, or too wide for it: left alone.
  const beside = { ...x, x: 20 };
  assert.equal(within(beside, [cell]), beside);
  const wide = { ...x, width: 240 };
  assert.equal(within(wide, [cell]), wide);
});

test("words across the edge of a shape go beside it, words on a backdrop stay", () => {
  const cell = { x: 100, y: 100, width: 250, height: 120 };
  const words = { text: "Prophase", x: 320, y: 150, width: 240, height: 20 };
  const [moved] = apart([words], [cell]);
  assert.ok(moved.x >= 350 && moved.y === words.y);
  const backdrop = { x: 0, y: 0, width: 400, height: 600 };
  assert.equal(apart([words], [backdrop])[0], words);
});

test("a picture that runs off the screen is moved onto it", () => {
  const spot = room({ x: 500, y: 100, width: 500, height: 300 }, [], screen);
  assert.ok(spot.x + spot.width <= screen.width && spot.free);
});
