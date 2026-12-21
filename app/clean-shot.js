// Screenshots without Scend's own windows, for "Show Scend in recordings"
// (Windows). Hiding those windows from capture for each screenshot also hid
// them from OBS, many times per task. This leaves them out of one picture
// instead, so other recorders never notice. The picture stays on this
// computer's memory like any other screenshot. When it isn't available,
// grab() returns null and the caller protects the windows as before.
const { windowId } = require("./window-free-capture");
const TIMEOUT = 2500;
// The helper leaks about 9 MB for each new list of windows. Start over.
const CHANGES = 10;
const CRASHES = 3;

class CleanShot {
  // changes: how many lists or areas one helper serves before a new one.
  constructor(start, changes = CHANGES) {
    this.start = start;
    this.limit = changes;
    this.waiting = new Map();
    this.id = 0;
    this.failures = 0;
    this.changes = 0;
    this.key = "";
  }
  get available() {
    return this.failures < CRASHES;
  }
  helper() {
    if (this.child) return this.child;
    const child = (this.child = this.start());
    child.on("message", ({ id, image }) => this.settle(id, image));
    child.on("exit", () => {
      if (this.child !== child) return;
      this.failures++;
      this.forget();
    });
    return child;
  }
  // Starts the helper ahead of the first picture. Never throws: without it
  // the caller only loses the picture, not the task.
  ready() {
    if (!this.available) return;
    try {
      this.helper();
    } catch {
      this.failures++;
    }
  }
  settle(id, image) {
    const done = this.waiting.get(id);
    if (!done) return;
    this.waiting.delete(id);
    done(image ?? null);
  }
  forget() {
    this.child = null;
    this.key = "";
    this.changes = 0;
    for (const id of [...this.waiting.keys()]) this.settle(id, null);
  }
  close() {
    const { child } = this;
    this.forget();
    child?.kill();
  }
  // rect: physical pixels inside one display. windows: native handles, as
  // Electron gives them or as numbers.
  // Resolves { width, height, data } (BGRA) or null.
  async grab(rect, windows) {
    if (!this.available) return null;
    const list = windows.map((h) => windowId(h).toString()).sort();
    const key = JSON.stringify([rect, list]);
    if (key !== this.key) {
      if (this.changes >= this.limit && !this.waiting.size) this.close();
      this.key = key;
      this.changes++;
    }
    const id = ++this.id;
    const image = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.failures++;
        this.close();
      }, TIMEOUT);
      this.waiting.set(id, (value) => {
        clearTimeout(timer);
        resolve(value);
      });
      try {
        this.helper().postMessage({ id, rect, windows: list });
      } catch {
        this.failures++;
        this.close();
      }
    });
    if (image) this.failures = 0;
    return image;
  }
}
module.exports = { CleanShot, CHANGES, CRASHES };
