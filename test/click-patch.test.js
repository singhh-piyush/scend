const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ARROW,
  changedElsewhere,
  clickRect,
  differs,
  noise,
  samePatch,
  sameEnds,
  strokeRect,
  strokeShows,
} = require("../app/click-patch");
const { Guard } = require("../app/controls/guard");

// A small screen as raw pixels, so the check runs on real pictures.
const W = 480,
  H = 270;
function picture(...boxes) {
  const data = Buffer.alloc(W * H * 4, 255);
  for (const [x, y, w, h, tone] of boxes)
    for (let j = y; j < Math.min(H, y + h); j++)
      data.fill(tone, (j * W + x) * 4, (j * W + Math.min(W, x + w)) * 4);
  return { width: W, height: H, data };
}
const cut = (image, { x, y, width, height }) => ({
  width,
  height,
  data: Buffer.concat(
    Array.from({ length: height }, (_, j) =>
      image.data.subarray(((y + j) * W + x) * 4, ((y + j) * W + x + width) * 4),
    ),
  ),
});
const display = { x: 0, y: 0, width: W, height: H };
const step = { action: "click", x: 500, y: 500 };
const around = clickRect(step, display);
// The agent cursor beside the target, and where it was before.
const arrow = [246, 137, 24, 24, 0];
const away = [20, 20, 24, 24, 0];

async function click({ before, after, patches = true }) {
  let screen = before;
  let looks = 0;
  const without = (image) =>
    image.filter((box) => box !== arrow && box !== away);
  const guard = new Guard({
    access: { run: async () => null, close() {} },
    bounds: () => display,
    read: async () => picture(...screen),
    clickPatch: async () => {
      looks++;
      return patches ? cut(picture(...without(screen)), around) : null;
    },
    patchMatches: (a, b) => {
      const [first, second] = [a, b].map((image) => cut(image, around).data);
      return !differs(first, second, noise(first.length / 4));
    },
    screenChanged: (a, b) => changedElsewhere(a.data, b.data),
    approve: async () => true,
    delay: async () => {},
  });
  await guard.observe(picture(...screen));
  const { frame } = guard.observation;
  await guard.recheck({ frame }, step, { check: async () => {} });
  screen = after;
  await guard.after(step, false, true);
  return { unverified: guard.unverified, looks };
}

test("a click that did nothing isn't confirmed by the arrow arriving", async () => {
  const dead = { before: [away], after: [arrow] };
  assert.equal((await click(dead)).unverified, true);
  // Without the cursor-free look, the arrow passes for a change.
  assert.equal((await click({ ...dead, patches: false })).unverified, false);
});

test("a click that changed its target, or opened something, is confirmed", async () => {
  const button = [200, 120, 60, 30, 90];
  assert.equal(
    (await click({ before: [away], after: [button, arrow] })).unverified,
    false,
  );
  const menu = [0, 180, 150, 80, 90];
  assert.equal(
    (await click({ before: [away], after: [menu, arrow] })).unverified,
    false,
  );
});

test("a screen that didn't change at all needs no second look", async () => {
  const { unverified, looks } = await click({
    before: [arrow],
    after: [arrow],
  });
  assert.equal(unverified, true);
  assert.equal(looks, 1);
});

test("the area around a click stays on its display", () => {
  const big = { x: 1920, y: 0, width: 2560, height: 1440 };
  for (const [x, y] of [
    [0, 0],
    [1000, 1000],
    [500, 500],
  ]) {
    const r = clickRect({ x, y }, big);
    assert(r.x >= big.x && r.x + r.width <= big.x + big.width);
    assert(r.y >= big.y && r.y + r.height <= big.y + big.height);
    assert.deepEqual([r.width, r.height], [427, 192]);
    assert(Object.values(r).every(Number.isInteger));
  }
  assert.equal(samePatch(picture(), { ...picture(), width: W - 1 }), false);
  assert(ARROW > 2 * 45 * 45);
});

// A stroke on that screen, as [from, to] in pixels, and lines drawn on it.
const stroke = ([x, y], [toX, toY]) => ({
  action: "drag",
  x: (x * 1000) / W,
  y: (y * 1000) / H,
  toX: (toX * 1000) / W,
  toY: (toY * 1000) / H,
});
function line(image, [x, y], [toX, toY], share = 1) {
  const n = Math.ceil(Math.hypot(toX - x, toY - y));
  for (let i = 0; i <= n * share; i++) {
    const col = Math.round(x + ((toX - x) * i) / n),
      row = Math.round(y + ((toY - y) * i) / n);
    image.data.fill(0, (row * W + col) * 4, (row * W + col) * 4 + 3);
  }
  return image;
}
const strokes = [
  [
    [240, 100],
    [240, 165],
  ], // a fence post
  [
    [300, 90],
    [280, 90],
  ], // a ray of the sun
  [
    [200, 120],
    [222, 104],
  ],
  [
    [20, 250],
    [460, 20],
  ], // longer than the area that is compared
  [
    [2, 2],
    [30, 2],
  ], // in the corner
];
const shows = (step, before, after) => {
  const area = strokeRect(step, display);
  return strokeShows(cut(before, area), cut(after, area), step, display);
};

test("a thin line along the stroke counts as drawn", () => {
  for (const [from, to] of strokes) {
    const step = stroke(from, to);
    assert.equal(shows(step, picture(), line(picture(), from, to)), true);
    // Drawn a pixel beside the path.
    const beside = ([x, y]) => [x + 1, y + 1];
    assert.equal(
      shows(step, picture(), line(picture(), beside(from), beside(to))),
      true,
    );
  }
});

test("a stroke that drew nothing, or only a dot, isn't confirmed", () => {
  for (const [from, to] of strokes) {
    const step = stroke(from, to);
    assert.equal(shows(step, picture(), picture()), false);
    // A line that was already there.
    const drawn = () => line(picture(), from, to);
    assert.equal(shows(step, drawn(), drawn()), false);
    const dot = [Math.max(0, from[0] - 2), Math.max(0, from[1] - 2), 5, 5, 0];
    assert.equal(shows(step, picture(), picture(dot)), false);
    // The stroke stopped early.
    assert.equal(shows(step, picture(), line(picture(), from, to, 0.4)), false);
  }
  // A line somewhere else in the same area.
  const [from, to] = strokes[0];
  const other = line(picture(), [260, 100], [260, 165]);
  assert.equal(shows(stroke(from, to), picture(), other), false);
  // Pictures of another size say nothing.
  assert.equal(
    strokeShows(picture(), picture(), stroke(from, to), display),
    false,
  );
});

test("after a stroke the guard looks along it without the arrow", async () => {
  const [from, to] = strokes[0];
  const step = stroke(from, to);
  const drag = async ({ after, patches = true, ends = true }) => {
    let clean = picture(),
      sent = false;
    const area = strokeRect(step, display);
    const looked = [];
    const guard = new Guard({
      access: { run: async () => null, close() {} },
      bounds: () => display,
      read: async () => "frame",
      clickPatch: async (at) => {
        looked.push(strokeRect(at, display));
        return patches ? cut(clean, area) : null;
      },
      // What the screenshot check says about the two ends.
      patchMatches: () => ends || !sent,
      screenChanged: () => false,
      approve: async () => true,
      delay: async () => {},
    });
    await guard.observe("frame");
    await guard.recheck({ frame: "frame" }, step, { check: async () => {} });
    clean = after;
    sent = true;
    const text = await guard.after(step, true, true);
    for (const rect of looked) assert.deepEqual(rect, area);
    return { unverified: guard.unverified, text };
  };
  const drew = await drag({ after: line(picture(), from, to) });
  assert.equal(drew.unverified, false);
  assert.doesNotMatch(drew.text, /skipped/);
  const lost = await drag({ after: picture() });
  assert.equal(lost.unverified, true);
  assert.match(lost.text, /No visible change/);
  // The arrow arrives at the end in the screenshots. That is no line.
  const arrived = await drag({ after: picture(), ends: false });
  assert.equal(arrived.unverified, true);
  // A shape changes its corners, not the path across it.
  const [[x, y]] = strokes[0];
  const box = await drag({ after: picture([x, y, 40, 3, 0]), ends: false });
  assert.equal(box.unverified, false);
  // Where the arrow can't be left out, the check stays as it was.
  const without = { after: line(picture(), from, to), patches: false };
  assert.equal((await drag(without)).unverified, true);
});

test("without a separate picture the screenshots decide, if they leave the arrow out", async () => {
  const step = stroke(...strokes[0]);
  const after = async (frame, strokeDrawn) => {
    let now = "before";
    const guard = new Guard({
      access: { run: async () => null, close() {} },
      bounds: () => display,
      read: async () => now,
      patchMatches: () => true,
      approve: async () => true,
      delay: async () => {},
      ...(strokeDrawn && { strokeDrawn }),
    });
    await guard.observe("before");
    await guard.recheck({ frame: "before" }, step, { check: async () => {} });
    now = frame;
    await guard.after(step, true, true);
    return guard.unverified;
  };
  const asked = [];
  const drawn = (...args) => asked.push(args) > 0;
  assert.equal(await after("after", drawn), false);
  assert.deepEqual(asked, [["before", "after", step]]);
  assert.equal(await after("after", () => false), true);
  assert.equal(await after("after"), true, "the arrow may be in them");
  // The same screenshot shows nothing new.
  assert.equal(await after("before", drawn), true);
  assert.equal(asked.length, 1);
});

test("strokes in one call wait for the cursor before the next baseline", async () => {
  const step = stroke(...strokes[0]);
  let clean = picture(),
    now = "before";
  const guard = new Guard({
    access: { run: async () => null, close() {} },
    bounds: () => display,
    read: async () => now,
    clickPatch: async () => cut(clean, strokeRect(step, display)),
    patchMatches: (a, b) => a === b,
    screenChanged: () => false,
    approve: async () => true,
    // The cursor arrives in the screenshots a moment after the line is drawn.
    delay: async () => {
      if (clean !== blank) now = "arrived";
    },
  });
  const blank = clean;
  await guard.observe("before");
  await guard.recheck({ frame: "before" }, step, { check: async () => {} });
  clean = line(picture(), ...strokes[0]);
  await guard.after(step, true, true);
  assert.equal(guard.unverified, false);
  assert.equal(guard.observation.frame, "arrived");
});

// Two strokes near each other with the agent cursor in the screenshots. The
// first screenshot is taken before the cursor arrives beside the next target.
async function second({ later = [], known = true, batch = true, reviewed }) {
  const first = stroke([200, 100], [200, 165]);
  const next = stroke([230, 100], [230, 165]);
  let clean = picture(),
    cursor = [];
  const boxes = [[200, 100, 1, 66, 0]];
  const seen = [];
  const guard = new Guard({
    access: { run: async () => null, close() {} },
    bounds: () => display,
    read: async () => ({ clean, cursor }),
    clickPatch: async (step) =>
      cut(
        clean,
        (step.action === "drag" ? strokeRect : clickRect)(step, display),
      ),
    cleanScreen: async () => (known ? clean : null),
    patchMatches: (a, b, step) =>
      a === b ||
      (a.clean === b.clean && a.cursor === b.cursor) ||
      step.action === "look",
    screenChanged: (a, b) => changedElsewhere(a.clean.data, b.clean.data),
    approve: async () => true,
    delay: async () => {},
    diagnostic: (name) => seen.push(name),
  });
  await guard.observe(await guard.read());
  const { frame: start } = guard.observation;
  await guard.recheck({ frame: start }, first, { check: async () => {} });
  clean = picture(...boxes);
  await guard.after(first, batch, true, undefined, batch ? next : undefined);
  assert.equal(guard.unverified, false);
  const { frame } = guard.observation;
  // The cursor arrives, and perhaps something else.
  cursor = [arrow];
  if (later.length) clean = picture(...boxes, ...later);
  await guard.recheck({ frame, reviewed }, next, { check: async () => {} });
  return seen;
}

test("the agent cursor arriving does not hold the next stroke", async () => {
  for (const batch of [true, false])
    assert.deepEqual(await second({ batch }), ["cursor-only"]);
});

test("anything else that changed still holds the next stroke", async () => {
  const held = { message: "Paused · The drag target changed." };
  for (const batch of [true, false]) {
    // Something opened on the target.
    await assert.rejects(
      second({ batch, later: [[210, 90, 60, 40, 90]] }),
      held,
    );
    // A window opened beside it: more than the cursor covers.
    await assert.rejects(
      second({ batch, later: [[380, 0, 100, 270, 90]] }),
      held,
    );
    // An approval is never carried over to a changed picture.
    await assert.rejects(second({ batch, reviewed: true }), held);
  }
  // Without a picture from before, the check stays as it was.
  await assert.rejects(second({ batch: false, known: false }), held);
});

test("a selected tool picked again keeps the stroke after it", async () => {
  const tool = { action: "click", x: 100, y: 100 };
  const drag = stroke(...strokes[0]);
  const pick = async (following, sameTool, more = true) => {
    const guard = new Guard({
      access: { run: async () => null, close() {} },
      bounds: () => display,
      read: async () => "frame",
      patchMatches: () => true,
      delay: async () => {},
      ...(sameTool && { sameTool }),
    });
    await guard.observe("frame");
    const text = await guard.after(tool, more, true, undefined, following);
    return [guard.unverified, /still sent/.test(text)];
  };
  const same = () => true;
  assert.deepEqual(await pick(drag, same), [false, true]);
  // Not in another app, before another click, or at the end of a call.
  assert.deepEqual(await pick(drag), [true, false]);
  assert.deepEqual(await pick(tool, same), [true, false]);
  assert.deepEqual(await pick(undefined, same, false), [true, false]);
});
