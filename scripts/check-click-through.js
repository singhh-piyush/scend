// The redesigned bar is one fixed, mostly transparent window. Its empty area
// must pass clicks to whatever is underneath, while the pill itself still gets
// hover and clicks. This checks both with real input:
//
//   Windows: setIgnoreMouseEvents(true, { forward: true }), switched off while
//            the pointer is over the pill.
//   Linux:   an X input region that covers only the pill (X11 and XWayland).
//            Electron's `forward` option does nothing on Linux.
//
// Automatic (CI): node scripts/start.js scripts/check-click-through.js
//   Sends real clicks with SendInput (Windows) or XTEST (X11).
// Manual: run with --manual. You click; the verdict is shown and written to
//   click-through-result.txt next to the executable.
const { app, BrowserWindow, screen } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");

const manual = process.argv.includes("--manual");
const windows = process.platform === "win32";
app.setPath(
  "userData",
  fs.mkdtempSync(path.join(os.tmpdir(), "scend-click-through-")),
);

// Window layout, in DIPs. The overlay sits on top of the target window.
// Instructions use the left column of the target; the overlay covers the right.
const target = { x: 40, y: 40, width: 1000, height: 680 };
const overlay = { x: 440, y: 140, width: 560, height: 340 };
const pill = { x: 120, y: 40, width: 320, height: 34 };
const box = { x: 40, y: 150, width: 480, height: 150 }; // a transparent area
const at = (rect, dx, dy) => ({
  x: overlay.x + rect.x + dx,
  y: overlay.y + rect.y + dy,
});

const events = [];
function record(source, message) {
  const [kind, x, y, element] = message.split(" ");
  if (!["mousedown", "enter", "leave"].includes(kind)) return;
  events.push({ source, kind, x: +x, y: +y, element });
  if (manual) report();
}

function xid(win) {
  const handle = win.getNativeWindowHandle();
  return handle.length === 4
    ? handle.readUInt32LE(0)
    : Number(handle.readBigUInt64LE(0));
}

// Xvfb in CI has no window manager, so a click raises the window underneath
// above the always-on-top overlay, and Electron's moveTop() asks a window
// manager that isn't there. Raise it directly. On a desktop this is a no-op.
function raiseX(win) {
  const koffi = require("koffi");
  const X11 = koffi.load("libX11.so.6");
  const display = X11.func("void *XOpenDisplay(const char *)")(null);
  if (!display) throw Error("Cannot open the X display.");
  X11.func("int XRaiseWindow(void *, unsigned long)")(display, xid(win));
  X11.func("int XFlush(void *)")(display);
  X11.func("int XCloseDisplay(void *)")(display);
}

// Native input region on X11/XWayland: the module the bar uses.
let region;
function inputRegion(win, rects) {
  region ??= require("../app/x-input-region").xInputRegion();
  if (!region) throw Error("Cannot open the X display.");
  const scale = screen.getDisplayMatching(win.getBounds()).scaleFactor;
  region.set(win.getNativeWindowHandle(), rects, scale);
}

// Real pointer input. Points are in DIPs.
function injector() {
  const koffi = require("koffi");
  if (windows) {
    const user32 = koffi.load("user32.dll");
    const point = koffi.struct("TestPoint", { x: "long", y: "long" });
    const windowAt = user32.func("WindowFromPoint", "void *", [point]);
    const ancestor = user32.func("void *GetAncestor(void *, unsigned int)");
    const MOUSEINPUT = koffi.struct("MOUSEINPUT", {
      dx: "long",
      dy: "long",
      mouseData: "uint32",
      dwFlags: "uint32",
      time: "uint32",
      dwExtraInfo: "uintptr",
    });
    const INPUT = koffi.struct("INPUT", { type: "uint32", mi: MOUSEINPUT });
    const send = user32.func(
      "uint32 __stdcall SendInput(uint32, INPUT *, int)",
    );
    const input = (flags, p) => {
      const { x, y } = screen.dipToScreenPoint(p);
      const { width, height } = screen.getPrimaryDisplay().size;
      const scale = screen.getPrimaryDisplay().scaleFactor;
      const dx = Math.round(((x + 0.5) * 65536) / (width * scale));
      const dy = Math.round(((y + 0.5) * 65536) / (height * scale));
      const sent = send(
        1,
        [{ type: 0, mi: { dx, dy, mouseData: 0, dwFlags: flags, time: 0 } }],
        koffi.sizeof(INPUT),
      );
      if (sent !== 1) throw Error("SendInput was blocked.");
    };
    const MOVE = 0x0001,
      ABSOLUTE = 0x8000,
      DOWN = 0x0002,
      UP = 0x0004;
    return {
      move: (p) => input(MOVE | ABSOLUTE, p),
      click: (p) => {
        // A live run may share a desktop. Only click our two test windows.
        const target = windowAt(screen.dipToScreenPoint(p));
        const root = target && ancestor(target, 2);
        if (
          ![win.target, win.overlay].some(
            (w) =>
              !w.isDestroyed() &&
              w.getNativeWindowHandle().readBigUInt64LE() === root,
          )
        )
          throw Error("Click-through test window covered");
        input(MOVE | ABSOLUTE | DOWN, p);
        input(MOVE | ABSOLUTE | UP, p);
      },
    };
  }
  const X11 = koffi.load("libX11.so.6");
  const Xtst = koffi.load("libXtst.so.6");
  const display = X11.func("void *XOpenDisplay(const char *)")(null);
  if (!display) throw Error("Cannot open the X display.");
  const flush = X11.func("int XFlush(void *)");
  const motion = Xtst.func(
    "int XTestFakeMotionEvent(void *, int, int, int, unsigned long)",
  );
  const button = Xtst.func(
    "int XTestFakeButtonEvent(void *, unsigned int, int, unsigned long)",
  );
  const physical = (p) => {
    const scale = screen.getDisplayNearestPoint(p).scaleFactor;
    return [Math.round(p.x * scale), Math.round(p.y * scale)];
  };
  return {
    move: (p) => {
      motion(display, -1, ...physical(p), 0);
      flush(display);
    },
    click: (p) => {
      motion(display, -1, ...physical(p), 0);
      button(display, 1, 1, 0);
      button(display, 1, 0, 0);
      flush(display);
    },
  };
}

const page = (body, script) =>
  "data:text/html;charset=utf-8," +
  encodeURIComponent(
    `<!doctype html><meta charset="utf-8"><body style="margin:0;font:15px system-ui,sans-serif">${body}<script>${script}</script>`,
  );
let report = () => {};
const win = {};

function listen(w, source) {
  w.webContents.on("console-message", (event) => record(source, event.message));
}

async function open() {
  win.target = new BrowserWindow({
    ...target,
    title: "Click-through test: window underneath",
    backgroundColor: "#3a3f4a",
    autoHideMenuBar: true,
  });
  listen(win.target, "target");
  await win.target.loadURL(
    page(
      `<div style="padding:24px;width:340px;color:#eee;line-height:1.6">
        <h2 style="margin:0 0 8px">Window underneath</h2>
        <div id="steps"></div><pre id="out" style="white-space:pre-wrap;font:inherit;font-size:13px"></pre>
      </div>`,
      `addEventListener("mousedown", e => console.log("mousedown", e.screenX, e.screenY, "target"));`,
    ),
  );
  win.overlay = new BrowserWindow({
    ...overlay,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
  });
  listen(win.overlay, "overlay");
  await win.overlay.loadURL(
    page(
      `<div id="box" style="position:absolute;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;box-sizing:border-box;border:2px dashed #fafafa;border-radius:16px;color:#fafafa;display:flex;align-items:center;justify-content:center;text-shadow:0 1px 2px #000">Click inside this box</div>
       <div id="pill" style="position:absolute;left:${pill.x}px;top:${pill.y}px;width:${pill.width}px;height:${pill.height}px;box-sizing:border-box;border-radius:17px;background:#0e0e0e;border:1px solid #262626;box-shadow:0 24px 60px -20px #000c;color:#fafafa;display:flex;align-items:center;justify-content:center;transition:background-color .2s">Hover me, then click me</div>`,
      `const pill = document.getElementById("pill");
       addEventListener("mousedown", e => console.log("mousedown", e.screenX, e.screenY, e.target.id || "background"));
       pill.onmouseenter = () => { pill.style.background = "#fafafa"; pill.style.color = "#000"; console.log("enter 0 0 pill"); };
       pill.onmouseleave = () => { pill.style.background = "#0e0e0e"; pill.style.color = "#fafafa"; console.log("leave 0 0 pill"); };`,
    ),
  );
  if (windows) {
    const { BarHit } = require("../app/bar-hit");
    const hit = new BarHit(win.overlay, { screen, method: "pointer" });
    hit.update([pill], 17);
  }
  win.overlay.showInactive();
  // Set the region after the window is shown: mapping can reset X shapes.
  if (!windows) {
    await new Promise((done) => setTimeout(done, 300));
    inputRegion(win.overlay, [pill]);
  }
}

function verdict() {
  const inBox = (e) => {
    const local = { x: e.x - overlay.x, y: e.y - overlay.y };
    return (
      local.x >= box.x &&
      local.x <= box.x + box.width &&
      local.y >= box.y &&
      local.y <= box.y + box.height
    );
  };
  const through = events.filter(
    (e) => e.source === "target" && e.kind === "mousedown" && inBox(e),
  ).length;
  const caught = events.filter(
    (e) =>
      e.source === "overlay" && e.kind === "mousedown" && e.element !== "pill",
  ).length;
  const hovered = events.some((e) => e.kind === "enter");
  const pillClicks = events.filter(
    (e) => e.kind === "mousedown" && e.element === "pill",
  ).length;
  const checks = [
    ["Clicks in the box reach the window underneath", through >= 2],
    ["The transparent area never catches a click", caught === 0],
    ["Hovering the pill is noticed", hovered],
    ["Clicking the pill reaches the pill", pillClicks >= 1],
  ];
  return { checks, pass: checks.every(([, ok]) => ok) };
}

function summary() {
  const { checks, pass } = verdict();
  const displays = screen
    .getAllDisplays()
    .map((d) => `${d.size.width}x${d.size.height} @${d.scaleFactor}x`)
    .join(", ");
  return [
    `Click-through test: ${pass ? "PASS" : "FAIL"}`,
    ...checks.map(([name, ok]) => `${ok ? "ok  " : "FAIL"} ${name}`),
    "",
    `${os.type()} ${os.release()} · Electron ${process.versions.electron}`,
    `Displays: ${displays}`,
    "",
    "Events:",
    ...events.map((e) => `${e.source} ${e.kind} ${e.element} ${e.x},${e.y}`),
  ].join("\n");
}

async function automatic() {
  const raw = injector();
  const raise = () => {
    if (!windows) raiseX(win.overlay);
  };
  const input = {
    move: (p) => {
      raise();
      raw.move(p);
    },
    click: (p) => {
      raise();
      raw.click(p);
    },
  };
  const boxPoint = at(box, box.width / 2, box.height / 2);
  const pillPoint = at(pill, pill.width / 2, pill.height / 2);
  await wait(800);
  input.move(at(box, 20, 20));
  await wait(300);
  input.click(boxPoint);
  await wait(500);
  // Approach the pill gradually so hover tracking sees the entry.
  for (const step of [0.8, 0.6, 0.4, 0.2, 0]) {
    input.move({ x: pillPoint.x, y: pillPoint.y + step * 100 });
    await wait(80);
  }
  await wait(400);
  input.click(pillPoint);
  await wait(500);
  for (const step of [0.2, 0.5, 1]) {
    input.move({ x: boxPoint.x, y: pillPoint.y + step * 120 });
    await wait(80);
  }
  await wait(400);
  input.click({ x: boxPoint.x + 40, y: boxPoint.y + 20 });
  await wait(600);
  const text = summary();
  console.log(text);
  app.exit(verdict().pass ? 0 : 1);
}

function interactive() {
  const steps = [
    "1. Click inside the dashed box. The click should land here, on this window.",
    "2. Hover the pill. It should turn white.",
    "3. Click the pill.",
    "4. Click inside the dashed box again.",
    "Then close this window. The result is saved next to the program.",
  ];
  const out = path.join(
    app.isPackaged ? path.dirname(process.execPath) : os.tmpdir(),
    "click-through-result.txt",
  );
  const show = () => {
    const text = summary();
    fs.writeFileSync(out, text + "\n");
    win.target?.webContents.executeJavaScript(
      `document.getElementById("steps").textContent = ${JSON.stringify(steps.join("\n"))};
       document.getElementById("steps").style.whiteSpace = "pre-wrap";
       document.getElementById("out").textContent = ${JSON.stringify(text + "\n\nSaved to " + out)};`,
    );
  };
  report = show;
  show();
  win.target.on("closed", () => app.quit());
}

app
  .whenReady()
  .then(open)
  .then(() => (manual ? interactive() : automatic()))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
