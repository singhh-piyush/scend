const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const {
  BarHit,
  hitMethod,
  runsOnX11,
  cleanRects,
  inside,
} = require("../app/bar-hit");

function fakeWindow(bounds = { x: 100, y: 50, width: 560, height: 720 }) {
  const win = new EventEmitter();
  win.calls = [];
  win.visible = true;
  win.destroyed = false;
  win.getBounds = () => bounds;
  win.isVisible = () => win.visible;
  win.isDestroyed = () => win.destroyed;
  win.getNativeWindowHandle = () => Buffer.from([7, 0, 0, 0]);
  win.setIgnoreMouseEvents = (...args) => win.calls.push(["ignore", ...args]);
  win.setShape = (rects) => win.calls.push(["shape", rects]);
  return win;
}

function fakeTimers() {
  const pending = [];
  return {
    pending,
    setTimeout: (fn, ms) => {
      const t = { fn, ms };
      pending.push(t);
      return t;
    },
    clearTimeout: (t) => {
      const i = pending.indexOf(t);
      if (i >= 0) pending.splice(i, 1);
    },
    run() {
      const t = pending.shift();
      t.fn();
      return t.ms;
    },
  };
}

test("the clipped corners and hidden surface pass through to Windows", () => {
  const hit = new BarHit(fakeWindow(), { method: "shape" });
  hit.update([{ x: 0, y: 0, width: 128, height: 34 }], 17);
  assert(!hit.contains({ x: 102, y: 52 }));
  assert(hit.contains({ x: 104, y: 67 }));
  hit.update([]);
  assert(!hit.contains({ x: 104, y: 67 }));
});
const pill = { x: 100, y: 12, width: 360, height: 56 };

test("Linux on X uses the input region, everything else its own method", () => {
  assert.equal(hitMethod("linux", true, {}), "region");
  assert.equal(hitMethod("linux", true, null), "shape");
  assert.equal(hitMethod("linux", false, {}), "shape");
  assert.equal(hitMethod("win32", false, null), "pointer");
});

test("the bar is on X11 only when Electron runs there", () => {
  const wayland = { WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" };
  assert.equal(runsOnX11(wayland, "x11"), true);
  assert.equal(runsOnX11(wayland, ""), false);
  assert.equal(runsOnX11(wayland, "wayland"), false);
  assert.equal(runsOnX11({ DISPLAY: ":0" }, ""), true);
  assert.equal(runsOnX11({ DISPLAY: ":0" }, "wayland"), false);
  assert.equal(runsOnX11({}, ""), false);
});

test("rects from the renderer are clipped to the window and rejected when malformed", () => {
  const size = { width: 560, height: 720 };
  assert.deepEqual(
    cleanRects([{ x: -4.5, y: 10.2, width: 600, height: 56.4 }], size),
    [{ x: 0, y: 10, width: 560, height: 57 }],
  );
  // Empty or fully outside: nothing takes the mouse.
  assert.deepEqual(
    cleanRects(
      [
        { x: 0, y: 0, width: 0, height: 10 },
        { x: 900, y: 0, width: 10, height: 10 },
      ],
      size,
    ),
    [],
  );
  for (const bad of [
    null,
    "rects",
    [{ x: 0, y: 0, width: 10 }],
    [{ x: Infinity, y: 0, width: 10, height: 10 }],
    Array(9).fill(pill),
  ])
    assert.equal(cleanRects(bad, size), null);
  assert.equal(inside({ x: 100, y: 12 }, [pill]), true);
  assert.equal(inside({ x: 460, y: 12 }, [pill]), false);
});

test("the X input region gets the rects at the display's scale", () => {
  const win = fakeWindow();
  const sets = [];
  const hit = new BarHit(win, {
    method: "region",
    region: { set: (...args) => sets.push(args) },
    screen: { getDisplayMatching: () => ({ scaleFactor: 1.5 }) },
  });
  assert.equal(hit.update([pill]), true);
  assert.deepEqual(sets, [[win.getNativeWindowHandle(), [pill], 1.5]]);
  assert.equal(hit.update([{ x: "1" }]), false);
  assert.equal(sets.length, 1);
  win.emit("show");
  assert.equal(sets.length, 2);
  assert.deepEqual(hit.screenRects(), [{ ...pill, x: 200, y: 62 }]);
  assert.deepEqual(win.calls, []);
});

test("native Wayland falls back to Electron's window shape", () => {
  const win = fakeWindow();
  const hit = new BarHit(win, { method: "shape", screen: {} });
  hit.update([pill]);
  assert.deepEqual(win.calls, [["shape", [pill]]]);
});

test("on Windows the window ignores the mouse except over the pill", () => {
  const win = fakeWindow();
  const timers = fakeTimers();
  let cursor = { x: 0, y: 0 };
  let left = 0;
  const hit = new BarHit(win, {
    method: "pointer",
    timers,
    left: () => left++,
    screen: { getCursorScreenPoint: () => cursor },
  });
  assert.deepEqual(win.calls, [["ignore", true, { forward: true }]]);
  hit.update([pill]);
  // Outside the window: check rarely.
  assert.equal(timers.pending.length, 1);
  assert.equal(timers.pending[0].ms, 100);
  // Over the transparent part of the window: still ignored, checked often.
  cursor = { x: 150, y: 400 };
  assert.equal(timers.run(), 100);
  assert.equal(timers.pending[0].ms, 16);
  assert.equal(win.calls.length, 1);
  // Over the pill: takes the mouse.
  cursor = { x: 250, y: 80 };
  timers.run();
  assert.deepEqual(win.calls.at(-1), ["ignore", false]);
  assert.equal(left, 0);
  // Leaving it lets clicks through again.
  cursor = { x: 250, y: 300 };
  timers.run();
  assert.deepEqual(win.calls.at(-1), ["ignore", true, { forward: true }]);
  assert.equal(win.calls.length, 3);
  // The bar hears it, to put its close button away.
  assert.equal(left, 1);
});

test("pointer checks stop while the bar is hidden and resume on show", () => {
  const win = fakeWindow();
  const timers = fakeTimers();
  const hit = new BarHit(win, {
    method: "pointer",
    timers,
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
  });
  hit.update([pill]);
  win.visible = false;
  timers.run();
  assert.equal(timers.pending.length, 0);
  win.visible = true;
  win.emit("show");
  assert.equal(timers.pending.length, 1);
  win.emit("closed");
  assert.equal(timers.pending.length, 0);
});
