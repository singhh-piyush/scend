const test = require("node:test");
const assert = require("node:assert/strict");
const {
  pointerMode,
  usesPointer,
  movedDuringAction,
  watchMovement,
  alignWindowsPointer,
  windowsTyping,
  typeWindowsText,
  waitForApprovalRelease,
  waitForEnterRelease,
} = require("../app/input-guard");

const point = (x, y = 0) => ({ x, y });

test("Windows gamepad state cannot masquerade as typing or mask real keys", () => {
  const held = new Set();
  const state = (vk) => (held.has(vk) ? -32768 : 0);
  for (let vk = 0xc3; vk <= 0xda; vk++) held.add(vk);
  assert.equal(windowsTyping(state), false);
  for (const key of [8, 13, 16, 27, 65, 0xc0, 0xdb, 0xde]) {
    held.add(key);
    assert.equal(windowsTyping(state), true);
    held.delete(key);
  }
  assert.equal(
    windowsTyping(() => 1),
    false,
  );
});

test("Windows types one Unicode code point per turn with a fresh check", async () => {
  const text = "hello 123\n你好🌐!";
  const events = [];
  await typeWindowsText(
    text,
    { active: () => 1n, type: (value) => events.push(value) },
    () => events.push("check"),
    (ms) => events.push(ms),
  );
  assert.deepEqual(
    events,
    [...text].flatMap((c) => ["check", c, 15]),
  );
});

test("Stop or takeover during a Windows typing pause prevents further input", async () => {
  for (const reason of ["Cancelled", "You took control"]) {
    const typed = [];
    const driver = { active: () => 1n, type: (value) => typed.push(value) };
    let stopped = false;
    const check = async () => {
      if (stopped) throw Error(reason);
    };
    await assert.rejects(
      typeWindowsText("abc", driver, check, async () => {
        await Promise.resolve();
        stopped = true;
      }),
      { message: reason },
    );
    assert.deepEqual(typed, ["a"]);
  }
});

test("Windows never sends the rest of a string to another window", async () => {
  for (const next of [2n, null]) {
    const typed = [];
    let active = 1n;
    const driver = { active: () => active, type: (value) => typed.push(value) };
    await assert.rejects(
      typeWindowsText(
        "abc",
        driver,
        () => {},
        () => {
          active = next;
        },
      ),
      /target changed/,
    );
    assert.deepEqual(typed, ["a"]);
  }
  const missing = { active: () => null, type: assert.fail };
  await assert.rejects(
    typeWindowsText("abc", missing, () => {}, assert.fail),
    /target changed/,
  );
});

function keySamples(waitForRelease, samples, { interruptAt, stopAt } = {}) {
  const controller = new AbortController();
  let index = 0,
    elapsed = 0;
  const held = (key) =>
    samples[Math.min(index, samples.length - 1)].includes(key) ? -32768 : 0;
  return {
    held,
    elapsed: () => elapsed,
    run: () =>
      waitForRelease(held, {
        signal: controller.signal,
        interrupted: () => index === interruptAt,
        now: () => elapsed,
        delay: async (ms) => {
          elapsed += ms;
          if (++index === stopAt) controller.abort();
        },
      }),
  };
}

const approvalKeys = (samples, options) =>
  keySamples(waitForApprovalRelease, samples, options);
const enterKeys = (samples, options) =>
  keySamples(waitForEnterRelease, samples, options);

test("Windows waits for the approval keys to lift before allowing input", async () => {
  const chord = [13, 16, 17, 0xa0, 0xa3];
  const keys = approvalKeys([...Array(12).fill(chord), [17, 0xa3], []]);
  assert(windowsTyping(keys.held));
  await keys.run();
  assert(keys.elapsed() > 85);
  assert(!windowsTyping(keys.held));
  const released = approvalKeys([[]]);
  await released.run();
  assert.equal(released.elapsed(), 0);
});

test("Windows rejects other input, a fresh modifier or re-pressed Enter during approval", async () => {
  for (const key of [1, 2, 4, 5, 6, 13, 18, 27, 65, 0xa1, 0xa3]) {
    const keys = approvalKeys([[13, 16, 17], [16, 17], [16, 17, key], []]);
    await assert.rejects(
      keys.run(),
      key <= 6 ? /Mouse button/ : /Keyboard input/,
    );
  }
  const changed = approvalKeys([[16], [16], []], { interruptAt: 1 });
  await assert.rejects(changed.run(), /Focus changed/);
});

test("Windows fails closed on a stuck approval shortcut or Stop", async () => {
  const stuck = approvalKeys([[13, 16, 17]]);
  await assert.rejects(stuck.run(), /Release the shortcut/);
  assert.equal(stuck.elapsed(), 600);
  const stopped = approvalKeys([[13], []], { stopAt: 1 });
  await assert.rejects(stopped.run(), { name: "AbortError" });
});

test("Windows waits for the submitting Enter to lift alone", async () => {
  const keys = enterKeys([[13], [13], [13], []]);
  await keys.run();
  assert(keys.elapsed() > 0);
  const released = enterKeys([[]]);
  await released.run();
  assert.equal(released.elapsed(), 0);
});

test("Windows pauses typed commands on another key, focus change, pointer input, Stop or a stuck Enter", async () => {
  for (const key of [1, 2, 4, 5, 6, 16, 17, 18, 27, 65]) {
    const keys = enterKeys([[13], [13, key], []]);
    await assert.rejects(
      keys.run(),
      key <= 6 ? /Mouse button/ : /Keyboard input/,
    );
  }
  const focus = enterKeys([[13], [13], []], { interruptAt: 2 });
  await assert.rejects(focus.run(), /Focus changed/);
  const stopped = enterKeys([[13], [13], []], { stopAt: 1 });
  await assert.rejects(stopped.run(), { name: "AbortError" });
  const stuck = enterKeys([[13]]);
  await assert.rejects(stuck.run(), /Release the shortcut/);
  assert.equal(stuck.elapsed(), 600);
});

test("pointer modes have bounded defaults even with malformed preferences", () => {
  for (const mode of [null, "", "off", "constructor", ["controller"], 999]) {
    assert.equal(pointerMode(mode, "win32"), "standard");
    assert.equal(pointerMode(mode, "linux"), "sensitive");
  }
  assert.equal(pointerMode("controller", "win32"), "controller");
});
test("adaptive mode preserves the pointer for implicit clicks and scrolling", () => {
  assert.equal(pointerMode(undefined), "adaptive");
  assert.equal(usesPointer({ action: "click", x: 0, y: 0 }), false);
  assert.equal(usesPointer({ action: "right_click" }), true);
  assert.equal(usesPointer({ action: "scroll", dy: 120 }), true);
  assert.equal(usesPointer({ action: "type" }), false);
  assert.equal(movedDuringAction("adaptive", point(0), point(17)), true);
});

test("adaptive bumps stay within 16 logical pixels of a fixed origin", () => {
  const moved = watchMovement(undefined);
  assert.equal(moved(point(0)), false);
  for (const p of [point(12), point(0), point(9, 12), point(16)]) {
    assert.equal(moved(p), false);
    assert.equal(movedDuringAction("adaptive", point(0), p), false);
  }
  assert.ok(moved(point(16, 1)));
  assert.ok(movedDuringAction("adaptive", point(0), point(16, 1)));
  const gradual = watchMovement("adaptive");
  for (let i = 0; i <= 16; i++) assert.equal(gradual(point(i)), false);
  assert.ok(gradual(point(17)));
});

test("action drift is relative to the target, including diagonal movement", () => {
  for (const [mode, limit] of [
    ["sensitive", 5],
    ["standard", 10],
    ["controller", 16],
  ]) {
    const target = point(-20, 80);
    for (let x = 0; x <= limit; x++)
      assert.equal(movedDuringAction(mode, target, point(x - 20, 80)), false);
    assert.equal(movedDuringAction(mode, target, point(limit - 20, 81)), true);
    assert.equal(movedDuringAction(mode, target, point(-20, 79 - limit)), true);
  }
});

test("standard tolerates seven pixels of stick drift, sensitive keeps the old thresholds", () => {
  for (const [mode, limit] of [
    ["standard", 10],
    ["sensitive", 6],
  ]) {
    const moved = watchMovement(mode);
    for (let i = 0; i <= limit; i++)
      assert.equal(moved(point(i), 45 * i), false);
    assert.equal(moved(point(limit + 1), 45 * (limit + 1)), true);
    assert.equal(watchMovement(mode)(point(300), 0), false);
  }
});

test("Controller tolerates slow drift while waiting but stops at the outer limit", () => {
  const moved = watchMovement("controller");
  for (let i = 0; i <= 64; i++) assert.equal(moved(point(i), 45 * i), false);
  assert.equal(moved(point(65), 45 * 65), true);
});

test("Controller still catches deliberate jumps and sustained movement", () => {
  const jump = watchMovement("controller");
  jump(point(0), 0);
  assert.equal(jump(point(17), 10000), true);

  const sustained = watchMovement("controller");
  sustained(point(0), 0);
  assert.equal(sustained(point(8), 45), false);
  assert.equal(sustained(point(16), 90), false);
  assert.equal(sustained(point(24), 135), true);

  const stalled = watchMovement("controller");
  stalled(point(0), 0);
  assert.equal(stalled(point(16), 10000), false);
  assert.equal(stalled(point(20), 10045), true);
});

test("Windows realigns tolerated drift in physical coordinates and fails closed on a miss", () => {
  const target = point(-500, 300);
  const screen = {
    dipToScreenPoint: ({ x, y }) => point(x * 2, y * 2),
    getCursorScreenPoint: () => target,
  };
  const moves = [];
  const move = (p) => moves.push(p);
  alignWindowsPointer(target, { ...target }, screen, move);
  assert.deepEqual(moves, []);
  alignWindowsPointer(target, point(-494, 300), screen, move);
  assert.deepEqual(moves, [point(-1000, 600)]);
  screen.getCursorScreenPoint = () => point(-493, 300);
  assert.throws(
    () => alignWindowsPointer(target, point(-494, 300), screen, move),
    /off target/,
  );
});

test("Windows retries transient stick drift once and requires an exact final cursor position", () => {
  const target = point(-500, 300);
  for (const [mode, offset, finalOffset, attempts, ok] of [
    ["controller", 1, 0, 2, true],
    ["controller", 16, 0, 2, true],
    ["controller", 16, 1, 2, false],
    ["controller", 17, 0, 1, false],
    ["standard", 10, 0, 2, true],
    ["standard", 11, 0, 1, false],
    ["sensitive", 6, 0, 1, false],
  ]) {
    const moves = [];
    const screen = {
      dipToScreenPoint: ({ x, y }) => point(2 * x, 2 * y),
      getCursorScreenPoint: () =>
        point(target.x + (moves.length === 1 ? offset : finalOffset), target.y),
    };
    const click = () =>
      alignWindowsPointer(
        target,
        point(-499, 300),
        screen,
        (p) => moves.push(p),
        mode,
      );
    if (ok) assert.doesNotThrow(click);
    else assert.throws(click, /off target/);
    assert.deepEqual(moves, Array(attempts).fill(point(-1000, 600)));
  }
});

const { releaseBar, pauseReason } = require("../app/input-guard");

test("release lingering Windows focus once and honor subsequent manual focus", () => {
  let focused = true;
  const calls = [];
  const bar = {
    focus: () => {},
    blur: () => calls.push("blur"),
    isFocused: () => focused,
    isVisible: () => true,
    hide: assert.fail,
    showInactive: assert.fail,
    setFocusable(value) {
      calls.push(value);
      if (!value) focused = false;
    },
  };
  const driver = {
    focus: (id) => calls.push(id),
    active: () => 42,
    typing: () => false,
  };
  releaseBar(bar, driver, 42, "win32");
  assert.deepEqual(calls, [42, "blur", false, "blur", true]);
  assert.equal(pauseReason(false, driver, bar), null);
  focused = true;
  assert.match(pauseReason(false, driver, bar), /right window/i);
  assert.equal(focused, true);
});

test("Windows trusts the window in front over a stale bar focus flag", () => {
  const { barFocused } = require("../app/input-guard");
  const handle = Buffer.alloc(8);
  handle.writeBigUInt64LE(7n);
  let front = 42n;
  const bar = {
    isFocused: () => true,
    getNativeWindowHandle: () => handle,
  };
  const driver = { active: () => front, typing: () => false };
  // Electron still says focused, but Windows has another window in front.
  assert.equal(barFocused(bar, driver, "win32"), false);
  // The bar really in front still holds the task.
  front = 7n;
  assert.equal(barFocused(bar, driver, "win32"), true);
  // No window in front: fall back to Electron's flag.
  front = null;
  assert.equal(barFocused(bar, driver, "win32"), true);
  // A handle that isn't a number: the same fallback, never a throw.
  front = "not-a-handle";
  assert.equal(barFocused(bar, driver, "win32"), true);
  // Other systems keep Electron's flag.
  front = 42n;
  assert.equal(barFocused(bar, driver, "linux"), true);
});

test("the window poll runs while the bar only seems focused", () => {
  const { watchActiveWindow } = require("../app/visibility");
  let seen = 0;
  const stop = watchActiveWindow(
    { isDestroyed: () => false, isFocused: () => true },
    () => seen++,
    5,
    () => false,
  );
  return new Promise((resolve) =>
    setTimeout(() => {
      stop();
      assert.ok(seen > 0);
      resolve();
    }, 40),
  );
});

test("successful blur or a hidden bar never forces a redisplay", () => {
  for (const focused of [true, false]) {
    releaseBar(
      {
        blur() {},
        isFocused: () => focused,
        isVisible: () => !focused,
        hide: assert.fail,
        showInactive: assert.fail,
      },
      {},
      null,
      "win32",
    );
  }
});

test("keyboard and pointer takeovers remain distinct from focus", () => {
  const bar = { isFocused: () => false };
  assert.match(pauseReason(false, { typing: () => true }, bar), /Keyboard/);
  assert.match(pauseReason(true, { typing: () => false }, bar), /Pointer/);
  assert.match(
    pauseReason(false, { typing: () => false, ownFocus: () => true }, bar),
    /right window/i,
  );
});

const { settlePointer } = require("../app/input-guard");
test("fractional DPI accepts the physical target even when DIP rounds differently", () => {
  const screen = {
    dipToScreenPoint: () => point(-625, 375),
    getCursorScreenPoint: () => point(-499, 300),
  };
  alignWindowsPointer(
    point(-500, 300),
    point(-499, 300),
    screen,
    assert.fail,
    "standard",
    () => point(-625, 375),
  );
  assert.throws(
    () =>
      alignWindowsPointer(
        point(-500, 300),
        point(-500, 300),
        screen,
        () => {},
        "standard",
        () => point(-624, 375),
      ),
    /off target/,
  );
});
test("read delayed cursor samples again and recheck cancellation before accepting", async () => {
  let ticks = 0,
    checks = 0;
  await settlePointer(
    point(10),
    () => point(ticks < 2 ? 9 : 10),
    () => checks++,
    () => ticks++,
    () => 0,
  );
  assert.equal(checks, 2);
  await assert.rejects(
    settlePointer(
      point(10),
      () => point(9),
      () => {
        throw Error("Cancelled");
      },
      () => {},
    ),
    /Cancelled/,
  );
  let time = 0;
  await assert.rejects(
    settlePointer(
      point(10),
      () => point(9),
      () => {},
      () => (time += 100),
      () => time,
    ),
    /timed out/,
  );
  assert.match(
    pauseReason(false, { mouseDown: () => true }, {}),
    /Mouse button/,
  );
});

test("Windows submission distinguishes the held Enter window from the eventual target", () => {
  const { releaseReason } = require("../app/input-guard");
  let focused = true,
    active = 42;
  const bar = { isDestroyed: () => false, isFocused: () => focused };
  const reason = () =>
    releaseReason(
      bar,
      { active: () => active },
      42,
      point(1),
      point(1),
      "standard",
      true,
    );
  assert.equal(reason(), false);
  for (active of [null, 43]) assert.match(reason(), /Focus changed/);
  active = 42;
  focused = false;
  assert.match(reason(), /Focus changed/);
  assert.equal(
    releaseReason(
      bar,
      { active: () => 42 },
      42,
      point(1),
      point(80),
      "standard",
      false,
    ),
    "Paused · Pointer moved",
  );
});

test("headset and reserved Windows states don't cancel review or conceal a real key", async () => {
  for (const vk of [
    0xad, 0xae, 0xaf, 0xb0, 0xb1, 0xb2, 0xb3, 0xb9, 0x0b, 0x88, 0xda,
  ]) {
    const held = (n) => (n === vk ? -32768 : 0);
    assert.equal(windowsTyping(held), false);
    await approvalKeys([[13, 16, 17, vk], [vk]]).run();
    await enterKeys([[13, vk], [vk]]).run();
    for (const key of [0x41, 0x1b, 0xa6, 0xdf, 0xe2, 0xe5, 0xe7]) {
      assert.equal(
        windowsTyping((n) => (n === key ? -32768 : held(n)), true),
        true,
      );
    }
  }
});

test("lone Windows modifiers may lift during thought but never pass through dispatch", async () => {
  const { settleModifiers, InputPause } = require("../app/input-guard");
  const ctrl = [17, 0xa2];
  const sample = (samples, opts) => keySamples(settleModifiers, samples, opts);
  const keys = sample([ctrl, ctrl, []]);
  const driver = { typing: (waiting) => windowsTyping(keys.held, waiting) };
  const bar = { isFocused: () => false };
  assert.equal(pauseReason(false, driver, bar, true), null);
  assert.match(pauseReason(false, driver, bar), /Keyboard/);
  await keys.run();
  assert.equal(keys.elapsed(), 24);
  assert.equal(pauseReason(false, driver, bar), null);
  for (const k of [1, 13, 16, 0x41, 0x1b, 0xe2]) {
    await assert.rejects(sample([ctrl, [...ctrl, k], []]).run(), InputPause);
  }
  await assert.rejects(
    sample([ctrl, ctrl, []], { interruptAt: 1 }).run(),
    /Focus/,
  );
  await assert.rejects(sample([ctrl, []], { stopAt: 1 }).run(), {
    name: "AbortError",
  });
  await assert.rejects(sample([ctrl]).run(), /Release/);
});

test("Ctrl+Shift+Enter accepts every release order, including aggregate VK jitter, once", async () => {
  for (const ctrl of [0xa2, 0xa3])
    for (const shift of [0xa0, 0xa1]) {
      const groups = [[13], [17, ctrl], [16, shift]];
      for (const first of groups)
        for (const second of groups) {
          if (first === second) continue;
          const third = groups.find((g) => g !== first && g !== second);
          const samples = [
            groups.flat(),
            [13, ctrl, shift],
            groups.flat(),
            [...second, ...third],
            third,
            [],
          ];
          const keys = approvalKeys(samples);
          await keys.run();
          assert.equal(keys.elapsed(), 60);
        }
      await assert.rejects(
        approvalKeys([groups.flat(), [ctrl, shift], [13, ctrl, shift]]).run(),
        /Keyboard/,
      );
      await assert.rejects(
        approvalKeys([
          groups.flat(),
          [ctrl, shift],
          [ctrl, shift, shift ^ 1],
        ]).run(),
        /Keyboard/,
      );
    }
});
test("an obsolete input pause and unrelated failures cannot interrupt another request", async () => {
  const { InputPause, guardInput } = require("../app/input-guard");
  const controller = new AbortController();
  let pauses = 0;
  const pause = () => pauses++;
  const fail = () => {
    throw new InputPause("Paused · Keyboard input detected");
  };
  await assert.rejects(guardInput(controller.signal, fail, pause), InputPause);
  await assert.rejects(
    guardInput(
      controller.signal,
      () => {
        throw Error("transport");
      },
      pause,
    ),
    /transport/,
  );
  await assert.rejects(
    guardInput(
      controller.signal,
      () => {
        controller.abort();
        fail();
      },
      pause,
    ),
    InputPause,
  );
  await assert.rejects(guardInput(controller.signal, fail, pause), {
    name: "AbortError",
  });
  assert.equal(pauses, 1);
});
