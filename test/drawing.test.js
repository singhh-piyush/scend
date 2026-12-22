const test = require("node:test");
const assert = require("node:assert/strict");
const { Drawing, legacy } = require("../app/drawing");
const { validate } = require("../app/commands");

const main = {
  id: 1,
  bounds: { x: 0, y: 0, width: 2000, height: 1000 },
};
const second = {
  id: 2,
  bounds: { x: 2000, y: -200, width: 1000, height: 1000 },
};
const control = (name, left, top, w = 50, h = 40) => ({
  name,
  role: "button",
  left,
  top,
  w,
  h,
  target: { name },
});
// A desktop with a window at 100,100 (800x600). The page answers each draw
// with the box it was given.
function desktop(options = {}) {
  const sent = [];
  let texts = ["note"];
  const windows = new Map([
    [7, { x: 100, y: 100, width: 800, height: 600 }],
    [8, { x: 0, y: 0, width: 1, height: 1 }],
  ]);
  const d = {
    sent,
    windows,
    front: 7,
    drawing: null,
    reads: [],
    shared: () => main,
    displays: () => [main, second],
    displayFor: (r) => (r.x >= 2000 ? second : main),
    layer: async (display) => ({
      send(channel, message) {
        sent.push({ display: display.id, ...message });
        if (message.op === "draw")
          setImmediate(() =>
            d.drawing.placed(
              message.seq,
              message.marks.map((m) => ({ id: m.id, box: m.box, area: m.box })),
            ),
          );
      },
    }),
    broadcast: (message) => sent.push(message),
    changed() {},
    zone: () => null,
    grid: () => null,
    element: (token) =>
      token === "far" ? { x: 2100, y: 0, width: 60, height: 20 } : null,
    controls: () => [],
    still: async () => true,
    words: async (region) => (d.reads.push(region), null),
    windowAt: () => d.front,
    windowRect: (id) => windows.get(id) ?? null,
    removeText(ids) {
      const gone = texts.filter((t) => !ids || ids.includes(t));
      texts = texts.filter((t) => !gone.includes(t));
      return gone;
    },
    ...options,
  };
  d.drawing = new Drawing(d);
  d.run = (...marks) => d.drawing.apply({ action: "annotate", marks });
  d.drawn = () => sent.filter((m) => m.op === "draw").map((m) => m.marks[0]);
  return d;
}
const circle = (target, more) => ({ kind: "circle", id: "a", target, ...more });
const word = (text, left, top, last = true) => ({
  text,
  confidence: 0.95,
  rect: { left, top, right: left + 60, bottom: top + 20 },
  flags: last ? 2 : 0,
});

test("a mark lands on the control with that name, in window pixels", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 200)] });
  const said = await d.run(circle("the Save button"));
  assert.deepEqual(d.drawn()[0].box, {
    x: 200,
    y: 200,
    width: 100,
    height: 40,
  });
  assert.match(said, /circle "a" is drawn at 100,200,50,40\./);
  assert.equal(d.reads.length, 0);
});

test("words are read from the screen when no control has them", async () => {
  const d = desktop({
    words: async (region) => {
      d.reads.push(region);
      return region.w < 1000
        ? null
        : { words: [word("Invoices", 300, 500)], width: 1000, height: 1000 };
    },
  });
  await d.run(circle({ text: "Invoices", x: 320, y: 510 }));
  assert.equal(d.reads.length, 2, "near the point first, then all of it");
  assert.deepEqual(d.drawn()[0].box, {
    x: 600,
    y: 500,
    width: 120,
    height: 20,
  });
});

test("a control that moved since the screen was read is not trusted", async () => {
  const d = desktop({
    controls: () => [control("Save", 100, 200)],
    still: async () => false,
  });
  await assert.rejects(d.run(circle("Save")), /Could not find "Save"/);
  assert.equal(d.drawn().length, 0);
});

test("two places with the same words need a point to choose", async () => {
  const d = desktop({
    controls: () => [control("Edit", 100, 200), control("Edit", 100, 600)],
  });
  await assert.rejects(
    d.run(circle("Edit")),
    /"Edit" is on the screen 2 times, at 125,220; 125,620\. Add x and y/,
  );
  await d.run(circle({ text: "Edit", x: 130, y: 610 }));
  assert.equal(d.drawn()[0].box.y, 600);
});

test("words far from the model's own point don't win over it", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 100)] });
  const said = await d.run(circle({ text: "Save", x: 800, y: 800 }));
  assert.match(said, /was not readable there, so your x and y were used/);
  assert.equal(d.drawn()[0].box.x, 1564);
});

test("a bare point snaps to the control under it", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 200)] });
  await d.run({ kind: "arrow", target: { x: 110, y: 210 } });
  assert.equal(d.drawn()[0].exact, false);
  assert.equal(d.drawn()[0].box.width, 100);
  await d.run({ kind: "arrow", target: { x: 700, y: 700 } });
  assert.equal(d.drawn()[1].exact, true);
});

test("an element on another display is drawn on that display", async () => {
  const d = desktop();
  const said = await d.run(circle({ element: "far" }));
  const draw = d.sent.find((m) => m.op === "draw");
  assert.equal(draw.display, 2);
  assert.deepEqual(draw.marks[0].box, {
    x: 100,
    y: 200,
    width: 60,
    height: 20,
  });
  assert.match(said, /on another display/);
});

test("one mark that can't be drawn doesn't stop the others", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 200)] });
  const said = await d.run(circle("Save"), circle("Nowhere", { id: "b" }));
  assert.match(said, /"a" is drawn .* "b" was not drawn: Could not find/);
  assert.equal(d.drawing.size, 1);
});

test("marks follow their window and go when it closes or resizes", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 200)] });
  await d.run(circle("Save"));
  d.windows.set(7, { x: 130, y: 90, width: 800, height: 600 });
  d.drawing.look();
  assert.deepEqual(d.sent.at(-1), { op: "shift", dx: 30, dy: -10, ids: ["a"] });
  d.drawing.look();
  assert.equal(d.sent.filter((m) => m.op === "shift").length, 1);
  d.windows.set(7, { x: 130, y: 90, width: 900, height: 600 });
  d.drawing.look();
  assert.deepEqual(d.sent.at(-1), { op: "remove", ids: ["a"] });
  assert.equal(d.drawing.size, 0);
});

test("a mark goes once another window has covered it for a while", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 200)] });
  await d.run(circle("Save"));
  d.front = 8;
  d.drawing.look();
  d.front = 7;
  d.drawing.look();
  assert.equal(d.drawing.size, 1, "a tooltip that passes is fine");
  d.front = 8;
  for (let i = 0; i < 4; i++) d.drawing.look();
  assert.equal(d.drawing.size, 0);
});

test("a bare pointer goes when Scend acts, a sketch stays until it is closed", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 200)] });
  await d.run(circle("Save"), {
    kind: "sketch",
    id: "sun",
    target: { x: 400, y: 400, w: 200, h: 200 },
    strokes: [{ shape: "circle", x: 50, y: 50, r: 30, fill: "yellow" }],
  });
  d.drawing.acting();
  assert.deepEqual([...d.drawing.marks.marks.keys()], ["sun"]);
  d.drawing.begin();
  d.drawing.begin();
  d.drawing.cancel();
  assert.equal(d.drawing.size, 1);
  assert.equal(d.drawing.close("sun"), true);
  assert.equal(d.drawing.size, 0);
  assert.equal(d.drawing.close("sun"), false);
});

const rocket = (more) => ({
  kind: "sketch",
  id: "rocket",
  target: { x: 400, y: 200, w: 200, h: 400 },
  strokes: [{ shape: "circle", x: 50, y: 50, r: 30, fill: "red" }],
  ...more,
});
const names = (d) => [...d.drawing.marks.marks.keys()];

test("a rocket, its title and seven labels fit in one call and all stay", async () => {
  // A control lies under the picture, in the app below it.
  const d = desktop({ controls: () => [control("Reload", 440, 300)] });
  const step = {
    action: "annotate",
    marks: [
      rocket(),
      { kind: "text", text: "Rocket", target: { x: 500, y: 150 } },
      ...Array.from({ length: 7 }, (_, i) => ({
        kind: "arrow",
        label: "Part " + i,
        target: { x: 450, y: 250 + i * 40 },
      })),
    ],
  };
  await d.drawing.apply(step);
  assert.equal(step.drawn, true);
  assert.equal(d.drawing.size, 9);
  const arrow = d.drawn().find((m) => m.kind === "arrow");
  assert.equal(arrow.part, "rocket");
  assert.equal(arrow.exact, true, "it points at the part, not at the control");
  assert.deepEqual([arrow.box.x, arrow.box.y], [900, 250]);
  // Labels on the picture have nothing to do with the window under it.
  d.windows.delete(7);
  d.drawing.look();
  d.drawing.acting();
  assert.equal(d.drawing.size, 9);
  d.drawing.close("arrow-4");
  assert.equal(d.drawing.size, 8, "the X of a label takes only the label");
  d.drawing.close("rocket");
  assert.equal(d.drawing.size, 0, "the X of the picture takes its labels too");
});

test("closing one of two pictures leaves the other and its label", async () => {
  const d = desktop();
  await d.run(
    rocket(),
    rocket({ id: "moon", target: { x: 700, y: 200, w: 100, h: 200 } }),
    { kind: "arrow", id: "crater", label: "Crater", target: [750, 300] },
    { kind: "text", id: "title", text: "Space", target: { x: 500, y: 50 } },
  );
  d.drawing.close("rocket");
  assert.deepEqual(names(d), ["moon", "crater", "title"]);
});

test("the model can't clear a drawing nobody asked to remove", async () => {
  let said = "label it with some fun facts";
  const d = desktop({ request: () => said });
  await d.run(rocket());
  const clear = { kind: "clear", ids: ["rocket"] };
  await assert.rejects(d.run(clear), /Nothing was cleared/);
  assert.equal(d.drawing.size, 1);
  assert.equal(
    await d.run(clear),
    "Cleared rocket.",
    "said twice, it is meant",
  );
  await d.run(rocket());
  d.drawing.begin();
  await assert.rejects(d.run({ kind: "clear" }), /Nothing was cleared/);
  d.drawing.begin();
  said = "take the rocket off my screen";
  assert.equal(await d.run(clear), "Cleared rocket.");
});

test("move takes a drawing and its labels along, without drawing it again", async () => {
  const d = desktop();
  await d.run(rocket(), {
    kind: "arrow",
    id: "fin",
    label: "Fin",
    target: { in: "rocket", x: 25, y: 75 },
  });
  assert.deepEqual([d.drawn()[1].box.x, d.drawn()[1].box.y], [900, 500]);
  d.drawing.begin();
  await d.run({
    kind: "move",
    id: "rocket",
    target: { x: 0, y: 100, w: 100, h: 200 },
  });
  const [, , moved, fin] = d.drawn();
  assert.deepEqual(moved.box, { x: 0, y: 100, width: 200, height: 200 });
  assert.equal(moved.still, true);
  assert.deepEqual([fin.box.x, fin.box.y], [50, 250]);
  assert.deepEqual(names(d), ["rocket", "fin"]);
  await assert.rejects(
    d.run({ kind: "move", id: "sun", target: { x: 1, y: 1 } }),
    /no drawing called "sun"/,
  );
});

test("a label on a window hides while the window is covered or minimized", async () => {
  let gone = false;
  const d = desktop({
    controls: () => [control("Save", 100, 200)],
    windowGone: () => gone,
  });
  await d.run({ kind: "arrow", id: "a", label: "Here", target: "Save" });
  d.front = 8;
  for (let i = 0; i < 4; i++) d.drawing.look();
  assert.deepEqual(d.sent.at(-1), { op: "hide", ids: ["a"] });
  d.front = 7;
  d.drawing.look();
  assert.deepEqual(d.sent.at(-1), { op: "show", ids: ["a"] });
  d.windows.delete(7);
  d.drawing.look();
  assert.deepEqual(d.sent.at(-1), { op: "hide", ids: ["a"] });
  assert.equal(d.drawing.size, 1);
  gone = true;
  d.drawing.look();
  assert.equal(d.drawing.size, 0);
});

test("a mark that could not be drawn is known to be missing", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 200)] });
  const step = {
    action: "annotate",
    marks: [circle("Save"), circle("Nowhere", { id: "b" })],
  };
  await d.drawing.apply(step);
  assert.equal(step.drawn, false);
});

test("clear takes named marks and text, or everything", async () => {
  const d = desktop({ controls: () => [control("Save", 100, 200)] });
  await d.run(circle("Save"));
  assert.equal(
    await d.run({ kind: "clear", ids: ["a", "note"] }),
    "Cleared a, note.",
  );
  assert.match(
    await d.run({ kind: "clear", ids: ["a"] }),
    /Nothing with that id/,
  );
  await d.run(circle("Save"));
  await d.run({ kind: "clear" });
  assert.equal(d.drawing.size, 0);
});

test("a new request while the screen is being read cancels the drawing", async () => {
  let release;
  const d = desktop({
    controls: () => new Promise((resolve) => (release = resolve)),
  });
  const running = d.run(circle("Save"));
  await new Promise(setImmediate);
  d.drawing.begin();
  release([control("Save", 100, 200)]);
  await assert.rejects(running, /^Error: Cancelled$/);
  assert.equal(d.drawn().length, 0);
});

test("without a window to draw in, the model is told and nothing is kept", async () => {
  const d = desktop({ layer: async () => null });
  await assert.rejects(
    d.run(circle({ x: 1, y: 1, w: 50, h: 50 })),
    /drawing is not available/,
  );
  assert.equal(d.drawing.size, 0);
});

test("older label, box and line steps become marks", () => {
  for (const step of [
    { action: "label", x: 10, y: 20, text: "Here" },
    { action: "box", x: 10, y: 20, w: 100, h: 50, text: "This" },
    { action: "line", x: 900, y: 900, w: 100, h: 100 },
  ])
    assert.doesNotThrow(() => validate([legacy(step)]));
});

// A page that moves a picture 400 to the right when `crowded` names it.
function crowded(...ids) {
  const d = desktop({
    layer: async () => ({
      send(channel, message) {
        d.sent.push(message);
        if (message.op !== "draw") return;
        const list = message.marks.map((m) => {
          const moves = ids.includes(m.id) && !m.over;
          const area = moves ? { ...m.box, x: m.box.x + 400 } : m.box;
          return {
            id: m.id,
            box: area,
            area,
            asked: m.box,
            avoided: moves ? ["old", null] : [],
            covers: [],
          };
        });
        setImmediate(() => d.drawing.placed(message.seq, list));
      },
    }),
  });
  return d;
}
const sketch = (id, target, more) => ({
  kind: "sketch",
  id,
  target,
  strokes: [{ shape: "rect", x: 0, y: 0, w: 100, h: 100 }],
  ...more,
});

test("a picture that had to move takes its title and parts along", async () => {
  const d = crowded("house");
  const said = await d.run(
    sketch("house", { x: 100, y: 300, w: 200, h: 400 }),
    sketch("door", { x: 150, y: 500, w: 50, h: 100 }),
    { kind: "text", text: "Home", target: { x: 200, y: 250 } },
    { kind: "text", text: "Far", target: { x: 900, y: 50 } },
  );
  const [house, door, title, far] = d.drawn();
  assert.equal(house.over, undefined);
  assert.equal(door.box.x, 300 + 400);
  assert.deepEqual(door.over, ["house"]);
  assert.equal(title.box.x, 400 + 400);
  assert.equal(far.box.x, 1800);
  assert.match(
    said,
    /"house" .*moved from where you asked, to keep clear of "old", Scend's text or bar/,
  );
});

test("a sketch put on a picture stays there and goes with it", async () => {
  const d = crowded("hat");
  await d.run(sketch("man", { x: 100, y: 300, w: 200, h: 400 }));
  await d.run(sketch("hat", { x: 150, y: 250, w: 100, h: 100 }, { on: "man" }));
  assert.equal(d.drawn()[1].box.x, 300);
  assert.deepEqual(d.drawing.marks.family("man"), ["man", "hat"]);
  await d.run({ kind: "move", id: "man", target: { x: 600, y: 500 } });
  assert.equal(d.drawn().at(-1).box.x, 1100);
  await assert.rejects(
    d.run(sketch("tie", { x: 1, y: 1, w: 9, h: 9 }, { on: "nobody" })),
    /no picture called "nobody"/,
  );
});

test("what Scend pointed at by itself goes with the next request", async () => {
  let request = "what do i write in this box?";
  const d = desktop({ request: () => request });
  const arrow = { kind: "arrow", label: "Here", target: { x: 300, y: 300 } };
  const ids = () => [...d.drawing.marks.marks.keys()];
  await d.run({ ...arrow, id: "mine" });
  d.drawing.begin();
  assert.deepEqual(ids(), []);
  request = "point at the save button";
  await d.run({ ...arrow, id: "asked" });
  d.drawing.begin();
  // Changing it doesn't make it Scend's own.
  request = "a bit lower";
  await d.run({ ...arrow, id: "asked", color: "red" });
  await d.run({ ...arrow, id: "mine" });
  // Also when Scend starts to click or type.
  d.drawing.acting();
  assert.deepEqual(ids(), ["asked"]);
  // The next thing Scend points at by itself takes the place of old labels.
  request = "what is this?";
  d.drawing.begin();
  assert.deepEqual(ids(), ["asked"]);
  await d.run({ ...arrow, id: "new" });
  assert.deepEqual(ids(), ["new"]);
  // So does a note Scend wrote on a window by itself.
  const save = desktop({
    request: () => request,
    controls: () => [control("Save", 100, 200)],
  });
  await save.run({ kind: "text", id: "n", text: "Here", target: "Save" });
  save.drawing.begin();
  assert.equal(save.drawing.size, 0);
});

test("pixels given for an empty field are put right by its frame", async () => {
  // A 312 by 38 field at 94,252, only its outline drawn.
  const d = desktop({
    shotSize: () => ({ width: 1440, height: 810 }),
    pixels: async (r) => {
      const width = Math.round(r.w * 2),
        height = Math.round(r.h);
      const data = Buffer.alloc(width * height * 4, 250);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const px = x + Math.round(r.x * 2) - 94,
            py = y + Math.round(r.y) - 252;
          const inside = px >= 0 && py >= 0 && px < 312 && py < 38;
          if (inside && (!px || !py || px === 311 || py === 37))
            data.fill(170, (y * width + x) * 4, (y * width + x) * 4 + 4);
        }
      return { width, height, data };
    },
  });
  const pixels = { box: [68, 204, 292, 235] };
  await d.run({ kind: "highlight", label: "Flat here", target: pixels });
  const { x, y } = d.drawn()[0].box;
  assert.ok(Math.abs(x - 94) < 3 && Math.abs(y - 252) < 3, x + "," + y);
  const right = { box: [47, 252, 203, 290] };
  await d.run({ kind: "highlight", label: "Flat here", target: right });
  assert.equal(d.drawn()[1].box.x, 94);
});

test("a correct box on an empty field is not moved to words elsewhere", async () => {
  // Read as pixels, the box would lie on the heading at 40,320.
  const heading = Array.from({ length: 6 }, (_, i) => [80 + i * 20, 320]);
  const d = desktop({
    ...icons(...heading),
    shotSize: () => ({ width: 1440, height: 810 }),
  });
  const born = { box: [47, 252, 203, 290] };
  await d.run({ kind: "highlight", label: "Missing", target: born });
  assert.deepEqual(d.drawn()[0].box, { x: 94, y: 252, width: 312, height: 38 });
});

// A picture with one 16 by 16 icon at `box`, white on grey.
const icons = (...boxes) => ({
  pixels: async (r) => {
    const width = Math.round(r.w * 2),
      height = Math.round(r.h);
    const data = Buffer.alloc(width * height * 4, 40);
    for (const [x, y] of boxes)
      for (let j = 0; j < 16; j++)
        for (let i = 0; i < 16; i++) {
          const px = x + i - Math.round(r.x * 2),
            py = y + j - Math.round(r.y);
          if (px >= 0 && py >= 0 && px < width && py < height)
            data.fill(230, (py * width + px) * 4, (py * width + px) * 4 + 4);
        }
    return { width, height, data };
  },
});

test("a bare point on an icon becomes the icon's own box", async () => {
  const d = desktop(icons([600, 300]));
  await d.run({ kind: "arrow", label: "Undo", target: { x: 303, y: 306 } });
  const [m] = d.drawn();
  assert.equal(m.exact, false, "so the arrow stops at its edge");
  assert.deepEqual(m.box, { x: 600, y: 300, width: 16, height: 16 });
  // Nothing there: the point stays as it is.
  await d.run({ kind: "arrow", label: "Here", target: { x: 700, y: 700 } });
  assert.equal(d.drawn()[1].exact, true);
});

test("pixels given for thousandths are put right when only they fit", async () => {
  const shotSize = () => ({ width: 1440, height: 720 });
  // The icon at 600,300 of 2000 x 1000 is at 432,216 of the screenshot.
  const undo = { box: [428, 212, 448, 232] };
  const d = desktop({ ...icons([600, 300]), shotSize });
  await d.run({ kind: "arrow", label: "Undo", target: undo });
  const [m] = d.drawn();
  assert.ok(Math.abs(m.box.x - 594) < 2 && Math.abs(m.box.y - 294) < 2);
  // Something at the place as given: that is the one.
  const both = desktop({ ...icons([600, 300], [868, 214]), shotSize });
  await both.run({ kind: "arrow", label: "Undo", target: undo });
  assert.equal(both.drawn()[0].box.x, 856);
  // Its name at the place as given.
  const named = desktop({
    ...icons([600, 300]),
    shotSize,
    controls: () => [control("Undo", 428, 212, 20, 20)],
  });
  await named.run({ kind: "arrow", label: "Undo", target: undo });
  assert.equal(named.drawn()[0].box.x, 856);
});

test("words at the end of a wide row keep it where it was given", async () => {
  // 1440 x 1000 pixels: read as pixels, the row would also be on the words.
  const d = desktop({
    shotSize: () => ({ width: 1440, height: 1000 }),
    words: async (r) => ({
      // The words are at 340,500, seen only when that place is read.
      words:
        r.x <= 340 && r.x + r.w >= 420
          ? [
              word(
                "Lamp",
                ((340 - r.x) * 1000) / r.w,
                ((500 - r.y) * 1000) / r.h,
              ),
            ]
          : [],
      width: 1000,
      height: 1000,
    }),
  });
  const row = { text: "Lamp", box: [330, 490, 990, 550] };
  await d.run({ kind: "highlight", target: row });
  assert.equal(d.drawn()[0].box.x, 660);
  assert.equal(d.drawn()[0].box.width, 1320);
});

test("the name above a field does not take the frame from the field", async () => {
  const d = desktop({
    words: async () => ({
      words: [word("Surname", 300, 480)],
      width: 1000,
      height: 1000,
    }),
  });
  const field = { text: "Surname", box: [300, 510, 500, 550] };
  await d.run({ kind: "highlight", target: field });
  assert.deepEqual(d.drawn()[0].box, {
    x: 600,
    y: 510,
    width: 400,
    height: 40,
  });
  await assert.rejects(
    d.run({ kind: "highlight", target: { box: [500, 1, 300, 9] } }),
    /left, top, right, bottom/,
  );
});

// Words at places in thousandths of the screen, read in any part of it.
const page = (list, more) => ({
  words: async (r) => ({
    words: list
      .filter(
        ([, x, y]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h,
      )
      .map(([text, x, y]) => ({
        text,
        confidence: 0.95,
        rect: {
          left: x - r.x,
          top: y - r.y,
          right: x - r.x + 30,
          bottom: y - r.y + 16,
        },
        flags: 2,
      })),
    width: r.w,
    height: r.h,
  }),
  ...more,
});
const blank = icons([5000, 5000]);

test("a box that is a line or some words off moves to the words", async () => {
  const d = desktop(page([["Episodes", 300, 500]], blank));
  for (const [dx, dy] of [
    [30, 8],
    [0, -26],
    [-30, 24],
  ]) {
    const box = [297 + dx, 497 + dy, 333 + dx, 519 + dy];
    await d.run({ kind: "highlight", target: { text: "Episodes", box } });
    assert.deepEqual(d.drawn().at(-1).box, {
      x: 600,
      y: 500,
      width: 60,
      height: 16,
    });
  }
  // A row that missed its words by a little moves until it has them.
  const row = { text: "Episodes", box: [310, 505, 800, 535] };
  await d.run({ kind: "highlight", target: row });
  assert.deepEqual(d.drawn().at(-1).box, {
    x: 600,
    y: 500,
    width: 980,
    height: 30,
  });
});

test("several words that are on the screen once win over a far place", async () => {
  const d = desktop({
    ...blank,
    words: async (r) => ({
      words:
        r.w < 1000
          ? []
          : [
              { ...word("Danny", 700, 200, false), confidence: 0.3 },
              word("Elfman", 765, 200),
            ],
      width: 1000,
      height: 1000,
    }),
  });
  await d.run({
    kind: "arrow",
    target: { text: "Danny Elfman", x: 200, y: 800 },
  });
  assert.equal(d.drawn()[0].box.x, 1400);
});

test("a place on words without saying which is sent back once", async () => {
  const d = desktop(page([["Awards", 300, 500]], blank));
  const mark = (id, more) => ({
    kind: "highlight",
    id,
    label: "Look",
    target: { box: [295, 495, 335, 520], ...more },
  });
  const step = {
    action: "annotate",
    marks: [
      mark("a"),
      mark("b", { text: "Episodes" }),
      mark("c", { text: "Awards" }),
    ],
  };
  const said = await d.drawing.apply(step);
  assert.match(said, /"a" was not drawn: there are words at that place/);
  assert.match(said, /"b" was not drawn: "Episodes" is not at that place/);
  assert.deepEqual(names(d), ["c"]);
  assert.equal(step.drawn, false, "so the model goes on");
  await d.run(mark("a"));
  assert.equal(d.drawing.size, 2, "the second time it is taken as it is");
  d.drawing.begin();
  await assert.rejects(d.run(mark("a")), /not drawn/);
});

test("a mark goes when its window shows another page or tab", async () => {
  let title = "Futurama - Chrome";
  const d = desktop({
    controls: () => [control("Save", 100, 200)],
    windowTitle: () => title,
  });
  await d.run({ kind: "arrow", id: "a", label: "Here", target: "Save" });
  title = "(2) Futurama - Chrome";
  d.drawing.look();
  assert.equal(d.drawing.size, 1, "only a count of new messages");
  title = "Words - Chrome";
  d.drawing.look();
  assert.equal(d.drawing.size, 0);
});
