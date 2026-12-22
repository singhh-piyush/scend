// The agent cursor in its own window: what pacing it adds to a click, whether
// the ripple shows when the arrow lands, and whether clicks pass through the
// ripple's window. Sends real clicks, so run it only on a private display.
//   node scripts/start.js scripts/check-cursor.js [output-folder]
const { app, BrowserWindow, desktopCapturer, screen } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { Cua, landsAfter } = require("../app/cua");
const { nativeStep } = require("../app/cua-actions");
const { ClickRipple } = require("../app/click-ripple");

// Hosted Windows turns animations off.
app.commandLine.appendSwitch("force-prefers-no-reduced-motion");
const rounds = 24;
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

async function run() {
  assert(
    process.env.GITHUB_ACTIONS === "true" ||
      /xvfb-run/.test(process.env.XAUTHORITY || ""),
    "This sends real clicks. Run it on a private display.",
  );
  const { bounds } = screen.getPrimaryDisplay();
  const page = new BrowserWindow({
    ...bounds,
    frame: false,
    backgroundColor: "white",
  });
  await page.loadURL(
    "data:text/html,<body style='background:white'><script>window.clicks=0;onclick=()=>clicks++</script>",
  );
  page.show();
  page.focus();
  const win = new BrowserWindow({
    ...ClickRipple.size,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    focusable: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, "../app/preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  await win.loadFile(path.join(__dirname, "../app/click-ripple.html"));
  const ripple = new ClickRipple(win);
  const cua = new Cua(
    path.join(__dirname, "../vendor", process.platform + "-" + process.arch),
    path.join(__dirname, "../packaging/cua/scend.cua-theme"),
  );
  await cua.connect();
  assert(!cua.overlayError, cua.overlayError);
  await cua.hold(true);
  let shown = 0;
  win.on("show", () => (shown = performance.now()));
  const paced = (at, lands) => ripple.after(lands, at, bounds);
  const signal = new AbortController().signal;
  const click = async (x, y) => {
    const start = performance.now();
    await nativeStep(
      cua,
      { action: "click", x, y },
      null,
      bounds,
      signal,
      async () => {},
    );
    return performance.now() - start;
  };
  const picture = async (name) => {
    if (!process.argv[2]) return;
    fs.mkdirSync(process.argv[2], { recursive: true });
    const [source] = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: bounds,
    });
    fs.writeFileSync(
      path.join(process.argv[2], name + ".png"),
      source.thumbnail.toPNG(),
    );
  };
  try {
    await click(500, 500);
    await wait(800);
    let sent = 1;
    // Alternate, so a slow moment of the machine hits both.
    const times = { without: [], paced: [] };
    const { arrowAt } = cua;
    for (let i = 0; i < rounds * 2; i++) {
      const on = i % 2 === 1;
      cua.arrowAt = on ? arrowAt : null;
      cua.ripple = on ? paced : null;
      if (!on) await cua.unpace();
      times[on ? "paced" : "without"].push(
        await click(i % 4 < 2 ? 200 : 800, i % 3 ? 300 : 700),
      );
      sent++;
      await wait(450);
    }
    cua.arrowAt = arrowAt;
    cua.ripple = paced;
    const [before, after] = [median(times.without), median(times.paced)];
    console.log(
      `A click: median ${before.toFixed(1)} ms without pacing, ${after.toFixed(1)} ms with it (${(after - before).toFixed(1)} ms more)`,
    );
    assert(after - before < 25, "Pacing slows clicks down");

    // Where the driver says the arrow is, against when the ripple shows.
    const gaps = [];
    for (const [x, y] of [
      [520, 500],
      [560, 520],
      [900, 200],
      [100, 800],
      [500, 500],
    ]) {
      await wait(900);
      const from = await cua.arrowAt();
      shown = 0;
      let landed = 0;
      const start = performance.now();
      const done = click(x, y);
      sent++;
      const size = await cua.call("get_screen_size");
      const to = { x: (x * size.width) / 1000, y: (y * size.height) / 1000 };
      while (performance.now() - start < 1500 && !(landed && shown)) {
        const at = await cua.arrowAt();
        if (!landed && at && Math.hypot(at.x - to.x, at.y - to.y) <= 4)
          landed = performance.now();
        await wait(3);
      }
      await done;
      const far = Math.round(Math.hypot(to.x - from.x, to.y - from.y));
      assert(shown, "The ripple did not show");
      assert(landed, "The arrow did not land");
      console.log(
        `${far} px: planned ${landsAfter(far)} ms, arrow landed after ${Math.round(landed - start)} ms, ripple after ${Math.round(shown - start)} ms`,
      );
      gaps.push(shown - landed);
      await picture("ripple-" + far);
    }
    if (process.platform === "win32")
      assert(
        Math.max(...gaps.map(Math.abs)) < 120,
        "The ripple and the arrow are apart",
      );

    // Clicks on the same spot, while the ripple's window is there.
    await wait(900);
    for (let i = 0; i < 4; i++) {
      await click(500, 500);
      sent++;
      await wait(150);
      if (i) assert(win.isVisible(), "The ripple should be showing");
    }
    await wait(300);
    const got = await page.webContents.executeJavaScript("window.clicks");
    console.log("Clicks sent", sent, "· received", got);
    assert.equal(got, sent);
  } finally {
    await cua.close();
  }
}
app
  .whenReady()
  .then(run)
  .then(
    () => app.exit(0),
    (error) => {
      console.error(error);
      app.exit(1);
    },
  );
