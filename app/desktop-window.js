const { app, BrowserWindow, screen, systemPreferences } = require("electron");
const path = require("node:path");
const { token } = require("./tokens");
const { ease } = require("./ease");

// The taskbar window has its own lifetime. Closing it must never tear down
// the bar (which owns the voice and display streams) or an active review.
function desktopWindow(theme) {
  let win,
    ready = false,
    pending,
    quitting = false,
    fade,
    opacity = 1,
    clicked;
  const windows = process.platform === "win32";
  const ground = () => token("desktop-ground", theme());
  // The window buttons sit on the panel, so their strip stays clear.
  const colors = () => ({
    color: "rgba(0, 0, 0, 0)",
    symbolColor: token("fg", theme()),
    height: 40,
  });
  function updateTheme() {
    if (!win) return;
    win.setBackgroundColor(ground());
    if (windows) win.setTitleBarOverlay(colors());
  }
  function send(name, value) {
    if (ready && win && !win.isDestroyed())
      win.webContents.send("desktop", name, value);
  }
  function reducedMotion() {
    const settings = systemPreferences.getAnimationSettings();
    return settings.prefersReducedMotion || !settings.shouldRenderRichAnimation;
  }
  function animate(target) {
    clearInterval(fade);
    function finish() {
      clearInterval(fade);
      if (!target) win.hide();
      if (windows) win.setOpacity((opacity = 1));
    }
    if (!windows || reducedMotion() || target === opacity) return finish();
    const start = performance.now(),
      initial = opacity;
    fade = setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / (target ? 200 : 140));
      if (t === 1) return finish();
      // Match the content curve on entry and play its reverse on exit.
      const progress = target ? ease(t) : 1 - ease(1 - t);
      win.setOpacity((opacity = initial + (target - initial) * progress));
    }, 16);
  }
  function hide(immediate = false) {
    pending = null;
    if (!win) return;
    if (!immediate && win.isVisible() && !win.isMinimized()) return animate(0);
    clearInterval(fade);
    win.hide();
    if (windows) win.setOpacity((opacity = 1));
  }
  function present() {
    if (!ready || !pending || quitting) return;
    send("view", pending);
    pending = null;
    if (win.isMinimized()) win.restore();
    if (windows && !win.isVisible() && !reducedMotion())
      win.setOpacity((opacity = 0));
    win.show();
    win.focus();
    animate(1);
  }
  function open(view = "resume") {
    pending = { view };
    if (win) return present();
    const { width, height } = screen.getPrimaryDisplay().workArea;
    win = new BrowserWindow({
      title: "Scend",
      width: Math.min(980, width),
      height: Math.min(640, height),
      minWidth: 330,
      minHeight: 360,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: ground(),
      ...(windows
        ? {
            titleBarStyle: "hidden",
            titleBarOverlay: colors(),
            roundedCorners: true,
          }
        : {}),
      webPreferences: {
        preload: path.join(__dirname, "desktop-preload.js"),
        sandbox: true,
        contextIsolation: true,
      },
    });
    win.setMenu(null);
    if (windows) win.setContentProtection(true);
    // WM_MOUSEACTIVATE: the person clicked on Home while it wasn't in front.
    if (windows) win.hookWindowMessage(0x0021, () => clicked?.());
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.on("close", (e) => {
      if (quitting) return;
      e.preventDefault();
      hide();
    });
    win.on("closed", () => {
      clearInterval(fade);
      win = null;
      ready = false;
    });
    win.webContents.on("render-process-gone", () => {
      ready = false;
      if (!quitting) {
        if (win.isVisible()) pending = { view: "resume" };
        win.reload();
      }
    });
    win.loadFile(path.join(__dirname, "desktop.html"));
  }
  app.on("before-quit", () => {
    quitting = true;
    clearInterval(fade);
  });
  return {
    open,
    hide,
    send,
    updateTheme,
    reducedMotion,
    // Close the normal way, and say when the window is gone.
    leave() {
      if (!win?.isVisible() || win.isMinimized()) {
        hide(true);
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        win.once("hide", resolve);
        setTimeout(resolve, 400);
        hide();
      });
    },
    loaded() {
      ready = true;
      present();
    },
    owns(event) {
      return (
        !!win &&
        !win.isDestroyed() &&
        event.sender === win.webContents &&
        event.senderFrame === win.webContents.mainFrame
      );
    },
    onClick(callback) {
      clicked = callback;
    },
    focused() {
      return !!win?.isFocused();
    },
    handle() {
      return windows && win
        ? win.getNativeWindowHandle().readBigUInt64LE()
        : null;
    },
  };
}
module.exports = { desktopWindow };
