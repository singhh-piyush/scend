const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ARROW,
  changedElsewhere,
  clickRect,
  differs,
  noise,
  samePatch,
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
