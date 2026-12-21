// Windows only: Scend's own screenshots with and without the agent cursor.
//
// Compares the shared screen stream (app/bar.js) with the capture that leaves
// windows out (app/clean-shot.js): time, memory, and whether a click that did
// nothing still looks that way with the arrow at the target. Opens its own
// window, moves only the agent cursor and sends no input.
const {
  app,
  BrowserWindow,
  desktopCapturer,
  nativeImage,
  screen,
  session,
  utilityProcess,
} = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { Cua } = require("../app/cua");
const { CleanShot } = require("../app/clean-shot");
const { clickRect, samePatch } = require("../app/click-patch");
const { Guard } = require("../app/controls/guard");
const { patchMatches, screenChanged } = require("../app/controls/review");
const native = require("../app/native");

assert.equal(process.platform, "win32");
app.setPath(
  "userData",
  fs.mkdtempSync(path.join(os.tmpdir(), "scend-capture-")),
);
const rounds = 40;
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const p95 = (list) =>
  [...list].sort((a, b) => a - b)[Math.ceil(list.length * 0.95) - 1];
const show = (name, list) =>
  console.log(
    `${name}: median ${median(list).toFixed(1)} ms, p95 ${p95(list).toFixed(1)} ms`,
  );
// The longest time the main process could not answer while `work` ran.
async function stalled(work) {
  let last = performance.now(),
    longest = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  }, 1);
  await work();
  clearInterval(timer);
  return longest;
}
// Resident memory of every process this run owns, in MB.
const memory = () =>
  Math.round(
    app
      .getAppMetrics()
      .reduce((sum, p) => sum + p.memory.workingSetSize / 1024, 0),
  );

async function run() {
  const display = screen.getPrimaryDisplay();
  const rect = screen.dipToScreenRect(null, display.bounds);
  console.log("Screen", rect.width + "x" + rect.height, display.scaleFactor);
  const page = new BrowserWindow({
    ...display.bounds,
    frame: false,
    backgroundColor: "white",
  });
  await page.loadURL("data:text/html,<body style='background:white'>");
  page.showInactive();

  session.defaultSession.setDisplayMediaRequestHandler(async (_, done) => {
    const [video] = await desktopCapturer.getSources({ types: ["screen"] });
    done({ video });
  });
  // The real stream code from the bar, without the rest of the bar.
  const bar = new BrowserWindow({ show: false });
  await bar.loadFile(path.join(__dirname, "../app/overlay.html"));
  const source = fs.readFileSync(path.join(__dirname, "../app/bar.js"), "utf8");
  const code = source.slice(source.indexOf("function capture() {"));
  const until =
    code.indexOf("\n}\n", code.indexOf("async function media(")) + 3;
  await bar.webContents.executeJavaScript(
    "let opening, display, displayVersion = 0, recorder;" +
      "const video = document.createElement('video');" +
      "function releaseDisplay() {}" +
      code.slice(0, until) +
      ";window.media = media; 0",
    true,
  );
  const stream = () =>
    bar.webContents.executeJavaScript('media("frame", "next")', true);

  const cua = new Cua(
    path.join(__dirname, "../vendor", process.platform + "-" + process.arch),
    path.join(__dirname, "../packaging/cua/scend.cua-theme"),
  );
  await cua.connect();
  const shots = new CleanShot(() =>
    utilityProcess.fork(path.join(__dirname, "../app/capture-host.js")),
  );
  const parts = { list: [], grab: [], encode: [] };
  const clean = async () => {
    let t = performance.now();
    const lap = (name) => {
      const now = performance.now();
      parts[name].push(now - t);
      t = now;
    };
    const windows = native.windowsOf(cua.client.transport.pid);
    lap("list");
    const shot = await shots.grab(rect, windows);
    assert(shot, "The window-free capture gave no picture");
    lap("grab");
    let image = nativeImage.createFromBitmap(Buffer.from(shot.data), shot);
    if (Math.max(shot.width, shot.height) > 1440)
      image = image.resize(
        shot.width >= shot.height ? { width: 1440 } : { height: 1440 },
      );
    const url = "data:image/jpeg;base64," + image.toJPEG(78).toString("base64");
    lap("encode");
    return url;
  };
  try {
    const at = (fx, fy) => ({
      x: Math.round(rect.x + rect.width * fx),
      y: Math.round(rect.y + rect.height * fy),
    });
    await cua.hold(true);
    await cua.call("move_cursor", at(0.1, 0.1));
    await wait(1200);
    console.log(
      "Cursor windows",
      native.windowsOf(cua.client.transport.pid).length,
    );
    const start = memory();
    let t = performance.now();
    const streamBefore = await stream();
    console.log("Stream, first", Math.round(performance.now() - t), "ms");
    const streaming = memory();
    t = performance.now();
    const cleanBefore = await clean();
    console.log("Clean, first", Math.round(performance.now() - t), "ms");

    // A click that does nothing: only the arrow arrives.
    await cua.call("move_cursor", at(0.5, 0.5));
    await wait(1200);
    const step = { action: "click", x: 500, y: 500 };
    const streamAfter = await stream();
    const cleanAfter = await clean();
    if (process.argv[2]) {
      fs.mkdirSync(process.argv[2], { recursive: true });
      for (const [name, url] of Object.entries({ streamAfter, cleanAfter }))
        fs.writeFileSync(
          path.join(process.argv[2], name + ".jpg"),
          Buffer.from(url.split(",")[1], "base64"),
        );
    }
    const old = patchMatches(streamBefore, streamAfter, step);
    const now = patchMatches(cleanBefore, cleanAfter, step);
    console.log("Nothing changed, says the stream:", old, "· clean:", now);
    console.log(
      "Same screen, one way against the other:",
      patchMatches(streamBefore, cleanBefore, step),
    );
    assert.equal(now, true, "The arrow is in the clean screenshot");

    // The same through the real click check, with only the arrow moving in.
    const small = new CleanShot(
      () => utilityProcess.fork(path.join(__dirname, "../app/capture-host.js")),
      30,
    );
    const patch = (s) =>
      small.grab(
        clickRect(s, rect),
        native.windowsOf(cua.client.transport.pid),
      );
    const check = async (clickPatch, effect = async () => {}) => {
      await cua.call("move_cursor", at(0.1, 0.1));
      await wait(1200);
      const guard = new Guard({
        access: { run: async () => null, close() {} },
        bounds: () => rect,
        read: stream,
        clickPatch,
        patchMatches,
        screenChanged,
        approve: async () => true,
      });
      await guard.observe(await stream());
      const { frame } = guard.observation;
      await guard.recheck({ frame }, step, { check: async () => {} });
      await cua.call("move_cursor", at(0.5, 0.5));
      await effect();
      await wait(1200);
      await guard.after(step, false, true);
      return guard.unverified;
    };
    await patch(step);
    const colour = (css) => () =>
      page.webContents.executeJavaScript(
        `document.body.innerHTML = '<div style="${css};background:navy"></div>';0`,
      );
    const results = {
      "nothing happened, old check": await check(async () => null),
      "nothing happened, new check": await check(patch),
      "the target changed": await check(
        patch,
        colour("position:fixed;inset:45% 45%"),
      ),
    };
    await colour("")();
    results["a menu opened elsewhere"] = await check(
      patch,
      colour("position:fixed;left:0;top:70%;width:30%;height:25%"),
    );
    console.log("Reported as unconfirmed:", results);
    assert.deepEqual(Object.values(results), [false, true, false, false]);
    assert.equal(old, false, "The arrow should be in the shared stream");

    const areas = [];
    for (let i = 0; i < 60; i++) {
      const target = { action: "click", x: 100 + i * 13, y: 500 };
      const begin = performance.now();
      const a = await patch(target);
      const b = await patch(target);
      areas.push((performance.now() - begin) / 2);
      assert(a && b && samePatch(a, b));
    }
    show("Click area, each look", areas);
    console.log("Memory with the click helper", memory(), "MB");
    small.close();
    await wait(300);
    console.log("Memory after closing it", memory(), "MB");

    for (const key of Object.keys(parts)) parts[key].length = 0;
    // Something keeps moving, as in a real app, so the stream has new frames.
    await page.webContents.executeJavaScript(
      "setInterval(()=>{document.body.textContent=Date.now()},16);0",
    );
    for (const [name, take] of [
      ["Stream", stream],
      ["Clean", clean],
    ]) {
      const times = [];
      const stall = await stalled(async () => {
        for (let i = 0; i < rounds; i++) {
          const begin = performance.now();
          await take();
          times.push(performance.now() - begin);
          await wait(30);
        }
      });
      show(name, times);
      console.log(
        name,
        "main process held up at most",
        Math.round(stall),
        "ms",
      );
      console.log(name, "memory after", rounds, "·", memory(), "MB");
    }
    for (const [name, list] of Object.entries(parts)) show("  " + name, list);
    console.log("Memory before either", start, "MB, stream open", streaming);
  } finally {
    shots.close();
    await cua.close();
  }
}
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
