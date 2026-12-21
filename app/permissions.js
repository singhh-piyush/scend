const { accessSync, constants } = require("node:fs");
const path = require("node:path");
function available(file) {
  return (process.env.PATH || "").split(path.delimiter).some((dir) => {
    if (!dir) return false;
    try {
      accessSync(path.join(dir, file), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}
function permissions(
  platform,
  system,
  hypr,
  env = process.env,
  has = available,
  gnome = false,
) {
  if (platform === "win32") {
    const mic = system?.getMediaAccessStatus?.("microphone");
    return {
      input: "test",
      screen: "test",
      mic:
        mic === "denied"
          ? "settings"
          : mic === "restricted"
            ? "restricted"
            : "test",
      detail: "Not in apps running as administrator.",
    };
  }
  if (gnome) {
    const python = has("python3");
    return {
      input: python ? "test" : "help",
      screen: python ? "test" : "help",
      mic: "test",
      detail: python
        ? "Choose a display and turn on “Allow Remote Interaction”."
        : "Install python3 and recheck.",
      screenDetail: "Uses the same permission as desktop control.",
    };
  }
  const missing = (hypr ? ["hyprctl"] : []).filter((bin) => !has(bin));
  const unsupported = env.WAYLAND_DISPLAY && !hypr;
  const noDisplay = !hypr && !env.DISPLAY && !unsupported;
  return {
    input: unsupported || noDisplay || missing.length ? "help" : "test",
    screen:
      unsupported || noDisplay || (hypr && !has("grim")) ? "help" : "test",
    mic: "test",
    detail: unsupported
      ? "Desktop control is unavailable in this session."
      : noDisplay
        ? "Scend needs an active desktop session."
        : missing.length
          ? "Install " + missing.join(", ") + " and recheck."
          : hypr
            ? "Use one active display."
            : "X11 input via Cua Driver.",
    screenDetail: unsupported
      ? "Screen sharing is unavailable in this Wayland session."
      : noDisplay
        ? "Scend needs an active desktop session."
        : hypr && !has("grim")
          ? "Install grim to capture your display."
          : null,
  };
}
module.exports = { permissions };
