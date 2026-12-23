const test = require("node:test");
const assert = require("node:assert/strict");
const {
  arrow,
  ring,
  sketch,
  fitWords,
  startAtX,
  curve,
  roundedRect,
} = require("../app/annotate-shapes");

function endpoints(path) {
  return path.match(/[MLQC][^MLQCZ]+/g).map((segment) => {
    const [x, y] = segment.slice(1).trim().split(/[ ,]+/).slice(-2).map(Number);
    return { x, y };
  });
}

test("the arrow shaft and the middle of its head meet at the tip", () => {
  const tail = { x: 80, y: 60 };
  for (const tip of [
    { x: 14, y: 125 },
    { x: 80, y: 10 },
    { x: 83.5, y: 61 },
  ]) {
    const { d, head } = arrow(tail, tip);
    assert.deepEqual(endpoints(d).at(-1), tip);
    const wings = endpoints(head);
    assert.equal(wings.length, 3);
    assert.deepEqual(wings[1], tip);
  }
});

function inside(points, x, y) {
  let odd = false;
  let a = points.at(-1);
  for (const b of points) {
    if (a.y > y !== b.y > y) {
      const crossing = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (x < crossing) odd = !odd;
    }
    a = b;
  }
  return odd;
}

for (const [width, height] of [
  [24, 24],
  [100, 30],
  [400, 40],
  [300, 200],
]) {
  for (const style of ["hand", "neat"]) {
    test(`a ${style} ring encloses all corners of a ${width}x${height} control`, () => {
      const box = { x: 50, y: 70, width, height };
      const { points } = ring(box, { style });
      for (const x of [box.x, box.x + width]) {
        for (const y of [box.y, box.y + height]) {
          assert.ok(inside(points, x, y), `corner (${x}, ${y}) outside ring`);
        }
      }
    });
  }
}

test("a sketch keeps its proportions in wide and tall boxes", () => {
  const stroke = {
    shape: "polyline",
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 100 },
    ],
  };
  for (const [width, height] of [
    [360, 120],
    [80, 240],
  ]) {
    const box = { x: 35, y: 65, width, height };
    const [path] = sketch([stroke], box);
    const points = endpoints(path.d);
    for (const { x, y } of points) {
      assert.ok(x >= box.x && x <= box.x + width);
      assert.ok(y >= box.y && y <= box.y + height);
    }
    const [a, b, c, d] = points;
    assert.equal(b.x - a.x, Math.min(width, height));
    assert.equal(d.y - a.y, b.x - a.x);
    assert.equal(c.y - b.y, (b.x - a.x) / 2);
  }
});

test("a curve passes through its points in order", () => {
  const points = [
    { x: 5, y: 8 },
    { x: 30, y: 70 },
    { x: 45, y: 20 },
    { x: 90, y: 60 },
  ];
  assert.deepEqual(endpoints(curve(points)), points);
});

test("a rounded rectangle closes its path", () => {
  assert.match(roundedRect({ x: 12, y: 18, width: 90, height: 24 }), /[zZ]$/);
});

// "Draw some images of mitosis" on a 700 px picture: no sizes, no widths, and
// x meant as the start of the words.
const BIG = { x: 1130, y: 150, width: 700, height: 700 };
const text = (text, x, y, more) => ({ shape: "text", text, x, y, ...more });

test("words in a large picture stay a readable size", () => {
  const sizes = (...strokes) => sketch(strokes, BIG).map((s) => s.size);
  assert.deepEqual(sizes(text("Prophase: DNA condenses", 45, 20)), [20]);
  // The title stays larger than a label.
  const [title, label, tiny] = sizes(
    text("Mitosis", 50, 5, { size: 10 }),
    text("Prophase", 50, 20, { size: 5 }),
    text("Anaphase", 50, 40, { size: 2 }),
  );
  assert.deepEqual([title, label, tiny], [32, 16, 12]);
  // Letters that stand for a thing keep the size of the picture.
  assert.deepEqual(sizes(text("X  X", 20, 20)), [70]);
});

test("outlines stay fine in a large picture, wide strokes grow with it", () => {
  const width = (w) =>
    sketch([{ shape: "ellipse", x: 50, y: 50, rx: 9, ry: 9, width: w }], BIG)[0]
      .width;
  assert.equal(width(undefined), 5);
  assert.equal(width(3), 7.5);
  assert.equal(width(10), 70);
});

test("words go on more lines instead of getting too small", () => {
  const measure = (t, size) => t.length * size * 0.5;
  const long = "Chromosomes line up at the equator";
  const fit = fitWords(long, 20, 120, 1e6, measure);
  assert.equal(fit.lines.join(" "), long);
  assert.ok(fit.lines.length > 1 && fit.size >= 12 && fit.width <= 120);
  assert.deepEqual(fitWords("Cell", 20, 120, 1e6, measure).lines, ["Cell"]);
  // No spaces to break at, and no room at all.
  assert.ok(fitWords("染色体排列在细胞中央", 20, 60, 1e6, measure).width <= 60);
  assert.ok(fitWords("Cell", 20, 0, 1e6, measure).size >= 12);
});

test("words whose x is meant as their start are read that way", () => {
  const cell = { x: 5, y: 10, width: 36, height: 17 };
  const frame = { x: 0, y: 0, width: 100, height: 100 };
  const w = (x, width) => ({ x, y: 18, width, height: 5 });
  assert.equal(startAtX([w(12, 24), w(45, 34)], [cell], frame), true);
  assert.equal(startAtX([w(23, 24), w(72, 34)], [cell], frame), false);
});
