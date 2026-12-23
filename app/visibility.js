// Only restore a window we parked ourselves. User-initiated hides take priority.
class Visibility {
  // `area` lists the parts of the window that are drawn and take clicks
  // (the bar's pill and cards); by default the whole window.
  constructor(win, excluded = false, area = () => [win.getBounds()], protect) {
    this.excluded = excluded;
    this.win = win;
    this.area = area;
    this.protect = protect;
  }
  // Windows capture protection affects all recorders. Override an opt-in
  // to external screenshots only while Scend owns a display stream.
  beginCapture() {
    if (this.excluded || !this.protect || this.win.isDestroyed()) return;
    this.excluded = this.protect(this.win);
  }
  endCapture(showInScreenshots) {
    if (!showInScreenshots || !this.protect || !this.excluded) return;
    if (this.win.isDestroyed()) return;
    try {
      this.win.setContentProtection(false);
      this.excluded = this.win.isContentProtected();
    } catch {
      // Retry protection before the next frame if the native state is unknown.
      this.excluded = false;
    }
  }
  // Automatic listening can hand focus back before the first paint. Keep it.
  showOnReady(activate, listening) {
    if (!listening) return activate();
    if (!this.parked && !this.win.isDestroyed() && !this.win.isVisible())
      this.win.showInactive();
  }
  park(point) {
    // Leave Stop visible during captures. A physical click behind the bar
    // must still reach its target. Never park an explicitly focused bar.
    if (this.excluded && !point) return false;
    if (this.win.isDestroyed() || !this.win.isVisible() || this.win.isFocused())
      return false;
    if (
      point &&
      !this.area().some(
        (b) =>
          point.x >= b.x &&
          point.y >= b.y &&
          point.x < b.x + b.width &&
          point.y < b.y + b.height,
      )
    )
      return false;
    this.parked = true;
    this.win.hide();
    return true;
  }
  // A drag goes over everything between its two ends.
  parkPath(from, to) {
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8),
    );
    for (let i = 0; i <= steps; i++)
      if (
        this.park({
          x: from.x + ((to.x - from.x) * i) / steps,
          y: from.y + ((to.y - from.y) * i) / steps,
        })
      )
        return true;
    return false;
  }
  // Temporarily reveal a bar we hid for capture. Hide it again before
  // rechecking the target, unless the user has taken focus.
  review(visible) {
    if (!this.parked || this.win.isDestroyed()) return;
    if (visible) this.win.showInactive();
    else if (!this.win.isFocused()) this.win.hide();
  }
  restore() {
    if (!this.parked) return;
    this.parked = false;
    if (!this.win.isDestroyed() && !this.win.isVisible())
      this.win.showInactive();
  }
}

// Keeps Scend's windows out of screen captures while Scend takes a picture
// that would show them, for "Show Scend in recordings". `streaming` says that
// a service gets the screen all the time: protection then lasts until
// settle() finds that over.
class Shield {
  constructor({ recordable, streaming, windows, bar }) {
    Object.assign(this, { recordable, streaming, windows, bar });
    this.count = 0;
  }
  // Whether the windows have to stay protected now.
  get held() {
    return this.count > 0 || this.streaming();
  }
  // Returns whether it protected anything. If so, call off() after.
  on() {
    if (!this.recordable()) return false;
    this.count++;
    this.protect(true);
    this.bar().beginCapture();
    return true;
  }
  off() {
    this.count = Math.max(0, this.count - 1);
    this.settle();
  }
  // Shows the windows to other recorders again, unless they are still held.
  settle() {
    if (this.held || !this.recordable()) return;
    this.protect(false);
    this.bar().endCapture(true);
  }
  protect(on) {
    for (const win of this.windows())
      if (win && !win.isDestroyed())
        try {
          win.setContentProtection(on);
        } catch {}
  }
}

function watchActiveWindow(
  win,
  onActive,
  intervalMs = 200,
  focused = () => win.isFocused(),
) {
  const timer = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(timer);
      return;
    }
    if (!focused()) onActive();
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

// On Windows Electron places "floating" below the taskbar. That can
// clear WS_EX_TOPMOST when the taskbar itself isn't topmost.
function keepAboveApps(win, platform = process.platform) {
  win.setAlwaysOnTop(true, platform === "win32" ? "pop-up-menu" : "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
}

// Raises the visible windows, last one on top, again and again until the
// returned function is called.
function keepRaising(windows, raise, intervalMs = 10) {
  const all = () => {
    for (const win of windows())
      if (win && !win.isDestroyed() && win.isVisible())
        // Electron gives the handle as bytes. user32 needs the number: given
        // the bytes it takes their address, and quietly does nothing.
        raise(win.getNativeWindowHandle().readBigUInt64LE());
  };
  const timer = setInterval(all, intervalMs);
  return () => {
    clearInterval(timer);
    all();
  };
}

module.exports = {
  Visibility,
  Shield,
  watchActiveWindow,
  keepAboveApps,
  keepRaising,
};
