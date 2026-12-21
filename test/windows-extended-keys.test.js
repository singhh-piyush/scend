const { test } = require("node:test");
const assert = require("node:assert/strict");

// Load the Windows driver against a recording user32.dll. Each test file runs
// in its own process, so the platform override stays here.
Object.defineProperty(process, "platform", { value: "win32" });

let obstruction;
let stack = [];
const raised = [],
  dwm = [];
const user32 = {
  func: (signature) =>
    signature.includes("GetWindow(")
      ? (win, direction) => {
          assert.equal(direction, 3);
          return stack[Number(win) - 1]?.handle;
        }
      : signature.includes("GetWindowThreadProcessId")
        ? (win, pid) => {
            pid[0] = stack[Number(win) - 2].pid;
            return 1;
          }
        : signature.includes("GetWindowRect")
          ? (_, buffer) => {
              buffer.writeInt32LE(-400, 0);
              buffer.writeInt32LE(300, 12);
              return 1;
            }
          : signature.includes("GetAncestor")
            ? (win, mode) => (mode === 2 ? win : null)
            : signature.includes("WindowFromPoint")
              ? (p) => (obstruction?.(p) ? 2n : 1n)
              : signature.includes("SetWindowPos")
                ? (...args) => raised.push(args)
                : signature.includes("DwmSetWindowAttribute")
                  ? (...args) => (dwm.push(args), 0)
                  : () => 1,
};
const koffi = require.resolve("koffi");
require.cache[koffi] = {
  id: koffi,
  filename: koffi,
  loaded: true,
  exports: { load: () => user32, struct: (fields) => fields },
};
const driver = require("../app/native");
test("cards must be above the bar, overlays and the separate driver cursor", () => {
  const other = process.pid + 1,
    cursor = process.pid + 2;
  stack = [{ handle: 2n, pid: other }];
  assert.equal(driver.aboveOverlays(1n, cursor), true);
  for (const pid of [process.pid, cursor]) {
    stack[1] = { handle: 3n, pid };
    assert.equal(driver.aboveOverlays(1n, cursor), false);
  }
});
test("The Windows guard has no input injection methods", () => {
  for (const method of ["move", "click", "press", "type", "scroll"])
    assert(!Object.hasOwn(driver, method));
});
test("Windows checks approval visibility at the preview and buttons and raises without focus", () => {
  assert.equal(driver.reviewExposed(1n), true);
  for (const block of [
    (p) => p.y < 80,
    (p) => p.y > 100 && p.y < 200,
    (p) => p.y > 250 && p.x < -300,
    (p) => p.y > 250 && p.x > -100,
  ]) {
    obstruction = block;
    assert.equal(driver.reviewExposed(1n), false);
  }
  obstruction = null;
  assert.equal(driver.raiseReview(1n), true);
  assert.deepEqual(raised, [[1n, -1, 0, 0, 0, 0, 0x213]]);
});
test("the approval window opts out of the system open and close fade", () => {
  assert.equal(driver.noTransitions(7n), true);
  // DWMWA_TRANSITIONS_FORCEDISABLED, TRUE, sizeof(BOOL)
  assert.deepEqual(dwm, [[7n, 3, [1], 4]]);
});
