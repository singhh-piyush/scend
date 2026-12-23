const test = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const {
  Visibility,
  Shield,
  watchActiveWindow,
  keepAboveApps,
} = require("../app/visibility");

test("only Windows uses a level above the taskbar for Scend windows", () => {
  const calls = [];
  const win = {
    setAlwaysOnTop: (...args) => calls.push(args),
    setVisibleOnAllWorkspaces() {},
  };
  keepAboveApps(win, "win32");
  keepAboveApps(win, "linux");
  assert.deepEqual(calls, [
    [true, "pop-up-menu"],
    [true, "floating"],
  ]);
});

function fakeWindow() {
  let destroyed = false;
  let visible = true;
  let focused = false;
  const assertAlive = () => {
    if (destroyed) throw new TypeError("Object has been destroyed");
  };
  return {
    isDestroyed: () => destroyed,
    isVisible: () => {
      assertAlive();
      return visible;
    },
    isFocused: () => {
      assertAlive();
      return focused;
    },
    getBounds: () => {
      assertAlive();
      return { x: 0, y: 0, width: 480, height: 94 };
    },
    hide: () => {
      assertAlive();
      visible = false;
    },
    showInactive: () => {
      assertAlive();
      visible = true;
    },
    setFocused: (value) => {
      focused = value;
    },
    destroy: () => {
      destroyed = true;
    },
  };
}

test("Windows first paint after voice startup keeps the target focused", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  win.hide();
  visibility.showOnReady(assert.fail, true, "win32");
  assert.ok(win.isVisible());
  assert.ok(!win.isFocused());
  assert.ok(visibility.park());
  visibility.restore();
  win.setFocused(true);
  assert.equal(visibility.park(), false);
});

test("first paint never reveals a Windows bar already parked for capture", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  assert.ok(visibility.park());
  visibility.showOnReady(assert.fail, true, "win32");
  assert.ok(!win.isVisible());
  visibility.restore();
  assert.ok(win.isVisible());
});

test("ordinary launches activate the bar but automatic listening preserves focus", () => {
  for (const listening of [false, true]) {
    const win = fakeWindow();
    win.hide();
    const visibility = new Visibility(win);
    visibility.showOnReady(() => win.setFocused(true), listening);
    assert.equal(win.isFocused(), !listening);
    if (listening) assert.ok(win.isVisible());
  }
});

test("review reveals only a parked bar and preserves focus takeover", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  win.hide();
  visibility.review(true);
  assert.equal(win.isVisible(), false);
  win.showInactive();
  visibility.review(false);
  assert.equal(win.isVisible(), true);
  assert(visibility.park());
  visibility.review(true);
  assert(win.isVisible());
  assert(!win.isFocused());
  visibility.review(false);
  assert(!win.isVisible());
  visibility.review(true);
  win.setFocused(true);
  visibility.review(false);
  assert(win.isVisible());
  assert(win.isFocused());
  win.destroy();
  assert.doesNotThrow(() => visibility.review(false));
});

test("Visibility.park ignores a destroyed window instead of throwing", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  assert.equal(visibility.park(), true);
  visibility.restore();
  win.destroy();
  assert.equal(visibility.park(), false);
  assert.doesNotThrow(() => visibility.restore());
});

test("watchActiveWindow polls unfocused live windows and stops safely on destroy or stop()", async () => {
  const win = fakeWindow();
  let reads = 0;
  const stop = watchActiveWindow(
    win,
    () => {
      reads++;
    },
    10,
  );
  await delay(35);
  assert.ok(reads >= 1);

  win.setFocused(true);
  const whileFocused = reads;
  await delay(30);
  assert.equal(reads, whileFocused);

  win.setFocused(false);
  win.destroy();
  await delay(30);
  assert.equal(reads, whileFocused);
  stop();
});

test("watchActiveWindow cleanup stops polling immediately", async () => {
  const win = fakeWindow();
  let reads = 0;
  const stop = watchActiveWindow(
    win,
    () => {
      reads++;
    },
    10,
  );
  stop();
  await delay(30);
  assert.equal(reads, 0);
});

test("Windows keeps the bar visible across frames and restores external capture", () => {
  const win = fakeWindow();
  const changes = [];
  win.setContentProtection = (value) => changes.push(value);
  win.isContentProtected = () => changes.at(-1);
  const visibility = new Visibility(win, false, undefined, (bar) => {
    bar.setContentProtection(true);
    return bar.isContentProtected();
  });
  for (let i = 0; i < 2; i++) {
    visibility.beginCapture();
    assert.equal(visibility.park(), false);
    assert.ok(win.isVisible());
    assert.ok(win.isContentProtected());
  }
  visibility.endCapture(true);
  assert.deepEqual(changes, [true, false]);
  assert.equal(visibility.excluded, false);
  visibility.beginCapture();
  visibility.endCapture(false);
  assert.deepEqual(changes, [true, false, true]);
  assert.ok(visibility.excluded);
});

test("permanent capture protection stays on after a task", () => {
  const win = fakeWindow();
  win.setContentProtection = assert.fail;
  const visibility = new Visibility(win, true, undefined, assert.fail);
  visibility.beginCapture();
  visibility.endCapture(false);
  assert.ok(visibility.excluded);
  assert.ok(win.isVisible());
});

test("failed capture exclusion still parks the bar for a screenshot", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win, false, undefined, () => false);
  visibility.beginCapture();
  assert.ok(visibility.park());
  assert.ok(!win.isVisible());
  visibility.restore();
  visibility.endCapture(true);
  assert.ok(win.isVisible());
});

test("excluded bar remains visible for grabs but yields a covered pointer target", () => {
  const win = {
    isVisible: () => true,
    isDestroyed: () => false,
    isFocused: () => false,
    getBounds: () => ({ x: 1, y: 1, width: 400, height: 100 }),
    hide() {
      this.hidden = true;
    },
  };
  const v = new Visibility(win, true);
  assert.equal(v.park(), false);
  assert.equal(v.park({ x: 0, y: 0 }), false);
  assert.equal(win.hidden, undefined);
  assert.equal(v.park({ x: 10, y: 15 }), true);
  assert.ok(win.hidden);
});

function shielded() {
  const make = () => {
    const win = fakeWindow();
    win.hidden = false;
    win.setContentProtection = (on) => (win.hidden = on);
    win.isContentProtected = () => win.hidden;
    return win;
  };
  const bar = make();
  const layers = [make(), make()];
  const visibility = new Visibility(bar, false, undefined, (win) => {
    win.setContentProtection(true);
    return true;
  });
  const state = { recordable: true, streaming: false };
  const shield = new Shield({
    recordable: () => state.recordable,
    streaming: () => state.streaming,
    windows: () => [...layers, null],
    bar: () => visibility,
  });
  const hidden = () => [bar, ...layers].map((win) => win.hidden);
  return { shield, state, hidden, layers, make };
}

test("Scend is out of recordings only while it takes a picture", () => {
  const { shield, hidden } = shielded();
  assert(shield.on());
  assert(shield.on());
  assert.deepEqual(hidden(), [true, true, true]);
  shield.off();
  assert.deepEqual(hidden(), [true, true, true]);
  shield.off();
  assert.deepEqual(hidden(), [false, false, false]);
});

test("Scend is back in recordings when a live voice session ends", () => {
  const { shield, state, hidden, layers, make } = shielded();
  state.streaming = true;
  shield.on();
  shield.off();
  // An answer on another screen opens a window that is protected at first.
  const late = make();
  late.hidden = true;
  layers.push(late);
  shield.settle();
  assert(shield.held);
  assert.deepEqual(hidden(), [true, true, true, true]);
  state.streaming = false;
  shield.settle();
  assert.deepEqual(hidden(), [false, false, false, false]);
});

test("Scend stays out of recordings when the setting is off", () => {
  const { shield, state, hidden, layers } = shielded();
  state.recordable = false;
  layers.forEach((win) => win.setContentProtection(true));
  assert.equal(shield.on(), false);
  shield.settle();
  assert.deepEqual(hidden(), [false, true, true]);
});
