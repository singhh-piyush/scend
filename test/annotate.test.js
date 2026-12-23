const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const {
  Annotations,
  asksToClear,
  check,
  choose,
  clearsScreen,
  composite,
  findWords,
  paint,
  MAX,
} = require("../app/annotate");
const { COLORS, contrast, ink } = require("../app/ink");
const { requested } = require("../app/driver-tools");
const { validate, LocalCommands } = require("../app/commands");

function checked(marks) {
  const step = { action: "annotate", marks };
  check(step);
  return step.marks;
}

test("a target can be words or coordinates beside kind", () => {
  const [arrow, circle] = checked([
    { kind: "arrow", target: "Save as" },
    { kind: "circle", x: 0, y: 80, w: 100, h: 30 },
  ]);
  assert.deepEqual(arrow.target, { text: "Save as" });
  assert.deepEqual(circle.target, { x: 0, y: 80, w: 100, h: 30 });
});

test("paths accept flat lists, strings and point objects", () => {
  const expected = [
    { x: 10, y: 20 },
    { x: 30.5, y: 40 },
  ];
  for (const points of [
    [10, 20, 30.5, 40],
    "10,20 30.5,40",
    structuredClone(expected),
  ]) {
    const [path] = checked({ kind: "path", points });
    assert.deepEqual(path.points, expected);
  }
});

const area = { x: 100, y: 200, w: 300, h: 150 };

test("circle and rect strokes keep their geometry", () => {
  const [sketch] = checked({
    kind: "sketch",
    target: area,
    strokes: [
      { shape: "circle", x: 50, y: 45, r: 15 },
      { shape: "rect", x: 10, y: 20, w: 70, h: 40 },
    ],
  });
  const [circle, rect] = sketch.strokes;
  assert.equal(circle.shape, "ellipse");
  assert.deepEqual(
    [circle.x, circle.y, circle.rx, circle.ry],
    [50, 45, 15, 15],
  );
  assert.equal(rect.shape, "polygon");
  assert.deepEqual(rect.points, [
    { x: 10, y: 20 },
    { x: 80, y: 20 },
    { x: 80, y: 60 },
    { x: 10, y: 60 },
  ]);
});

test("checking twice preserves generated names and normalized marks", () => {
  const step = {
    action: "annotate",
    marks: [
      { kind: "point", target: "Save" },
      { kind: "path", id: "route", points: "0,0 20,30", fill: true },
    ],
  };
  check(step);
  const once = structuredClone(step.marks);
  assert.equal(once[0].named, false);
  assert.equal(once[1].named, true);
  check(step);
  assert.deepEqual(step.marks, once);
});

test("errors identify the bad mark and how to fix it", () => {
  const good = { kind: "point", target: "Save" };
  const cases = [
    [{ kind: "dot" }, /kind.*point.*circle/i],
    [{ kind: "arrow" }, /target.*text.*element.*x and y/i],
    [{ kind: "point", x: 1001, y: 0 }, /x and y.*0 to 1000/i],
    [{ kind: "text", target: area, text: " " }, /needs text/i],
    [{ kind: "path", points: [0, 1, 2] }, /points.*x and.*y/i],
    [{ kind: "path", points: [0, 1, 2, -1] }, /point.*0 to 1000/i],
    [{ ...good, color: "mud" }, /color.*#RRGGBB/i],
    [{ ...good, until: "forever" }, /until.*task_end.*manual/i],
    [
      {
        kind: "sketch",
        target: area,
        strokes: [
          { shape: "circle", x: 50, y: 50, r: 10 },
          { shape: "rect", x: 80, y: 20, w: 30, h: 10 },
        ],
      },
      /Stroke 2.*rect.*0 to 100/i,
    ],
  ];
  for (const [bad, message] of cases) {
    assert.throws(
      () => checked([good, bad]),
      (error) => {
        assert.match(error.message, /Mark 2/i);
        assert.match(error.message, message);
        return true;
      },
    );
  }
});

test("a call needs 1 to 24 marks", () => {
  const marks = Array(24).fill({ kind: "point", target: "Save" });
  assert.equal(checked(marks).length, 24);
  assert.throws(() => checked([]), /1 to 24 marks/);
  assert.throws(() => checked([...marks, marks[0]]), /1 to 24 marks/);
});

function word(text, left, top, flags = 0, confidence = 0.95) {
  return {
    text,
    confidence,
    rect: { left, top, right: left + 40, bottom: top + 10 },
    flags,
  };
}

test("a phrase spans its words in screen coordinates", () => {
  const words = [
    word("File", 5, 10),
    word("Save", 50, 10),
    word("As…", 95, 11, 2),
  ];
  assert.deepEqual(findWords(words, "save as", 500, 250), [
    { x: 100, y: 40, w: 170, h: 44, whole: false },
  ]);
});

test("every whole line wins over a match in a sentence", () => {
  const words = [
    word("Save", 20, 10),
    word("changes", 65, 10, 2),
    word("Save", 40, 60, 3),
    word("SAVE", 200, 90),
  ];
  assert.deepEqual(findWords(words, "save", 1000, 1000), [
    { x: 40, y: 60, w: 40, h: 10, whole: true },
    { x: 200, y: 90, w: 40, h: 10, whole: true },
  ]);
});

test("a phrase needs nearby, confident words on one line", () => {
  for (const words of [
    [word("Save", 10, 10, 2), word("as", 55, 22)],
    [word("Save", 10, 10), word("as", 220, 10)],
    [word("Save", 10, 10), word("as", 55, 10, 2, 0.1)],
  ]) {
    assert.deepEqual(findWords(words, "save as", 500, 250), []);
  }
});

const left = { x: 100, y: 40, w: 40, h: 20 };
const right = { x: 300, y: 40, w: 40, h: 20 };

test("repeated words need a hint to pick the nearest match", () => {
  assert.equal(choose([]), null);
  assert.deepEqual(choose([left]), left);
  assert.equal(choose([left, right]), null);
  assert.deepEqual(choose([left, right], { x: 310, y: 50 }), right);
  assert.deepEqual(choose([right, left], { x: 130, y: 50 }), left);
});

test("every named text colour contrasts with its box on light and dark screens", () => {
  for (const brightness of [0, 255]) {
    const grid = {
      width: 2,
      height: 2,
      luma: new Uint8Array(4).fill(brightness),
    };
    for (const color of COLORS) {
      const text = paint({ kind: "text", color }, grid, area);
      assert.ok(["dark", "light"].includes(text.tone));
      const ratio = contrast(text.ink, ink("accent", text.tone));
      assert.ok(ratio >= 3, `${color} at brightness ${brightness}: ${ratio}`);
    }
  }
});

function showing(marks) {
  const a = new Annotations();
  a.begin();
  for (const mark of checked(marks)) a.add(mark);
  return a;
}

test("labels on an app go when Scend acts on a later request, or scrolls", () => {
  const a = showing([
    ...["point", "circle", "arrow", "highlight"].map((kind) => ({
      kind,
      id: kind,
      target: area,
    })),
    { kind: "arrow", id: "label", target: area, label: "Core" },
    {
      kind: "circle",
      id: "press",
      target: area,
      label: "Press this",
      until: "next_action",
    },
    { kind: "text", id: "note", target: area, text: "Here" },
    { kind: "path", id: "drawing", points: [0, 0, 50, 50] },
  ]);
  const again = [...a.marks.values()];
  assert.deepEqual(a.acting().sort(), [
    "arrow",
    "circle",
    "highlight",
    "point",
    "press",
  ]);
  assert.deepEqual([...a.marks.keys()], ["label", "note", "drawing"]);
  // A question about the labels leaves them. Work on something else doesn't.
  a.begin();
  assert.equal(a.size, 3);
  assert.deepEqual(a.acting(), ["label"]);
  for (const m of again) a.add({ ...m, request: undefined });
  a.acting();
  assert.ok(a.marks.has("label"));
  assert.deepEqual(a.acting(true), ["label"], "scrolled away");
  assert.deepEqual([...a.marks.keys()].sort(), ["drawing", "note"]);
});

test("generated names avoid collisions and explicit names replace marks", () => {
  const a = new Annotations();
  const [point] = checked({ kind: "point", target: "Open" });
  const first = a.name(point);
  a.add({ ...point, id: first });
  const second = a.name(point);
  assert.notEqual(second, first);
  a.add({ ...point, id: second });
  assert.ok(![first, second].includes(a.name(point)));
  const [update] = checked({ kind: "circle", id: first, target: "Close" });
  assert.equal(a.name(update), first);
  assert.deepEqual(a.add(update), []);
  assert.equal(a.size, 2);
});

test("only bare pointers make room, drawings and labels are never dropped", () => {
  const a = showing({ kind: "path", id: "line", points: [0, 0, 50, 50] });
  const add = (id) => a.add({ kind: "point", id, target: area, until: "auto" });
  for (let i = 1; i < MAX.marks; i++) assert.deepEqual(add(`p${i}`), []);
  assert.deepEqual(add("new"), ["p1"]);
  assert.equal(a.size, MAX.marks);
  assert.ok(a.marks.has("line"));
});

test("a label past the limit is refused, and none of the others goes", () => {
  const a = new Annotations();
  const label = (id) => ({ kind: "text", id, text: "Here", target: area });
  for (let i = 0; i < MAX.labels; i++) a.add(label("l" + i));
  assert.throws(() => a.add(label("more")), /already 40 labels/);
  assert.deepEqual(a.add({ ...label("l0"), text: "New" }), []);
  assert.equal(a.size, MAX.labels);
  assert.equal(a.marks.get("l0").text, "New");
});

test("a name used twice in one call, or before for something else, stays apart", () => {
  const a = new Annotations();
  const text = { kind: "text", id: "part", named: true, target: area };
  a.add(text);
  assert.equal(a.name(text), "part", "a later call may change it");
  assert.equal(a.name(text, new Set(["part"])), "part-2");
  a.begin();
  assert.equal(a.name({ ...text, kind: "sketch" }), "part-2");
});

test("only words that ask for it clear the screen", () => {
  for (const said of [
    "clear the drawings",
    "Please remove the drawing.",
    "erase all my sketches from the screen",
    "清除画",
    "그림 지워줘",
  ]) {
    assert.ok(clearsScreen(said), said);
    assert.ok(asksToClear(said), said);
  }
  for (const said of [
    "remove the labels",
    "draw a sun",
    "clear the drawing in Paint",
    "delete drawing.png",
  ])
    assert.ok(!clearsScreen(said), said);
  for (const said of ["label it with fun facts", "make the rocket smaller"])
    assert.ok(!asksToClear(said), said);
  const local = new LocalCommands();
  assert.equal(local.match("clear the drawings"), undefined);
  local.drawn = () => true;
  const step = local.match("clear the drawings");
  assert.equal(step.asked, true);
  assert.doesNotThrow(() => validate([step]));
});

test("premultiplied BGRA blends once over an opaque screenshot", () => {
  const under = Buffer.from([
    10, 20, 30, 255, 90, 60, 30, 255, 12, 34, 56, 255,
  ]);
  const over = Buffer.from([0, 0, 0, 0, 10, 20, 80, 85, 200, 150, 100, 255]);
  assert.deepEqual(
    composite(under, over),
    Buffer.from([10, 20, 30, 255, 70, 60, 100, 255, 200, 150, 100, 255]),
  );
  assert.equal(composite(under, Buffer.alloc(4)), null);
});

test("one annotate call becomes one valid step with all its marks", () => {
  const marks = [
    { kind: "circle", target: "Save" },
    { kind: "point", x: 10, y: 20 },
  ];
  const steps = requested([], "annotate", { marks, done: false });
  assert.deepEqual(steps, [{ action: "annotate", marks }]);
  assert.deepEqual(
    requested([], "annotate", { marks, done: true, say: " Here. " }),
    [{ action: "annotate", marks, done: true, say: "Here." }],
  );
  validate(steps);
  assert.deepEqual(
    steps[0].marks.map((m) => m.target),
    [{ text: "Save" }, { x: 10, y: 20 }],
  );
});

test("Scend points in blue unless the mark means something else", () => {
  const at = { x: 1, y: 1, w: 9, h: 9 };
  const arrow = { kind: "arrow" };
  assert.equal(paint(arrow, null, at).ink, ink("blue"));
  assert.equal(paint({ ...arrow, color: "red" }, null, at).ink, ink("red"));
  // On a picture Scend drew, the name of a part keeps the plain ink.
  assert.notEqual(paint(arrow, null, at, "house").ink, ink("blue"));
});

test("a line gets an edge only where the screen would hide it, never a pale one", () => {
  const screen = (...luma) => ({ width: luma.length, height: 1, luma });
  const at = { x: 0, y: 0, w: 1000, h: 1000 };
  const [light, dark] = [ink("accent", "light"), ink("accent", "dark")];
  const arrow = { kind: "arrow" };
  for (const luma of [250, 15])
    assert.equal(paint(arrow, screen(luma), at).edge, null);
  assert.equal(paint(arrow, screen(125), at).edge, dark);
  assert.equal(paint(arrow, null, at).edge, dark);
  // A flowchart over a grey and dark wallpaper is white, without an edge.
  const flow = (...luma) =>
    paint({ kind: "diagram", nodes: [{}] }, screen(...luma), at);
  assert.deepEqual(
    [flow(145, 140, 15).ink, flow(145, 140, 15).edge],
    [light, null],
  );
  // Over white and dark no colour does without one.
  const both = flow(250, 240, 15);
  assert.deepEqual([both.ink, both.edge], [light, dark]);
  // On a picture: a black arrow into something black.
  const picture = {
    place: at,
    strokes: [{ shape: "ellipse", x: 50, y: 50, rx: 9, ry: 9, fill: "black" }],
  };
  const into = (x) =>
    paint(arrow, screen(250), { x, y: 500, w: 0, h: 0 }, "cell", picture).edge;
  assert.equal(into(500), light);
  assert.equal(into(100), null);
});

test("SCEND_DRAWINGS keeps a drawing as the model sent it", (t) => {
  const file = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "drawings-")),
    "kept.jsonl",
  );
  process.env.SCEND_DRAWINGS = file;
  t.after(() => {
    delete process.env.SCEND_DRAWINGS;
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  });
  const marks = [
    { kind: "sketch", strokes: [{ shape: "text", text: "X X", x: 1, y: 2 }] },
  ];
  const step = { action: "annotate", marks: structuredClone(marks) };
  check(step);
  check(step);
  const lines = fs.readFileSync(file, "utf8").trim().split("\n");
  assert.deepEqual(
    lines.map((l) => JSON.parse(l)),
    [marks],
  );
});

test("a drawing is taken with what models get slightly wrong", () => {
  const [flow] = checked([
    {
      kind: "diagram",
      title: "Mitosis: one cell becomes two",
      nodes: [
        { id: "a", text: "Prophase\n" + "Chromatin condenses. ".repeat(5) },
        { id: "b", text: "word ".repeat(100), color: "teal" },
      ],
    },
  ]);
  // A heading is shown, long steps are whole, and a cut ends at a word.
  assert.equal(flow.label, "Mitosis: one cell becomes two");
  assert.equal(flow.side, "above");
  assert.match(flow.nodes[0].text, /^Prophase\n.*condenses\.$/);
  assert.ok(flow.nodes[1].text.length <= MAX.step);
  assert.match(flow.nodes[1].text, /word…$/);
  // A fine line is drawn as fine as it goes.
  const [cell] = checked([
    {
      kind: "sketch",
      strokes: [
        {
          shape: "line",
          points: [
            [0, 0],
            [9, 9],
          ],
          width: 0.3,
          color: "grey",
        },
      ],
    },
  ]);
  assert.equal(cell.strokes[0].width, 0.5);
});
