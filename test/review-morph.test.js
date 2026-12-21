const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

// Drive the approval card's open sequence against a fake Electron. The card
// must cover the pill before the pill hides, and Allow must count only once
// the morph has finished.
const ipcMain = new EventEmitter();
const panels = [];
class BrowserWindow extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.sent = [];
    this.visible = false;
    this.destroyed = false;
    this.mainFrame = {};
    this.webContents = Object.assign(new EventEmitter(), {
      mainFrame: this.mainFrame,
      send: (channel, data) => this.sent.push([channel, data]),
      setWindowOpenHandler() {},
    });
    panels.push(this);
  }
  getBounds() {
    const { x, y, width, height } = this.options;
    return { x, y, width, height };
  }
  setBounds(b) {
    Object.assign(this.options, b);
  }
  setResizable() {}
  setIgnoreMouseEvents(value) {
    this.ignoring = value;
  }
  showInactive() {
    this.visible = true;
  }
  isVisible() {
    return this.visible;
  }
  isMinimized() {
    return false;
  }
  isDestroyed() {
    return this.destroyed;
  }
  isContentProtected() {
    return true;
  }
  destroy() {
    this.destroyed = true;
  }
  moveTop() {}
  setContentProtection() {}
  setAlwaysOnTop(enabled, level) {
    this.level = enabled && level;
  }
  setVisibleOnAllWorkspaces() {}
  getNativeWindowHandle() {
    return Buffer.alloc(8);
  }
  loadFile() {
    return Promise.resolve();
  }
}
const area = { x: 0, y: 0, width: 1920, height: 1040 };
const electron = require.resolve("electron");
require.cache[electron] = {
  id: electron,
  filename: electron,
  loaded: true,
  exports: {
    BrowserWindow,
    ipcMain,
    globalShortcut: { register: () => false, unregister() {} },
    screen: {
      getDisplayMatching: () => ({ workArea: area }),
      getPrimaryDisplay: () => ({ workArea: area }),
      getAllDisplays: () => [{ workArea: area }],
      on() {},
      off() {},
    },
    nativeImage: {},
    systemPreferences: {
      getAnimationSettings: () => ({ prefersReducedMotion: false }),
    },
  },
};
// The Windows path, with a native helper that reports the card in front.
Object.defineProperty(process, "platform", { value: "win32" });
const transitions = [];
let above = true;
const native = require.resolve("../app/native");
require.cache[native] = {
  id: native,
  filename: native,
  loaded: true,
  exports: {
    raiseReview: () => (above = true),
    aboveOverlays: () => above,
    reviewExposed: () => true,
    noTransitions: (h) => transitions.push(h),
  },
};
const { approve } = require("../app/controls/review");

test("the pill hides only once the card covers it, and Allow waits for the morph", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  // Small steps, so timers set inside a timer start from the right time.
  const advance = (ms) => {
    for (let i = 0; i < ms; i += 10) t.mock.timers.tick(10);
  };
  const pill = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isVisible: () => true,
    getBounds: () => ({ x: 780, y: 960, width: 360, height: 52 }),
    isUp: () => true,
    radius: () => 26,
  });
  const visible = [];
  let answered;
  const answer = approve(
    {
      step: { action: "type", text: "hello" },
      signal: new AbortController().signal,
      kind: "send",
    },
    (s) => s,
    { anchor: pill, globalKeys: false, onVisible: (v) => visible.push(v) },
  ).then((a) => (answered = a));
  const panel = panels.at(-1);
  assert.equal(panel.level, "pop-up-menu");
  const from = { sender: panel.webContents, senderFrame: panel.mainFrame };
  await Promise.resolve();
  // Board 3: the bar's row says Waiting for you; Allow is for this step.
  const proposal = panel.sent[0][1];
  assert.equal(proposal.state, "Waiting for you");
  assert.equal(proposal.title, "Scend wants to");
  assert.equal(proposal.allow, "Allow once");
  ipcMain.emit("opendive:painted", from, 220);
  advance(140);
  assert.equal(panel.sent.at(-1)[0], "open");
  ipcMain.emit("review:opened", from);
  assert.equal(panel.visible, true);
  above = false;
  advance(20);
  assert.equal(above, true, "approval returns above an overlay during opening");
  assert.equal(panel.ignoring, true, "clicks pass through while it morphs");
  // Shown in the pill's shape: the pill stays until the morph starts.
  advance(80);
  assert.deepEqual(visible, []);
  assert(!panel.sent.some(([c]) => c === "morph"));
  advance(200);
  assert.deepEqual(visible, [true]);
  assert(panel.sent.some(([c]) => c === "morph"));
  // Allow during the morph does nothing.
  ipcMain.emit("opendive:review", from, true);
  advance(500);
  ipcMain.emit("opendive:review", from, true);
  await Promise.resolve();
  assert.equal(answered, undefined);
  advance(100);
  assert(panel.sent.some(([c]) => c === "settled"));
  assert.equal(panel.ignoring, false);
  assert.equal(transitions.length, 1, "no system fade on the card");
  ipcMain.emit("opendive:review", from, true);
  assert.equal(await answer, true);
  advance(600);
  assert.ok(panel.destroyed);
});

test("a pause waits for a trusted Resume or Stop without timing out", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  for (const choice of [true, "stop", "abort"]) {
    const controller = new AbortController();
    let stopped = false;
    let answered;
    const result = approve(
      {
        step: { action: "pause" },
        label: "You moved the mouse",
        signal: controller.signal,
      },
      (s) => s,
      { onStop: () => (stopped = true), listen: assert.fail },
    ).then((a) => (answered = a));
    const panel = panels.at(-1);
    assert.equal(panel.level, "pop-up-menu");
    const from = { sender: panel.webContents, senderFrame: panel.mainFrame };
    await Promise.resolve();
    const data = panel.sent[0][1];
    // Board 3: the row says Paused; who paused it sits above the title.
    assert.equal(data.state, "Paused");
    assert.equal(data.title, "You moved the mouse");
    assert.equal(data.action, "Scend is paused");
    assert.equal(data.reason, "Nothing runs until you choose.");
    assert.equal(data.allow, "Resume");
    assert.equal(data.cancel, "Stop");
    ipcMain.emit("opendive:painted", from, 160);
    t.mock.timers.tick(10);
    ipcMain.emit("review:opened", from);
    ipcMain.emit("opendive:review", from, true);
    for (let ms = 0; ms < 31000; ms += 10) t.mock.timers.tick(10);
    above = false;
    t.mock.timers.tick(40);
    assert.equal(above, true, "pause returns above the cursor");
    above = false;
    ipcMain.emit("opendive:review", from, true);
    assert.equal(above, true, "covered Resume only raises the card");
    ipcMain.emit("opendive:review", { ...from, senderFrame: {} }, true);
    await Promise.resolve();
    assert.equal(answered, undefined);
    if (choice === "abort") controller.abort();
    else ipcMain.emit("opendive:review", from, choice);
    assert.equal(await result, choice === true);
    assert.equal(stopped, choice === "stop");
    assert.ok(panel.destroyed);
  }
});
