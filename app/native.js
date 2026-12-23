// Bind once. No shell or helper process on the input path.
const ffi = require("koffi");
const {
  windowsTyping,
  settleModifiers,
  waitForApprovalRelease,
  waitForEnterRelease,
} = require("./input-guard");

function windows() {
  const lib = ffi.load("user32.dll");
  const active = lib.func("void *GetForegroundWindow()");
  const focus = lib.func("int SetForegroundWindow(void *)");
  const raise = lib.func(
    "int SetWindowPos(void *, intptr_t, int, int, int, int, unsigned int)",
  );
  const adjacent = lib.func("void *GetWindow(void *, unsigned int)");
  const owner = lib.func(
    "unsigned int GetWindowThreadProcessId(void *, _Out_ unsigned int *)",
  );
  const rect = lib.func("int GetWindowRect(void *, void *)");
  const point = ffi.struct({ x: "int32_t", y: "int32_t" });
  const windowAt = lib.func("WindowFromPoint", "void *", [point]);
  const ancestor = lib.func("void *GetAncestor(void *, unsigned int)");
  const held = lib.func("int16_t GetAsyncKeyState(int)");
  const exists = lib.func("int IsWindow(void *)");
  const shown = lib.func("int IsWindowVisible(void *)");
  // The same calls with plain numbers, to list another program's windows.
  const top = lib.func("intptr_t GetTopWindow(intptr_t)");
  const below = lib.func("intptr_t GetWindow(intptr_t, unsigned int)");
  const ownerOf = lib.func(
    "unsigned int GetWindowThreadProcessId(intptr_t, _Out_ unsigned int *)",
  );
  const visible = lib.func("int IsWindowVisible(intptr_t)");
  const setFront = lib.func("int SetForegroundWindow(intptr_t)");
  const inFront = lib.func("intptr_t GetForegroundWindow()");
  const toTop = lib.func("int BringWindowToTop(intptr_t)");
  const attach = lib.func(
    "int AttachThreadInput(unsigned int, unsigned int, int)",
  );
  const minimized = lib.func("int IsIconic(void *)");
  const enabled = lib.func("int IsWindowEnabled(void *)");
  const style = lib.func("intptr_t GetWindowLongPtrW(void *, int)");
  const desktop = lib.func("void *GetShellWindow()");
  let ownThread;
  let dwm;
  let attribute;
  // A Store app that is closed or suspended keeps a window that Windows only
  // hides from view ("cloaked"). IsWindowVisible still says yes.
  const cloaked = (handle) => {
    try {
      attribute ??= ffi
        .load("dwmapi.dll")
        .func(
          "long DwmGetWindowAttribute(void *, uint32_t, _Out_ int *, uint32_t)",
        );
      const value = [0];
      return attribute(handle, 14, value, 4) === 0 && value[0] !== 0;
    } catch {
      return false;
    }
  };
  const away = (handle) =>
    !handle ||
    !exists(handle) ||
    !shown(handle) ||
    !!minimized(handle) ||
    cloaked(handle);
  return {
    active,
    focus,
    // Brings a window to the front when Windows denies focus() and the
    // driver, as it does while the taskbar has the focus. That takes sharing
    // the input state of both threads, the one in front and the window's own;
    // the driver shares only the first. Sends no input.
    bringForward(handle) {
      const front = inFront();
      if (Number(front) === handle) return true;
      ownThread ??= ffi
        .load("kernel32.dll")
        .func("unsigned int GetCurrentThreadId()");
      const own = ownThread();
      const threads = new Set(
        [front, handle].map((window) => window && ownerOf(window, [0])),
      );
      threads.delete(0);
      threads.delete(own);
      const attached = [...threads].filter((id) => attach(own, id, 1));
      try {
        toTop(handle);
        setFront(handle);
      } finally {
        for (const id of attached) attach(own, id, 0);
      }
      return Number(inFront()) === handle;
    },
    // A window closed or hidden since it was in front can't take focus back.
    // Neither can one that is minimized, or a Store app that was closed.
    away,
    // The front-most window of another program that a person could switch to,
    // or the desktop when there is none. Only reads.
    nextWindow() {
      const pid = [0];
      const bounds = Buffer.alloc(16);
      let next = top(0);
      for (let i = 0; next && i < 2048; i++) {
        const handle = BigInt(next);
        next = below(next, 2); // GW_HWNDNEXT
        if (away(handle) || !enabled(handle)) continue;
        // WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_EX_NOACTIVATE: the
        // taskbar, tooltips and overlays, such as the agent's cursor.
        if (Number(style(handle, -20)) & 0x080000a0) continue;
        if (!owner(handle, pid) || pid[0] === process.pid) continue;
        if (!rect(handle, bounds)) continue;
        if (
          bounds.readInt32LE(8) > bounds.readInt32LE(0) &&
          bounds.readInt32LE(12) > bounds.readInt32LE(4)
        )
          return handle;
      }
      return desktop();
    },
    raiseReview(handle) {
      // HWND_TOPMOST, no move, resize, activation or owner reordering.
      return !!raise(handle, -1, 0, 0, 0, 0, 0x0013 | 0x0200);
    },
    // Hit testing misses click-through windows, including the driver cursor.
    // Walk toward the front, ignoring unrelated apps. Bound the walk in
    // case a concurrent reorder repeatedly returns the same windows.
    aboveOverlays(handle, cursorPid) {
      const pid = [0];
      for (let i = 0; i < 256; i++) {
        handle = adjacent(handle, 3); // GW_HWNDPREV
        if (!handle) return true;
        if (!shown(handle) || !owner(handle, pid)) continue;
        if (pid[0] === process.pid || pid[0] === cursorPid) return false;
      }
      return false;
    },
    // The visible windows of one process, front to back. The walk is bounded
    // for the same reason as above.
    windowsOf(wanted) {
      const found = [],
        pid = [0];
      if (!wanted) return found;
      let handle = top(0);
      for (let i = 0; handle && i < 2048; i++) {
        if (ownerOf(handle, pid) && pid[0] === wanted && visible(handle))
          found.push(BigInt(handle));
        handle = below(handle, 2); // GW_HWNDNEXT
      }
      return [...new Set(found)];
    },
    reviewExposed(handle) {
      // Sample the action, preview and both buttons in native screen pixels.
      // Electron's isVisible() remains true behind other topmost windows.
      const bounds = Buffer.alloc(16);
      if (!rect(handle, bounds)) return false;
      const left = bounds.readInt32LE(0),
        top = bounds.readInt32LE(4);
      const width = bounds.readInt32LE(8) - left,
        height = bounds.readInt32LE(12) - top;
      if (width <= 0 || height <= 0) return false;
      return [
        [0.25, 0.22],
        [0.4, 0.52],
        [0.15, 0.88],
        [0.83, 0.88],
      ].every(([fx, fy]) => {
        const win = windowAt({
          x: left + Math.round(width * fx),
          y: top + Math.round(height * fy),
        });
        return win && ancestor(win, 2) === handle;
      });
    },
    noTransitions(handle) {
      // DWMWA_TRANSITIONS_FORCEDISABLED: no system fade when the window
      // shows or closes, so only the card's own morph is seen.
      try {
        dwm ??= ffi
          .load("dwmapi.dll")
          .func(
            "long DwmSetWindowAttribute(void *, uint32_t, _In_ int *, uint32_t)",
          );
        return dwm(handle, 3, [1], 4) === 0;
      } catch {
        return false;
      }
    },
    typing: (waiting) => windowsTyping(held, waiting),
    settleModifiers: (options) => settleModifiers(held, options),
    mouseDown: () => [1, 2, 4, 5, 6].some((vk) => held(vk) < 0),
    // The key both of Scend's own shortcuts end in.
    spaceHeld: () => held(32) < 0,
    enterHeld: () => held(13) < 0,
    waitForApprovalRelease: (options) => waitForApprovalRelease(held, options),
    waitForEnterRelease: (options) => waitForEnterRelease(held, options),
  };
}
module.exports = windows();
