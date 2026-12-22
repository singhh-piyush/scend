// The app window on a real Windows desktop: the title bar buttons over the
// panel, the red Auto mode marks, and a task gliding into the pill, at any
// display scale. Uses a temporary profile. Never sends input or calls a model.
//
//   node scripts/start.js scripts/check-app-window.js [scale]
//   e.g. 1.5 for a 150 % display
const { app, BrowserWindow, screen, systemPreferences } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { token } = require("../app/tokens");
const { keepAboveApps } = require("../app/visibility");

if (process.platform !== "win32") {
  console.log("The app window check needs Windows.");
  process.exit(0);
}
const scale = Number(
  process.argv.map((a) => a.replace("--scale=", "")).find((a) => +a >= 1) || 1,
);
app.commandLine.appendSwitch("force-device-scale-factor", String(scale));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-app-window-"));
app.setPath("userData", dir);
app.getPreferredSystemLanguages = () => ["en-US"];
fs.writeFileSync(
  path.join(dir, "preferences.json"),
  JSON.stringify({
    onboarded: true,
    provider: "ollama",
    models: { ollama: "qwen3-vl:2b-instruct" },
    reviewMode: "auto",
    theme: "dark",
    // Screen marks can then be captured here, as in a recording.
    captureBar: true,
  }),
);
// Hosted Windows turns animations off, which would skip the glide.
systemPreferences.getAnimationSettings = () => ({
  shouldRenderRichAnimation: true,
  scrollAnimationsEnabledBySystem: true,
  prefersReducedMotion: false,
});
// The cursor belongs to a helper process this check doesn't need.
const { Cua } = require("../app/cua");
Cua.prototype.connect = async () => new Map();
Cua.prototype.cursor = async () => {};
Cua.prototype.call = async () => {
  throw Error("No native tool may run here.");
};
setTimeout(() => {
  console.error("App window check timed out");
  process.exit(1);
}, 50000).unref();
const user32 = require("koffi").load("user32.dll");
const metric = user32.func("int GetSystemMetrics(int)");
// With a scale forced on the command line, Electron divides a display's bounds
// by it twice, but not its work area. A scale set in Windows has no such fault.
app.whenReady().then(() => {
  const fix = (display) => ({
    ...display,
    bounds: {
      x: 0,
      y: 0,
      width: Math.round(metric(0) / scale),
      height: Math.round(metric(1) / scale),
    },
  });
  for (const name of [
    "getPrimaryDisplay",
    "getDisplayMatching",
    "getDisplayNearestPoint",
  ]) {
    const real = screen[name].bind(screen);
    screen[name] = (...args) => fix(real(...args));
  }
  const all = screen.getAllDisplays.bind(screen);
  screen.getAllDisplays = () => all().map(fix);
});
require("../app/main");

const page = (name) =>
  BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith(name + ".html"),
  );
async function until(what, test) {
  for (let i = 0; i < 200; i++) {
    const value = await test();
    if (value) return value;
    await wait(25);
  }
  throw Error("Timed out waiting for " + what);
}
const run = (win, code) => win.webContents.executeJavaScript(code);
const hex = (name, theme) =>
  token(name, theme)
    .match(/[0-9a-f]{2}/gi)
    .map((v) => parseInt(v, 16));
const near = (a, b, by = 10) => a.every((v, i) => Math.abs(v - b[i]) <= by);
const lum = ([r, g, b]) => (r + g + b) / 3;

const windowRect = user32.func("int GetWindowRect(uintptr_t, void *)");
const handle = (win) => win.getNativeWindowHandle().readBigUInt64LE();
// Where Windows itself says a window is, in physical pixels.
function physical(win) {
  const r = Buffer.alloc(16);
  assert(windowRect(handle(win), r), "No window position");
  const [x, y, right, bottom] = [0, 4, 8, 12].map((i) => r.readInt32LE(i));
  return { x, y, width: right - x, height: bottom - y };
}

// The display in physical pixels, as a person sees it.
const capture = require("../app/window-free-capture").create();
function look() {
  const image = capture.grab(
    { x: 0, y: 0, width: metric(0), height: metric(1) },
    [],
  );
  assert(image, "No picture of the screen");
  const { width, height, data } = image;
  return {
    width,
    height,
    at(x, y) {
      const i = (Math.round(y) * width + Math.round(x)) * 4;
      return [data[i + 2], data[i + 1], data[i]];
    },
  };
}
// Top-level windows, front to back.
const top = user32.func("uintptr_t GetTopWindow(void *)");
const next = user32.func("uintptr_t GetWindow(uintptr_t, uint32_t)");
function front(...wins) {
  const ids = wins.map(handle);
  const order = [];
  for (let h = top(null); h && order.length < 5000; h = next(h, 2)) {
    const i = ids.indexOf(BigInt(h));
    if (i >= 0) order.push(i);
  }
  return order;
}

async function titleBar(desktop, theme) {
  const strip = await run(
    desktop,
    `(() => {
      const r = navigator.windowControlsOverlay.getTitlebarAreaRect();
      const p = $("pane").getBoundingClientRect();
      return { left: r.right, height: r.height, top: p.top, right: p.right };
    })()`,
  );
  const window = desktop.getContentBounds();
  const shot = look();
  const at = (x, y) => shot.at((window.x + x) * scale, (window.y + y) * scale);
  const panel = hex("desktop", theme);
  // The panel's own colour runs under the buttons, between their symbols.
  for (const x of [strip.left + 4, strip.right - 6])
    for (const y of [strip.top + 4, strip.height - 4])
      assert(near(at(x, y), panel), theme + " strip " + [x, y, at(x, y)]);
  // The ground shows above it, as beside the rest of the panel.
  const edge = at(strip.left + 20, 3);
  assert(near(edge, hex("desktop-ground", theme)), theme + " edge " + edge);
  // All three symbols are there and stand out.
  const width = (window.width - strip.left) / 3;
  // Where symbols were found, to read in the log when one is missing.
  const marks = [];
  for (let x = strip.left * scale; x < window.width * scale; x++)
    for (let y = 3 * scale; y < strip.height * scale; y++)
      if (Math.abs(lum(at(x / scale, y / scale)) - lum(panel)) > 90) {
        marks.push(Math.round(x));
        break;
      }
  const seen = JSON.stringify({
    window,
    strip,
    screen: [shot.width, shot.height],
    marks,
  });
  for (let i = 0; i < 3; i++) {
    let most = 0;
    for (let x = 0; x < width * scale; x++)
      for (let y = strip.top + 2; y < strip.height - 2; y += 1 / scale)
        most = Math.max(
          most,
          Math.abs(lum(at(strip.left + i * width + x / scale, y)) - lum(panel)),
        );
    assert(most > 90, `${theme} button ${i} contrast ${most} ${seen}`);
  }
}

app
  .whenReady()
  .then(async () => {
    const [bar, desktop, overlay] = await until("the windows", () => {
      const all = ["bar", "desktop", "overlay"].map(page);
      return all.every(Boolean) && all[1].isVisible() && all;
    });
    assert.equal(screen.getPrimaryDisplay().scaleFactor, scale);
    desktop.setContentProtection(false);
    const { bounds, workArea } = screen.getPrimaryDisplay();
    console.log(
      JSON.stringify({
        scale,
        monitor: [metric(0), metric(1)],
        bounds,
        workArea,
        app: [desktop.getBounds(), physical(desktop)],
        overlay: [overlay.getBounds(), physical(overlay)],
      }),
    );
    // A plain white screen behind Scend.
    const back = new BrowserWindow({
      ...screen.getPrimaryDisplay().bounds,
      frame: false,
      focusable: false,
      skipTaskbar: true,
      backgroundColor: token("bg", "light"),
    });
    await back.loadURL("data:text/html,<title>Test</title>");
    desktop.show();
    desktop.moveTop();
    desktop.focus();
    await until("Home", () => run(desktop, '!$("home").hidden && !!prefs'));

    // Auto mode is red wherever approvals show.
    for (const theme of ["dark", "light"]) {
      await run(
        desktop,
        `goTo("Appearance").then(() => { $("theme").value = "${theme}"; return $("theme").onchange(); })`,
      );
      await run(desktop, 'goTo("Access")');
      await wait(700);
      const red = "rgb(" + hex("quit", theme).join(", ") + ")";
      const marks = await run(
        desktop,
        `[
          getComputedStyle($("reviewMode")).color,
          getComputedStyle($("autoHint")).color,
          getComputedStyle($("tabAccess").querySelector(".riskMark svg")).stroke,
          getComputedStyle($("homeReview")).color,
          $("autoHint").offsetHeight > 0,
          $("homeReview").textContent,
        ]`,
      );
      assert.deepEqual(marks, [red, red, red, red, true, "Auto mode"], theme);
      await titleBar(desktop, theme);
    }
    console.log("Window buttons and red Auto mode marks passed at", scale);

    await run(desktop, "refreshActivity(true).then(home)");
    const send = (text) =>
      run(
        desktop,
        `$("task").value = ${JSON.stringify(text)}; $("ask").requestSubmit()`,
      );
    // The window that holds replies, built the way the app builds it. Real
    // replies need a model.
    const reply = new BrowserWindow({
      ...screen.getPrimaryDisplay().bounds,
      frame: false,
      transparent: true,
      resizable: false,
      hasShadow: false,
      show: false,
      focusable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
    });
    keepAboveApps(reply);
    reply.setIgnoreMouseEvents(true);
    await reply.loadURL("data:text/html,<title>Reply</title>");
    reply.showInactive();
    desktop.focus();
    await wait(400);
    // Hold the box at its start, and note what covers the app as it hides.
    await run(overlay, "glide.ms = 1e7");
    const ask = await run(
      desktop,
      `(({ x, y, width }) => ({
        x, y, width, radius: parseFloat(getComputedStyle($("ask")).borderRadius),
      }))($("ask").getBoundingClientRect())`,
    );
    const from = desktop.getContentBounds();
    let covered;
    desktop.once("hide", () => {
      covered = overlay.isVisible();
    });
    await send("visit https://example.com/");
    await until("the app to hide", () => !desktop.isVisible());
    assert(covered, "The box is on screen before the app hides");
    await until("the pill", () => bar.isVisible());
    assert.deepEqual(
      front(bar, overlay, reply),
      [0, 1, 2],
      "The pill, then the box, then the last reply",
    );
    // The app's picture has faded. The box is exactly where it was typed.
    await wait(420);
    const shot = look();
    const y = (from.y + ask.y + 8) * scale;
    const middle = (from.x + ask.x + ask.width / 2) * scale;
    const ink = (x) => lum(shot.at(x, y)) > 250;
    let left = middle,
      right = middle;
    // The task text and button are lower and higher than this line.
    const box = hex("desktop", "light");
    assert(near(shot.at(middle, y), box), "Box " + shot.at(middle, y));
    while (left > 0 && ink(left)) left--;
    while (right < shot.width - 1 && ink(right)) right++;
    // How far the rounded corner is in from the side, 8 px down.
    const r = Math.max(8, ask.radius);
    const inset = r - Math.sqrt(r * r - (r - 8) ** 2);
    const expected = [
      (from.x + ask.x + inset) * scale,
      (from.x + ask.x + ask.width - inset) * scale,
    ];
    console.log("Box edges", [left, right], "typed at", expected);
    assert(Math.abs(left - expected[0]) <= 2 * scale, "Left edge");
    assert(Math.abs(right - expected[1]) <= 2 * scale, "Right edge");
    // Then it is gone and only the pill is left.
    await until("the landing", () =>
      run(overlay, '!document.getElementById("glide")'),
    );
    assert.equal(await run(bar, 'bar.classList.contains("gliding")'), false);
    console.log("The glide starts in place, in front, and lands at", scale);
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
