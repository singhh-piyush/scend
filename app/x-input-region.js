// Native window code, X11 and XWayland only.
//
// Tells the X server which parts of one of Scend's own windows take mouse
// input: everywhere else, clicks and hovering go to whatever is underneath.
// Drawing is untouched (unlike Electron's setShape, which also clips the
// pill's shadow). It doesn't send input, read the screen or touch any other
// window.
//
// It uses the X SHAPE extension through libX11 and libXext, which Electron
// itself links, so both are present wherever Scend runs on X.

const ShapeInput = 2;
const ShapeSet = 0;
const Unsorted = 0;
const limit = 16;

// X coordinates are physical pixels. Round outwards so a fractional scale
// never leaves a one-pixel gap at the pill's edge.
function physicalRects(rects, scale) {
  if (!Array.isArray(rects) || rects.length > limit || !(scale > 0))
    throw Error("Invalid input region.");
  return rects.map((r) => {
    for (const key of ["x", "y", "width", "height"])
      if (!Number.isFinite(r?.[key])) throw Error("Invalid input region.");
    const x = Math.floor(r.x * scale);
    const y = Math.floor(r.y * scale);
    const right = Math.ceil((r.x + Math.max(0, r.width)) * scale);
    const bottom = Math.ceil((r.y + Math.max(0, r.height)) * scale);
    // XRectangle holds 16-bit values.
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
    return {
      x: clamp(x, -32768, 32767),
      y: clamp(y, -32768, 32767),
      width: clamp(right - x, 0, 65535),
      height: clamp(bottom - y, 0, 65535),
    };
  });
}

// getNativeWindowHandle() holds the XID: 4 bytes on Linux builds so far,
// 8 on some others.
function windowId(handle) {
  if (!Buffer.isBuffer(handle)) throw Error("Invalid window handle.");
  if (handle.length === 4) return handle.readUInt32LE();
  if (handle.length === 8) return Number(handle.readBigUInt64LE());
  throw Error("Invalid window handle.");
}

// Returns null when the X libraries can't be loaded (no X display, or a
// native Wayland session); callers then fall back to Electron's own APIs.
function xInputRegion({
  load = () => require("koffi"),
  displayName = process.env.DISPLAY,
} = {}) {
  if (!displayName) return null;
  let display, combine, flush;
  try {
    const ffi = load();
    const X11 = ffi.load("libX11.so.6");
    const Xext = ffi.load("libXext.so.6");
    ffi.struct("ScendXRectangle", {
      x: "short",
      y: "short",
      width: "unsigned short",
      height: "unsigned short",
    });
    const open = X11.func("void *XOpenDisplay(const char *)");
    flush = X11.func("int XFlush(void *)");
    combine = Xext.func(
      "void XShapeCombineRectangles(void *, unsigned long, int, int, int, ScendXRectangle *, int, int, int)",
    );
    // A private connection. It is never read from, so an X error (for
    // example a window that has just closed) is dropped instead of reaching
    // Xlib's default handler, which would end the process.
    display = open(displayName);
  } catch {
    return null;
  }
  if (!display) return null;
  return {
    set(handle, rects, scale) {
      const list = physicalRects(rects, scale);
      combine(
        display,
        windowId(handle),
        ShapeInput,
        0,
        0,
        list,
        list.length,
        ShapeSet,
        Unsorted,
      );
      flush(display);
      return list;
    },
  };
}

module.exports = { xInputRegion, physicalRects, windowId };
