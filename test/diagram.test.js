const test = require("node:test");
const assert = require("node:assert/strict");
const { layout, fit, route } = require("../app/diagram");
const { check, paint } = require("../app/annotate");

const box = (id, width = 100, height = 40) => ({ id, width, height });
const hit = (a, b) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
// Same numbers every run.
function random(seed) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

test("no box or line label ever covers another, in either direction", () => {
  const next = random(7);
  for (let round = 0; round < 60; round++) {
    const boxes = Array.from({ length: 2 + Math.floor(next() * 14) }, (_, i) =>
      box("n" + i, 60 + next() * 140, 30 + next() * 50),
    );
    const links = Array.from({ length: Math.floor(next() * 20) }, () => ({
      from: boxes[Math.floor(next() * boxes.length)].id,
      to: boxes[Math.floor(next() * boxes.length)].id,
      label: next() > 0.5 ? { width: 50, height: 20 } : undefined,
    })).filter((l) => l.from !== l.to);
    for (const direction of ["down", "right"]) {
      const plan = layout(boxes, links, direction);
      const parts = [
        ...plan.boxes,
        ...plan.lines.flatMap((l, i) =>
          l.words
            ? [
                {
                  x: l.words.x - links[i].label.width / 2,
                  y: l.words.y - links[i].label.height / 2,
                  ...links[i].label,
                },
              ]
            : [],
        ),
      ];
      assert.equal(
        parts.length,
        boxes.length + links.filter((l) => l.label).length,
      );
      for (const [i, a] of parts.entries()) {
        assert.ok(a.x > -0.01 && a.x + a.width < plan.width + 0.01);
        assert.ok(a.y > -0.01 && a.y + a.height < plan.height + 0.01);
        for (const b of parts.slice(i + 1)) assert.ok(!hit(a, b));
      }
    }
  }
});

test("steps run in order, and a link back doesn't change that", () => {
  const plan = layout(
    [box("a"), box("b"), box("c")],
    [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "c", to: "a" },
    ],
  );
  const [a, b, c] = plan.boxes;
  assert.ok(a.y < b.y && b.y < c.y);
  // The line back starts at c and ends at a.
  const back = plan.lines[2].points;
  assert.ok(back[0].y > back.at(-1).y);
  assert.match(route(back, false), /^M[\d.]+ [\d.]+C/);
});

test("a diagram stays readable and on the screen", () => {
  const plan = { width: 600, height: 400 };
  const screen = { width: 1000, height: 800 };
  const small = fit(plan, { x: 900, y: 700, width: 50, height: 50 }, screen);
  assert.equal(small.scale, 0.8);
  assert.ok(small.x + small.width <= 984 && small.y + small.height <= 784);
  const huge = fit(
    { width: 4000, height: 400 },
    { x: 0, y: 0, width: 1000, height: 800 },
    screen,
  );
  assert.ok(huge.width <= 968.001);
});

test("a diagram takes links by id or by words, and explains a bad one", () => {
  const step = (extra) => ({
    action: "annotate",
    marks: [
      { kind: "diagram", nodes: ["Start", { id: "e", text: "End" }], ...extra },
    ],
  });
  const good = step({
    links: [["Start", "e", "Go"], { from: "e", to: "Start" }],
  });
  check(good);
  assert.deepEqual(good.marks[0].links, [
    { from: "n0", to: "n1", text: "Go" },
    { from: "n1", to: "n0" },
  ]);
  assert.ok(good.marks[0].target.w);
  assert.throws(
    () => check(step({ links: [["Start", "nowhere"]] })),
    /ids of nodes/,
  );
  assert.throws(() => check(step({ links: [["e", "e"]] })), /lead to itself/);
  assert.throws(() => check(step({ nodes: [] })), /1 to 24 nodes/);
});

test("a round shape can be sized like a rect", () => {
  const step = {
    action: "annotate",
    marks: [
      {
        kind: "sketch",
        strokes: [{ shape: "ellipse", x: 44, y: 4, w: 12, h: 16 }],
      },
    ],
  };
  check(step);
  const [oval] = step.marks[0].strokes;
  assert.deepEqual([oval.x, oval.y, oval.rx, oval.ry], [50, 12, 6, 8]);
});

test("words in a mock-up stand out from what is under them", () => {
  const step = {
    action: "annotate",
    marks: [
      {
        kind: "sketch",
        aspect: 1.6,
        strokes: [
          { shape: "rect", x: 0, y: 0, w: 100, h: 100, fill: "#ffffff" },
          {
            shape: "rect",
            x: 5,
            y: 5,
            w: 20,
            h: 10,
            fill: "#101010",
            text: "Save",
          },
          { shape: "text", x: 50, y: 50, text: "Hello", color: "white" },
        ],
      },
    ],
  };
  check(step);
  const [, button, words] = paint(step.marks[0], null, null).strokes;
  const { contrast } = require("../app/ink");
  assert.ok(contrast(button.words, "#101010") > 4);
  assert.ok(contrast(words.words, "#ffffff") > 4);
});

test("a mockup keeps its parts in order and explains a wrong one", () => {
  const step = (extra) => ({
    action: "annotate",
    marks: [
      {
        kind: "mockup",
        parts: [
          { type: "heading", text: "Sign in" },
          { type: "row", parts: [{ type: "button", text: "OK" }, "or"] },
          { type: "checkbox" },
        ],
        ...extra,
      },
    ],
  });
  const good = step({ frame: "phone", side: [{ type: "list", items: ["A"] }] });
  check(good);
  const [m] = good.marks;
  assert.equal(m.frame, "phone");
  assert.deepEqual(m.parts[1].parts, [
    { type: "button", text: "OK" },
    { type: "text", text: "or" },
  ]);
  // One part without words is left out, not a reason to draw nothing.
  assert.equal(m.parts.length, 2);
  assert.deepEqual(m.side, [{ type: "list", items: ["A"] }]);
  assert.throws(() => check(step({ parts: [{ type: "video" }] })), /type is/);
  assert.throws(
    () => check(step({ parts: [{ type: "button" }] })),
    /needs parts/,
  );
});

test("a point just past the edge of a picture is moved onto it", () => {
  const step = (y) => ({
    action: "annotate",
    marks: [
      {
        kind: "sketch",
        strokes: [
          {
            shape: "polyline",
            points: [
              [0, 0],
              [50, y],
            ],
          },
        ],
      },
    ],
  });
  const near = step(108);
  check(near);
  assert.equal(near.marks[0].strokes[0].points[1].y, 100);
  assert.throws(() => check(step(300)), /0 to 100/);
});
