const { app, BrowserWindow, screen, systemPreferences } = require("electron");
const path = require("node:path");
const { token } = require("./tokens");

const { ease } = require("./bar-motion");

// The taskbar window has its own lifetime. Closing it must never tear down
// the bar (which owns the voice and display streams) or an active review.
function desktopWindow(theme) {
  let win,
    ready = false,
    pending,
    quitting = false,
    fade,
    opacity = 1;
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
  function open(view = "resume", draft) {
    pending = { view, draft };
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
    // Where the page is on screen, and a picture of it (JPEG).
    frame() {
      const { x, y, width, height } = win.getContentBounds();
      return { x, y, width, height, zoom: win.webContents.getZoomFactor() };
    },
    async picture() {
      const image = await win.webContents.capturePage();
      return "data:image/jpeg;base64," + image.toJPEG(88).toString("base64");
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
