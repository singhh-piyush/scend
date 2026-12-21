const test = require("node:test");
const assert = require("node:assert/strict");
const {
  arrow,
  ring,
  sketch,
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
