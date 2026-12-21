const test = require("node:test");
const assert = require("node:assert/strict");
const {
  Annotations,
  check,
  choose,
  composite,
  findWords,
  paint,
  MAX,
} = require("../app/annotate");
const { COLORS, contrast, ink } = require("../app/ink");
const { requested } = require("../app/driver-tools");
const { validate } = require("../app/commands");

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

test("a call needs one to eight marks", () => {
  const marks = Array(8).fill({ kind: "point", target: "Save" });
  assert.equal(checked(marks).length, 8);
  assert.throws(() => checked([]), /1 to 8 marks/);
  assert.throws(() => checked([...marks, marks[0]]), /1 to 8 marks/);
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

test("acting clears pointers and next-action marks, finishing clears task marks", () => {
  const a = showing([
    ...["point", "circle", "arrow", "highlight"].map((kind) => ({
      kind,
      id: kind,
      target: area,
    })),
    {
      kind: "text",
      id: "hint",
      target: area,
      text: "Here",
      until: "next_action",
    },
    { kind: "circle", id: "end", target: area, until: "task_end" },
    { kind: "path", id: "drawing", points: [0, 0, 50, 50] },
    { kind: "arrow", id: "pin", target: area, until: "manual" },
  ]);
  assert.deepEqual(a.acting().sort(), [
    "arrow",
    "circle",
    "highlight",
    "hint",
    "point",
  ]);
  assert.deepEqual(a.finished(), ["end"]);
  assert.deepEqual(a.begin(), ["drawing"]);
  assert.equal(a.size, 1);
  assert.deepEqual(a.begin(), ["pin"]);
  assert.equal(a.size, 0);
});

test("pointers fade before text and drawings, manual marks stay", () => {
  const a = showing([
    { kind: "circle", id: "ring", target: area },
    { kind: "text", id: "note", text: "Done", target: area },
    { kind: "path", id: "line", points: [0, 0, 100, 100] },
    { kind: "point", id: "pin", target: area, until: "manual" },
  ]);
  assert.deepEqual(a.finished(), []);
  assert.deepEqual(a.linger(), ["ring"]);
  assert.deepEqual(a.linger(true).sort(), ["line", "note"]);
  assert.deepEqual(a.clear(), ["pin"]);
});

test("only manual marks survive the next request", () => {
  const a = showing(
    ["auto", "next_action", "task_end", "manual"].map((until) => ({
      kind: "point",
      id: until,
      target: area,
      until,
    })),
  );
  assert.deepEqual(a.begin().sort(), ["auto", "next_action", "task_end"]);
  assert.deepEqual(a.begin(), ["manual"]);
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

test("the oldest automatic mark makes room before a manual one", () => {
  const a = showing({
    kind: "point",
    id: "pin",
    target: area,
    until: "manual",
  });
  const add = (id) => a.add({ kind: "point", id, target: area, until: "auto" });
  for (let i = 1; i < MAX.marks; i++) assert.deepEqual(add(`p${i}`), []);
  assert.deepEqual(add("new"), ["p1"]);
  assert.equal(a.size, MAX.marks);
  assert.deepEqual(a.remove(["pin", "p1", "new"]), ["pin", "new"]);
});

test("text and labels share a limit that spares unlabelled marks", () => {
  const a = showing({ kind: "point", id: "plain", target: area });
  for (let i = 0; i < MAX.labels; i++) {
    assert.deepEqual(
      a.add({
        kind: "arrow",
        id: `a${i}`,
        label: "Here",
        target: area,
        until: "auto",
      }),
      [],
    );
  }
  const [note] = checked({
    kind: "text",
    id: "note",
    text: "Next",
    target: area,
  });
  assert.deepEqual(a.add(note), ["a0"]);
  assert.deepEqual(a.add({ ...note, text: "Done" }), []);
  assert.equal(a.size, MAX.labels + 1);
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
  const steps = requested([], "annotate", { marks });
  assert.deepEqual(steps, [{ action: "annotate", marks }]);
  validate(steps);
  assert.deepEqual(
    steps[0].marks.map((m) => m.target),
    [{ text: "Save" }, { x: 10, y: 20 }],
  );
});
