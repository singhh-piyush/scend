// The ripple of a click, drawn when the agent cursor lands on it. The click
// itself never waits (cua.js pace). A small window of its own: mouse input
// passes through it.
const side = 112;
const shownMs = 560; // the animation in click-ripple.html, and a little

class ClickRipple {
  static size = { width: side, height: side };
  constructor(win) {
    this.win = win;
    win.setIgnoreMouseEvents(true);
  }
  // `at` runs from 0 to 1 across `bounds`. Returns a function that takes the
  // ripple back, for a click that was refused.
  after(ms, at, bounds) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.show(at, bounds), ms);
    return () => clearTimeout(this.timer);
  }
  show(at, bounds) {
    const { win } = this;
    if (win.isDestroyed()) return;
    win.setBounds({
      x: Math.round(bounds.x + at.x * bounds.width - side / 2),
      y: Math.round(bounds.y + at.y * bounds.height - side / 2),
      ...ClickRipple.size,
    });
    win.webContents.send("mark");
    win.showInactive();
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => this.win.isDestroyed() || this.win.hide(),
      shownMs,
    );
  }
}
module.exports = { ClickRipple };
