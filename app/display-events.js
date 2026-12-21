// Call `changed` when a display is removed, added (optional) or really
// changes. Electron on native Wayland also sends "display-metrics-changed"
// with an empty list of changed metrics when a window opens, for example
// the approval panel. Nothing about the display changed, so those events
// must not stop the task that opened the window.
function watchDisplays(screen, changed, { added = false } = {}) {
  screen.on("display-metrics-changed", (_event, _display, metrics) => {
    if (Array.isArray(metrics) && metrics.length === 0) return;
    changed();
  });
  screen.on("display-removed", () => changed());
  if (added) screen.on("display-added", () => changed());
}

module.exports = { watchDisplays };
