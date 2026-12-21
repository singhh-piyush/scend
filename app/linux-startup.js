function isGnomeWayland(env) {
  return Boolean(
    env.WAYLAND_DISPLAY &&
    !env.HYPRLAND_INSTANCE_SIGNATURE &&
    (env.XDG_CURRENT_DESKTOP || "").split(":").includes("GNOME"),
  );
}

function isKdeWayland(env) {
  return Boolean(
    env.WAYLAND_DISPLAY &&
    (env.XDG_CURRENT_DESKTOP || "").split(":").includes("KDE"),
  );
}

// Electron chooses Ozone before the main script runs. Switching after that
// point can leave Wayland surfaces with an X11 bitmap presenter.
function needsX11(env, args) {
  return Boolean(
    (env.HYPRLAND_INSTANCE_SIGNATURE ||
      isGnomeWayland(env) ||
      isKdeWayland(env)) &&
    !args.includes("--stop") &&
    !args.some(
      (arg) =>
        arg === "--ozone-platform" || arg.startsWith("--ozone-platform="),
    ),
  );
}

module.exports = { isGnomeWayland, isKdeWayland, needsX11 };
