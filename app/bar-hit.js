// Where the fixed bar window takes the mouse: the pill and any open card.
// Everywhere else clicks and hovering reach the window underneath.
//
// - X11 and XWayland: the X input region (x-input-region.js). Exact, and
//   the pill still sees hovering.
// - Windows: the window ignores the mouse (forwarding moves for
//   hover styles) until the pointer is over the pill or a card. The main
//   process checks the pointer itself, so no extra IPC is needed.
// - Native Wayland (Sway, niri): Electron's setShape.

const limit = 8;

// Rects come from the bar renderer in window coordinates. Keep them finite,
// inside the window and few.
function cleanRects(rects, size) {
  if (!Array.isArray(rects) || rects.length > limit) return null;
  const out = [];
  for (const r of rects) {
    if (
      !r ||
      !["x", "y", "width", "height"].every((k) => Number.isFinite(r[k]))
    )
      return null;
    const x = Math.max(0, Math.floor(r.x));
    const y = Math.max(0, Math.floor(r.y));
    const right = Math.min(size.width, Math.ceil(r.x + r.width));
    const bottom = Math.min(size.height, Math.ceil(r.y + r.height));
    if (right > x && bottom > y)
      out.push({ x, y, width: right - x, height: bottom - y });
  }
  return out;
}

function inside(point, rects) {
  return rects.some(
    (r) =>
      point.x >= r.x &&
      point.y >= r.y &&
      point.x < r.x + r.width &&
      point.y < r.y + r.height,
  );
}

// `x11` is whether Electron itself runs on X (natively or under XWayland).
function hitMethod(platform, x11, region) {
  if (platform !== "linux") return "pointer";
  return x11 && region ? "region" : "shape";
}

// Electron picks Wayland whenever WAYLAND_DISPLAY is set, unless told
// otherwise (Scend relaunches with --ozone-platform=x11 on GNOME, KDE and
// Hyprland).
function runsOnX11(env, ozone) {
  if (ozone) return ozone === "x11";
  return !env.WAYLAND_DISPLAY && Boolean(env.DISPLAY);
}

class BarHit {
  constructor(
    win,
    {
      screen,
      method,
      region = null,
      left = () => {},
      timers = { setTimeout, clearTimeout },
      fast = 16,
      slow = 100,
    },
  ) {
    this.win = win;
    this.screen = screen;
    this.method = method;
    this.region = region;
    this.left = left;
    this.timers = timers;
    this.fast = fast;
    this.slow = slow;
    this.rects = [];
    this.ignoring = null;
    if (method === "pointer") {
      this.ignore(true);
      win.on("show", () => this.watch());
    }
    // The X server keeps the region while the window is hidden, but
    // reapplying it after a show also covers a reset by the toolkit.
    if (method === "region") win.on("show", () => this.apply());
    win.once("closed", () => this.stop());
  }

  // Window-relative rects; returns false when they are rejected.
  update(rects, radius = 0) {
    if (this.win.isDestroyed()) return false;
    const { width, height } = this.win.getBounds();
    const clean = cleanRects(rects, { width, height });
    if (!clean) return false;
    this.radius = Number.isFinite(radius)
      ? Math.max(0, Math.min(64, radius))
      : 0;
    this.rects = clean;
    this.apply();
    return true;
  }

  // The same area in screen coordinates, for anything that must avoid it.
  screenRects() {
    if (this.win.isDestroyed()) return [];
    const { x, y } = this.win.getBounds();
    return this.rects.map((r) => ({ ...r, x: r.x + x, y: r.y + y }));
  }

  contains(point) {
    return this.screenRects().some((r) => {
      if (!inside(point, [r])) return false;
      const radius = Math.min(this.radius || 0, r.width / 2, r.height / 2);
      const dx = Math.max(
        0,
        Math.abs(point.x - r.x - r.width / 2) - r.width / 2 + radius,
      );
      const dy = Math.max(
        0,
        Math.abs(point.y - r.y - r.height / 2) - r.height / 2 + radius,
      );
      return dx * dx + dy * dy <= radius * radius;
    });
  }

  apply() {
    if (this.win.isDestroyed()) return;
    if (this.method === "region") {
      const scale = this.screen.getDisplayMatching(
        this.win.getBounds(),
      ).scaleFactor;
      this.region.set(this.win.getNativeWindowHandle(), this.rects, scale);
    } else if (this.method === "shape") this.win.setShape(this.rects);
    else this.watch();
  }

  ignore(value) {
    if (this.ignoring === value || this.win.isDestroyed()) return;
    const left = value && this.ignoring === false;
    this.ignoring = value;
    if (value) {
      this.win.setIgnoreMouseEvents(true, { forward: true });
      // The page may not hear that the pointer left: forwarded mouse moves
      // are unreliable on Windows.
      if (left) this.left();
    } else this.win.setIgnoreMouseEvents(false);
  }

  // Check the pointer often while it's over the window, rarely otherwise,
  // and not at all while the bar is hidden.
  watch() {
    this.timers.clearTimeout(this.timer);
    this.timer = null;
    if (this.win.isDestroyed() || !this.win.isVisible()) return;
    const point = this.screen.getCursorScreenPoint();
    const b = this.win.getBounds();
    const over =
      point.x >= b.x &&
      point.y >= b.y &&
      point.x < b.x + b.width &&
      point.y < b.y + b.height;
    this.ignore(!(over && this.contains(point)));
    this.timer = this.timers.setTimeout(
      () => this.watch(),
      over ? this.fast : this.slow,
    );
    this.timer?.unref?.();
  }

  stop() {
    this.timers.clearTimeout(this.timer);
    this.timer = null;
  }
}

module.exports = { BarHit, hitMethod, runsOnX11, cleanRects, inside };
