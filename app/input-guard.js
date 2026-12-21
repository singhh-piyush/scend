// Distances use the logical screen coordinates reported by the desktop.
// A small bump is measured from a fixed origin, never the last sample.
const ADAPTIVE_TOLERANCE = 16;
const limits = {
  adaptive: ADAPTIVE_TOLERANCE,
  sensitive: 5,
  standard: 10,
  controller: 16,
};
function pointerMode(value, platform = process.platform) {
  if (value === undefined) return "adaptive";
  if (typeof value === "string" && Object.hasOwn(limits, value)) return value;
  return platform === "win32" ? "standard" : "sensitive";
}
function usesPointer(step) {
  return (
    step.x == null &&
    (step.action.includes("click") || step.action === "scroll")
  );
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// While executing, always measure from the intended position. An accepted
// offset must never let the next step drift farther from its target.
function movedDuringAction(mode, expected, current) {
  return distance(expected, current) > limits[pointerMode(mode)];
}

// Start fresh for each model wait. Only Controller follows gradual drift.
// Compare before following, and cap both the per-sample and total allowance
// so a long event-loop stall or a series of small moves can't hide a takeover.
function watchMovement(mode) {
  const limit = Math.max(6, limits[pointerMode(mode)]);
  let origin, anchor, previous;
  return (point, now = performance.now()) => {
    if (!origin) {
      origin = anchor = point;
      previous = now;
      return false;
    }
    const offset = distance(anchor, point);
    if (offset > limit) return true;
    if (mode === "controller") {
      if (distance(origin, point) > 64) return true;
      // Allow up to 25 logical pixels per second of slow stick drift.
      const allowance = Math.min(150, Math.max(0, now - previous)) / 40;
      previous = now;
      const fraction = offset ? Math.min(1, allowance / offset) : 0;
      anchor = {
        x: anchor.x + (point.x - anchor.x) * fraction,
        y: anchor.y + (point.y - anchor.y) * fraction,
      };
    }
    return false;
  };
}

// Windows sends a click wherever the cursor is. Use the user's tolerance to
// decide whether to retry a drifting pointer, never to accept a nearby click.
// Use the same coordinate space as SetCursorPos. A round trip through
// logical pixels can be lossy with fractional display scaling.
function alignWindowsPointer(
  target,
  current,
  screen,
  move,
  mode,
  readPhysical,
) {
  const atTarget = (p) => p.x === target.x && p.y === target.y;
  const physical = screen.dipToScreenPoint(target);
  const exact = (logical) =>
    readPhysical ? distance(physical, readPhysical()) === 0 : atTarget(logical);
  if (exact(current)) return;
  move(physical);
  const observed = screen.getCursorScreenPoint();
  if (exact(observed)) return;
  if (mode && !movedDuringAction(mode, target, observed)) {
    move(physical);
    if (exact(screen.getCursorScreenPoint())) return;
  }
  throw Error("Paused · The pointer moved off target");
}

async function settlePointer(
  physical,
  read,
  check,
  wait,
  now = () => performance.now(),
) {
  const deadline = now() + 80;
  for (let i = 0; i < 3 && distance(physical, read()) !== 0; i++) {
    await wait(12);
    await check();
    if (now() > deadline) throw Error("Paused \u00b7 Pointer check timed out");
  }
}

// GetAsyncKeyState reports all virtual keys, including system controls.
// Volume and playback events (e.g. a headset) don't edit the foreground
// document. Browser navigation and application shortcuts still count.
// https://learn.microsoft.com/windows/win32/inputdev/virtual-key-codes
const keyboardRanges = [
  [8, 9],
  [12, 13],
  [0x10, 0x39],
  [0x41, 0x5d],
  [0x5f, 0x87],
  [0x90, 0x96],
  [0xa0, 0xac],
  [0xb4, 0xb7],
  [0xba, 0xc0],
  [0xdb, 0xdf],
  [0xe2, 0xe2],
  [0xe5, 0xe5],
  [0xe7, 0xe7],
];
const modifiers = new Set([16, 17, 18, 0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5]);
function* windowsKeys(held) {
  for (const [first, last] of keyboardRanges)
    for (let vk = first; vk <= last; vk++) if (held(vk) < 0) yield vk;
}
function windowsTyping(held, waiting = false) {
  for (const key of windowsKeys(held))
    if (!waiting || !modifiers.has(key)) return true;
  return false;
}

// A lone modifier may still be lifting. Never dispatch under it. A new
// key, changed window, pointer input or cancellation ends the wait.
function settleModifiers(held, options) {
  if (![...modifiers].some((vk) => held(vk) < 0)) return;
  return waitForRelease(held, modifiers, options);
}

// Notepad can repeat the last VK_PACKET character in a burst. Give the
// receiving window time to process each code point, including surrogate pairs.
async function typeWindowsText(text, driver, check, delay) {
  const target = driver.active();
  for (const character of text) {
    await check();
    if (!target || driver.active() !== target)
      throw Error("Paused · The target changed while typing.");
    await driver.type(character);
    await delay(15);
  }
}

// Only local takeover checks may interrupt a Live turn without failing the session.
class InputPause extends Error {}

// Invalidate the current turn before the provider sees the rejection. Each
// adapter already discards late results after interrupt(). A superseded
// request must never cancel the next one, even if its approval closes late.
async function guardInput(signal, work, pause) {
  signal.throwIfAborted();
  try {
    return await work();
  } catch (error) {
    if (error instanceof InputPause && !signal.aborted) pause(error.message);
    throw error;
  }
}

// Windows fires on key down. Only keys held at the first sample may
// remain down, and each loses its exception as soon as it's released.
async function waitForRelease(
  held,
  allowed,
  {
    signal,
    interrupted,
    delay = require("node:timers/promises").setTimeout,
    now = () => performance.now(),
  },
) {
  let remaining = new Set(allowed);
  const deadline = now() + 600;
  for (;;) {
    signal.throwIfAborted();
    const down = [...windowsKeys(held)];
    if (now() >= deadline)
      throw new InputPause("Paused · Release the shortcut and try again.");
    const reason = interrupted();
    if (reason)
      throw new InputPause(
        typeof reason === "string"
          ? reason
          : "Paused · Focus changed during submission.",
      );
    if ([1, 2, 4, 5, 6].some((button) => held(button) < 0))
      throw new InputPause("Paused · Mouse button held");
    if (down.some((key) => !remaining.has(key)))
      throw new InputPause("Paused · Keyboard input detected");
    if (!down.length) return;
    remaining = new Set(down);
    // Windows exposes the same physical key twice. Its aggregate VK may
    // disappear for one poll while a side-specific VK is still held.
    // Never re-admit a released side or Enter.
    for (const vk of down) {
      if (vk >= 0xa0 && vk <= 0xa5)
        remaining.add(16 + Math.floor((vk - 0xa0) / 2));
    }
    await delay(12);
  }
}

function waitForApprovalRelease(held, options) {
  // Ctrl+Shift+Enter including the left and right modifier variants.
  return waitForRelease(held, [13, 16, 17, 0xa0, 0xa1, 0xa2, 0xa3], options);
}

function waitForEnterRelease(held, options) {
  return waitForRelease(held, [13], options);
}

// Only during the initial handoff. Later focus changes must still pause work.
function releaseBar(bar, driver, previous) {
  // The operating system may refuse activation once the bar has blurred.
  // Request the known window while we still own foreground activation.
  if (previous) driver.focus(previous);
  if (!bar.isFocused()) return;
  bar.blur();
  if (bar.isFocused() && bar.isVisible()) {
    // Windows can yield activation without changing visibility.
    bar.setFocusable(false);
    try {
      bar.blur();
    } finally {
      bar.setFocusable(true);
    }
  }
}
function releaseReason(bar, driver, window, origin, current, mode, focused) {
  if (
    bar?.isDestroyed() ||
    bar?.isFocused() !== focused ||
    !window ||
    driver.active?.() !== window
  )
    return "Paused · Focus changed during submission.";
  if (movedDuringAction(mode, origin, current)) return "Paused · Pointer moved";
  return false;
}

// On Windows, Electron's focus flag can stay set after the bar has lost the
// foreground. Typed keys go to the window Windows has in front, so trust the
// operating system whenever it names one.
function barFocused(bar, driver, platform = process.platform) {
  if (
    platform !== "win32" ||
    typeof driver?.active !== "function" ||
    typeof bar?.getNativeWindowHandle !== "function"
  )
    return bar.isFocused();
  const front = driver.active();
  // No window in front, or a handle that isn't a number: fall back to
  // Electron's flag.
  let id;
  try {
    id = front ? BigInt(front) : null;
  } catch {
    id = null;
  }
  if (id === null) return bar.isFocused();
  return id === bar.getNativeWindowHandle().readBigUInt64LE();
}

function pauseReason(moved, driver, bar, waiting = false) {
  if (moved) return "Paused \u00b7 Pointer moved";
  if (driver.mouseDown?.()) return "Paused \u00b7 Mouse button held";
  if (driver.typing(waiting)) return "Paused \u00b7 Keyboard input detected";
  if (barFocused(bar, driver) || driver.ownFocus?.())
    return "Paused · Switch to the right window and try again.";
  return null;
}

module.exports = {
  InputPause,
  guardInput,
  usesPointer,
  releaseBar,
  barFocused,
  releaseReason,
  pauseReason,
  pointerMode,
  movedDuringAction,
  watchMovement,
  alignWindowsPointer,
  settlePointer,
  windowsTyping,
  settleModifiers,
  typeWindowsText,
  waitForApprovalRelease,
  waitForEnterRelease,
};
