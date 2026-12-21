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
              message.marks.map((m) => ({ id: m.id, box: m.box })),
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

test("pointing marks go when Scend acts, a sketch stays until the next request", async () => {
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
  assert.equal(d.drawing.size, 0);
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
