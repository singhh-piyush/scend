const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { watchDisplays } = require("../app/display-events");

const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };

function watch(options) {
  const screen = new EventEmitter();
  let calls = 0;
  watchDisplays(screen, () => calls++, options);
  return { screen, calls: () => calls };
}

test("an empty list of changed metrics is not a display change", () => {
  // Electron on native Wayland sends this when a window opens.
  const { screen, calls } = watch();
  screen.emit("display-metrics-changed", {}, display, []);
  assert.equal(calls(), 0);
});

test("a real metrics change is a display change", () => {
  const { screen, calls } = watch();
  for (const metric of ["bounds", "workArea", "scaleFactor", "rotation"])
    screen.emit("display-metrics-changed", {}, display, [metric]);
  assert.equal(calls(), 4);
});

test("a metrics event without a list still counts as a change", () => {
  const { screen, calls } = watch();
  screen.emit("display-metrics-changed", {}, display);
  assert.equal(calls(), 1);
});

test("a removed display is a change, an added one only when asked", () => {
  const plain = watch();
  plain.screen.emit("display-removed", {}, display);
  plain.screen.emit("display-added", {}, display);
  assert.equal(plain.calls(), 1);

  const withAdded = watch({ added: true });
  withAdded.screen.emit("display-removed", {}, display);
  withAdded.screen.emit("display-added", {}, display);
  assert.equal(withAdded.calls(), 2);
});
