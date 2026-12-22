// Native screen capture, Windows only.
//
// Reads the screen with chosen windows left out, through the Magnification
// API. The windows' own capture protection isn't touched, so other recorders
// keep seeing them. It never shows a window, takes focus or sends input, and
// the picture stays in memory. The mouse cursor isn't in it.

// MagSetWindowFilterList refuses a 25th window.
const limit = 24;
// Windows never gives back the last picture of a closed control, about 9 MB
// at 1080p. Stop opening new ones after this many.
const openings = 32;

// getNativeWindowHandle() gives a Buffer, user32 calls a BigInt or number.
function windowId(handle) {
  const id = Buffer.isBuffer(handle)
    ? handle.length === 8
      ? handle.readBigUInt64LE()
      : BigInt(handle.readUInt32LE())
    : BigInt(handle);
  if (id <= 0n) throw Error("Invalid window handle.");
  return id;
}

let bound;
function windows() {
  // koffi type names are global, so bind once.
  if (bound) return bound;
  const ffi = require("koffi");
  const user = ffi.load("user32.dll");
  const kernel = ffi.load("kernel32.dll");
  const magnification = ffi.load("magnification.dll");
  const RECT = ffi.struct("ScendCaptureRect", {
    left: "int32_t",
    top: "int32_t",
    right: "int32_t",
    bottom: "int32_t",
  });
  const HEADER = ffi.struct("ScendCaptureHeader", {
    width: "uint32_t",
    height: "uint32_t",
    format: ffi.array("uint8_t", 16),
    stride: "uint32_t",
    offset: "uint32_t",
    size: "size_t",
  });
  const SCALING = ffi.proto("ScendCaptureScaling", "int", [
    "void *",
    "void *",
    HEADER,
    "void *",
    HEADER,
    RECT,
    RECT,
    "void *",
  ]);
  const dpi = user.func("intptr_t SetThreadDpiAwarenessContext(intptr_t)");
  const createWindow = user.func(
    "void *CreateWindowExW(uint32_t, str16, str16, uint32_t, int, int, int, int, void *, void *, void *, void *)",
  );
  const destroyWindow = user.func("int DestroyWindow(void *)");
  const monitorFrom = user.func("MonitorFromRect", "void *", [
    ffi.pointer(RECT),
    "uint32_t",
  ]);
  const monitorInfo = user.func("int GetMonitorInfoW(void *, void *)");
  const copy = kernel.func("void RtlMoveMemory(void *, void *, size_t)");
  const init = magnification.func("int MagInitialize()");
  const uninit = magnification.func("int MagUninitialize()");
  const setFilter = magnification.func(
    "int MagSetWindowFilterList(void *, uint32_t, int, void *)",
  );
  const setSource = magnification.func("MagSetWindowSource", "int", [
    "void *",
    RECT,
  ]);
  const setScaling = magnification.func("MagSetImageScalingCallback", "int", [
    "void *",
    ffi.pointer(SCALING),
  ]);
  const edges = (r) => ({
    left: r.x,
    top: r.y,
    right: r.x + r.width,
    bottom: r.y + r.height,
  });
  let host, scaling, frame;
  bound = {
    // Physical pixels whatever the process was started with. Windows take
    // their awareness from the thread that creates them.
    physical(work) {
      const before = dpi(-4); // PER_MONITOR_AWARE_V2
      try {
        return work();
      } finally {
        if (before) dpi(before);
      }
    },
    start() {
      if (!init()) return false;
      // Layered, tool window, no activation; a popup that is never shown.
      host = createWindow(
        0x80000 | 0x80 | 0x08000000,
        "Static",
        "",
        0x80000000,
        0,
        0,
        0,
        0,
        null,
        null,
        null,
        null,
      );
      if (!host) {
        uninit();
        return false;
      }
      // The pixels are only valid until this returns. An exception must not
      // reach the native caller.
      scaling = ffi.register((_window, source, header) => {
        try {
          const size = header.stride * header.height;
          if (!size || header.offset + size > header.size) return 0;
          const data = Buffer.allocUnsafeSlow(header.offset + size);
          copy(data, source, data.length);
          frame = {
            width: header.width,
            height: header.height,
            stride: header.stride,
            data: data.subarray(header.offset),
          };
          return 1;
        } catch {
          return 0;
        }
      }, ffi.pointer(SCALING));
      return true;
    },
    // The bounds of the monitor that holds most of the area.
    monitor(rect) {
      const info = Buffer.alloc(40);
      info.writeUInt32LE(40);
      const handle = monitorFrom(edges(rect), 0);
      if (!handle || !monitorInfo(handle, info)) return null;
      const x = info.readInt32LE(4),
        y = info.readInt32LE(8);
      return {
        x,
        y,
        width: info.readInt32LE(12) - x,
        height: info.readInt32LE(16) - y,
      };
    },
    open({ width, height }, ids) {
      const control = createWindow(
        0,
        "Magnifier",
        "",
        0x50000000, // WS_CHILD | WS_VISIBLE, inside the hidden host
        0,
        0,
        width,
        height,
        host,
        null,
        null,
        null,
      );
      if (!control) return null;
      const list = Buffer.alloc(8 * Math.max(1, ids.length));
      ids.forEach((id, i) => list.writeBigUInt64LE(id, i * 8));
      if (
        setScaling(control, scaling) &&
        setFilter(control, 0, ids.length, list) // MW_FILTERMODE_EXCLUDE
      )
        return control;
      destroyWindow(control);
      return null;
    },
    // MagSetWindowSource calls back before it returns.
    read(control, rect) {
      frame = null;
      const ok = setSource(control, edges(rect));
      const image = frame;
      frame = null;
      return ok ? image : null;
    },
    shut: (control) => destroyWindow(control),
    stop() {
      destroyWindow(host);
      uninit();
      ffi.unregister(scaling);
      host = scaling = null;
    },
  };
  return bound;
}

// Rows packed tightly, every pixel opaque. Null when part of the picture is
// missing: a new control sometimes leaves its first 256 KB unfilled, and only
// there is the alpha zero.
function opaque({ width, height, stride, data }) {
  const row = width * 4;
  let out = data;
  if (stride !== row || data.byteOffset % 4) {
    out = Buffer.allocUnsafeSlow(row * height);
    for (let y = 0; y < height; y++)
      data.copy(out, y * row, y * stride, y * stride + row);
  }
  const pixels = new Uint32Array(out.buffer, out.byteOffset, width * height);
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] >>> 24 === 0) return null;
    pixels[i] |= 0xff000000;
  }
  return { width, height, data: out };
}

// Returns null when the API can't be loaded; callers then hide their windows
// some other way. Keep one for the app's lifetime: only one may be open at a
// time, and the count of openings starts again with each.
function create({
  platform = process.platform,
  arch = process.arch,
  load = windows,
} = {}) {
  // Not tried on ARM64, where a mistake would end the process.
  if (platform !== "win32" || arch !== "x64") return null;
  let native;
  try {
    native = load();
  } catch {
    return null;
  }
  let started = false,
    closed = false,
    opened = 0,
    control = null,
    key = "";
  const drop = () => {
    const old = control;
    control = null;
    key = "";
    if (old) native.shut(old);
  };
  const take = (rect, handles) => {
    const { x, y, width, height } = rect;
    if (![x, y, width, height].every(Number.isInteger)) return null;
    if (width <= 0 || height <= 0) return null;
    const ids = [...new Set(handles.map(windowId))];
    // Leaving one out would put it in the picture.
    if (ids.length > limit) return null;
    // An area across two monitors crashes inside the API, past any catch.
    const screen = native.monitor(rect);
    if (
      !screen ||
      x < screen.x ||
      y < screen.y ||
      x + width > screen.x + screen.width ||
      y + height > screen.y + screen.height
    )
      return null;
    if (!started && !(started = native.start())) return null;
    // A control keeps showing its old area and old windows for a few reads
    // after either changes, and crashes when resized. A new one is right from
    // its first read, so reuse one only for exactly the same request.
    const wanted = [x, y, width, height, ...ids.sort()].join();
    if (wanted !== key) drop();
    // A second try for a picture that came back incomplete.
    for (let tries = 0; tries < 2; tries++) {
      if (!control) {
        if (opened >= openings) return null;
        control = native.open(rect, ids);
        if (!control) return null;
        opened++;
        key = wanted;
      }
      const image = native.read(control, rect);
      const whole =
        image &&
        image.width === width &&
        image.height === height &&
        image.stride >= width * 4 &&
        image.data.length >= image.stride * height &&
        opaque(image);
      if (whole) return whole;
      drop();
    }
    return null;
  };
  return {
    // rect is { x, y, width, height } in physical pixels, inside one monitor.
    grab(rect, excludeHandles = []) {
      if (closed) return null;
      try {
        return native.physical(() => take(rect, excludeHandles));
      } catch {
        try {
          drop();
        } catch {}
        return null;
      }
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        drop();
        if (started) native.stop();
      } catch {}
    },
  };
}

module.exports = { create, limit, openings, windowId };
