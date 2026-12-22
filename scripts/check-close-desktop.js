// The X on text, labels and pictures, pressed with a real mouse over another
// app's window. Scend runs with an empty profile and a stand-in model on
// 127.0.0.1. It moves the mouse and clicks: do not use the computer while it
// runs, and never run it on a computer someone is working on.
//   node scripts/start.js scripts/check-close-desktop.js <output-folder> [--scale=1.5]
const { app, BrowserWindow, desktopCapturer, screen } = require("electron");
const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const args = process.argv.slice(2);
const isPage = process.env.SCEND_CHECK_PAGE === "1";
const scale = args.find((a) => a.startsWith("--scale="))?.slice(8);
if (scale) app.commandLine.appendSwitch("force-device-scale-factor", scale);
app.commandLine.appendSwitch("force-prefers-no-reduced-motion");

// The other app: a window over the whole desktop that counts its clicks.
async function runPage() {
  app.setPath("userData", process.env.SCEND_CHECK_DATA);
  await app.whenReady();
  const win = new BrowserWindow({
    ...screen.getPrimaryDisplay().workArea,
    autoHideMenuBar: true,
  });
  await win.loadURL(
    "data:text/html," +
      encodeURIComponent(
        "<body style='background:#f4f6fa'><script>let n=0;document.title='0';onmousedown=()=>document.title=String(++n)</script>",
      ),
  );
  process.on("message", async (m) => {
    let reply = Number(win.getTitle());
    if (m.do === "front") {
      win.moveTop();
      win.focus();
      await wait(250);
      reply = win.isFocused();
    }
    process.send({ id: m.id, reply });
  });
  process.on("disconnect", () => app.exit(0));
  process.send({ ready: true });
}

// Real input, and what Windows finds under a point.
function mouse() {
  const koffi = require("koffi");
  const user = koffi.load("user32.dll");
  const point = koffi.struct("ClosePoint", { x: "long", y: "long" });
  const windowAt = user.func("WindowFromPoint", "uintptr_t", [point]);
  const root = user.func("uintptr_t GetAncestor(uintptr_t, uint32)");
  const style = user.func("intptr_t GetWindowLongPtrW(uintptr_t, int)");
  const kind = user.func("int GetClassNameW(uintptr_t, _Out_ uint16_t *, int)");
  const MOUSE = koffi.struct("CloseMouse", {
    dx: "long",
    dy: "long",
    mouseData: "uint32",
    dwFlags: "uint32",
    time: "uint32",
    dwExtraInfo: "uintptr",
  });
  const INPUT = koffi.struct("CloseInput", { type: "uint32", mi: MOUSE });
  const send = user.func(
    "uint32 __stdcall SendInput(uint32, CloseInput *, int)",
  );
  const input = (flags, p) => {
    const at = screen.dipToScreenPoint(p);
    const { size, scaleFactor } = screen.getPrimaryDisplay();
    const part = (v, full) =>
      Math.round(((v + 0.5) * 65536) / (full * scaleFactor));
    const mi = {
      dx: part(at.x, size.width),
      dy: part(at.y, size.height),
      mouseData: 0,
      dwFlags: flags | 0x8001, // absolute, move
      time: 0,
      dwExtraInfo: 0,
    };
    if (send(1, [{ type: 0, mi }], koffi.sizeof(INPUT)) !== 1)
      throw Error("SendInput was blocked.");
  };
  return {
    move: (p) => input(0, p),
    down: (p) => input(2, p),
    up: (p) => input(4, p),
    under(p) {
      const handle = root(windowAt(screen.dipToScreenPoint(p)), 2);
      const text = new Array(64).fill(0);
      const name = String.fromCharCode(
        ...text.slice(0, kind(handle, text, 64)),
      );
      const own = BrowserWindow.getAllWindows().find(
        (w) =>
          !w.isDestroyed() &&
          w.getNativeWindowHandle().readBigUInt64LE() === BigInt(handle),
      );
      return own
        ? path.basename(own.webContents.getURL())
        : "another window " + name;
    },
    style: (win) =>
      "0x" +
      Number(
        style(Number(win.getNativeWindowHandle().readBigUInt64LE()), -20),
      ).toString(16),
  };
}

async function run() {
  const output = path.resolve(args[0] || path.join(os.tmpdir(), "scend-close"));
  fs.mkdirSync(output, { recursive: true });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "scend-close-"));
  let failed = false;
  const report = (name, ok, detail = "") => {
    failed ||= !ok;
    console.log(
      (ok ? "PASS " : "FAIL ") + name + (detail ? " · " + detail : ""),
    );
  };

  let queue = [];
  const server = http.createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text || "{}");
    let message = { role: "assistant", content: "Finished." };
    if (!body.tools)
      message.content = JSON.stringify({
        verdicts: [{ met: true, evidence: "stand-in" }],
      });
    else if (queue.length) {
      const [name, input] = queue.shift();
      message = {
        role: "assistant",
        tool_calls: [
          {
            id: "call-" + queue.length,
            type: "function",
            function: { name, arguments: JSON.stringify(input) },
          },
        ],
      };
    }
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: message.tool_calls ? "tool_calls" : "stop",
            message,
          },
        ],
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const root = "http://127.0.0.1:" + server.address().port + "/v1";
  process.env.SCEND_CUSTOM_API_KEY = "stand-in";
  process.env.SCEND_CUSTOM_BASE_URL = root;
  const profile = path.join(data, "scend");
  fs.mkdirSync(profile);
  fs.writeFileSync(
    path.join(profile, "preferences.json"),
    JSON.stringify({
      provider: "custom",
      customBaseUrl: root,
      models: { custom: "stand-in" },
      onboarded: true,
      automaticUpdates: false,
    }),
  );
  app.setPath("userData", profile);
  const { submit, startBench } = require("../app/main");
  await app.whenReady();
  await wait(4000);
  const bench = startBench();
  bench.allow = () => false;

  const child = spawn(process.execPath, [__filename, ...args], {
    env: {
      ...process.env,
      SCEND_CHECK_PAGE: "1",
      SCEND_CHECK_DATA: path.join(data, "page"),
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const waiting = new Map();
  let id = 0;
  const ready = new Promise((resolve) =>
    child.on("message", (m) => {
      if (m.ready) return resolve();
      waiting.get(m.id)?.(m.reply);
      waiting.delete(m.id);
    }),
  );
  const ask = (what) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      child.send({ id, do: what });
    });
  await ready;
  const hand = mouse();
  const pageOf = (file) =>
    BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL().endsWith(file),
    );
  const front = async () => {
    for (let i = 0; i < 10; i++) {
      for (const file of ["desktop.html", "studio.html"]) pageOf(file)?.hide();
      for (const w of BrowserWindow.getAllWindows())
        if (!w.isDestroyed() && w.isFocused()) w.blur();
      if (await ask("front")) return;
    }
    throw Error("The other window could not come to the front.");
  };
  const picture = async (name) => {
    const display = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: display.size,
    });
    fs.writeFileSync(
      path.join(output, name + ".png"),
      sources[0].thumbnail.toPNG(),
    );
  };
  const task = async (request, calls) => {
    await front();
    pageOf("bar.html").showInactive();
    queue = calls;
    const answer = new Promise((resolve) =>
      bench.events.once("answer", resolve),
    );
    submit(null, request);
    const said = await Promise.race([
      answer,
      wait(40000).then(() => "timed out"),
    ]);
    console.log(request + ": " + said);
    await wait(3000);
  };

  await task("write and draw", [
    ["plan", { conditions: ["It is on the screen"], todo: ["Draw"] }],
    [
      "narrate",
      { op: "show", id: "note", text: "A note\nof two lines", x: 60, y: 300 },
    ],
    [
      "annotate",
      {
        done: true,
        marks: [
          {
            kind: "sketch",
            id: "sun",
            target: { x: 600, y: 300, w: 200, h: 300 },
            strokes: [
              { shape: "ellipse", x: 5, y: 5, w: 90, h: 90, fill: "yellow" },
            ],
          },
          {
            kind: "text",
            id: "fact",
            text: "A fact",
            target: { x: 300, y: 700 },
          },
        ],
      },
    ],
  ]);
  const layer = pageOf("narrate.html");
  const inLayer = (js) => layer.webContents.executeJavaScript(js);
  const things = {
    "Scend's text": `[...document.querySelectorAll(".block")].find((e) => e.textContent.includes("two lines"))`,
    "a label": `[...document.querySelectorAll(".mark-text")].find((e) => e.textContent.includes("A fact"))`,
    "a picture": `document.querySelector("#marks > g ellipse, #marks > g path")`,
  };
  const boxOf = async (find) =>
    JSON.parse(
      await inLayer(
        `JSON.stringify((() => { const e = ${find}; if (!e || e.closest(".leaving")) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })())`,
      ),
    );
  await inLayer(`globalThis.heard = [];
    for (const kind of ["pointerdown", "pointerup", "click"])
      addEventListener(kind, (e) => heard.push(kind + " on " + (e.target.className?.baseVal ?? e.target.className ?? e.target.tagName)), true); 1`);
  const origin = layer.getBounds();
  const point = (x, y) => ({
    x: Math.round(origin.x + x),
    y: Math.round(origin.y + y),
  });
  const glide = async (from, to) => {
    for (let i = 1; i <= 12; i++) {
      hand.move({
        x: Math.round(from.x + ((to.x - from.x) * i) / 12),
        y: Math.round(from.y + ((to.y - from.y) * i) / 12),
      });
      await wait(16);
    }
  };
  const debug = async (what, p) =>
    console.log(
      "DEBUG " +
        what +
        " " +
        JSON.stringify({
          sent: p,
          cursor: screen.getCursorScreenPoint(),
          physical: screen.dipToScreenPoint(p),
          layer: layer.getBounds(),
          content: layer.getContentBounds(),
          page: await inLayer(
            "[innerWidth, innerHeight, devicePixelRatio, document.body.className, [...document.querySelectorAll('.close')].map((e) => { const r = e.getBoundingClientRect(); return [e.className, e.parentElement.className, r.x, r.y]; })]",
          ),
          display: screen.getPrimaryDisplay().bounds,
          factor: screen.getPrimaryDisplay().scaleFactor,
          style: hand.style(layer),
          visible: layer.isVisible(),
        }),
    );
  const press = async (name, find, keepFocus) => {
    if (!keepFocus) await front();
    console.log(
      "DEBUG focus " +
        (BrowserWindow.getFocusedWindow()
          ?.webContents.getURL()
          .split("/")
          .pop() || "elsewhere") +
        ", bar " +
        JSON.stringify(pageOf("bar.html").getBounds()) +
        " " +
        pageOf("bar.html").isVisible(),
    );
    await picture("before " + name.replace(/\W+/g, "-"));
    const box = await boxOf(find);
    report(name + " is on the screen", !!box, JSON.stringify(box));
    if (!box) return;
    const middle = point(box.x + box.width / 2, box.y + box.height / 2);
    await glide(point(5, 5), middle);
    await wait(250);
    await debug("rest " + name, middle);
    const x = JSON.parse(
      await inLayer(
        `JSON.stringify([...document.querySelectorAll(".close")].filter((e) => Number(getComputedStyle(e).opacity) > 0.9).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }))`,
      ),
    );
    report("resting on " + name + " shows one X", x.length === 1);
    if (!x.length) return;
    const spot = point(x[0].x, x[0].y);
    const clicks = await ask("clicks");
    await glide(middle, spot);
    await wait(200);
    await debug("on x " + name, spot);
    const under = hand.under(spot);
    if (under === "bar.html") {
      const b = pageOf("bar.html").getBounds();
      console.log(
        "DEBUG bar over X " +
          JSON.stringify(spot) +
          (await pageOf("bar.html").webContents.executeJavaScript(
            `(() => { const r = document.getElementById("bar").getBoundingClientRect(); const e = document.elementFromPoint(${spot.x - b.x}, ${spot.y - b.y}); return JSON.stringify([r.x, r.y, r.width, r.height, e?.id, e?.className?.baseVal ?? e?.className]); })()`,
          )),
      );
    }
    const style = hand.style(layer);
    await picture("on-x " + name.replace(/\W+/g, "-"));
    hand.down(spot);
    await wait(70);
    hand.up(spot);
    await wait(700);
    const heard = await inLayer("heard.splice(0).join(', ')");
    report(
      "a click on the X closes " + name,
      !(await boxOf(find)),
      `under the mouse: ${under}, style ${style}, heard: ${heard || "nothing"}, reached the other window: ${(await ask("clicks")) - clicks}`,
    );
    // The place it left lets clicks through again.
    const after = await ask("clicks");
    hand.move(middle);
    await wait(200);
    hand.down(middle);
    await wait(70);
    hand.up(middle);
    await wait(300);
    report(
      "a click where " + name + " was reaches the other window",
      (await ask("clicks")) === after + 1,
    );
  };
  for (const [name, find] of Object.entries(things)) await press(name, find);

  // As a person does it: type in the bar, then reach for the X while the bar
  // still has the keyboard and hangs above the picture.
  for (const [n, target] of [
    { x: 400, y: 150, w: 200, h: 500 },
    { x: 440, y: 60, w: 300, h: 600 },
  ].entries()) {
    await task("draw a sun " + n, [
      [
        "annotate",
        {
          done: true,
          say: "Here is your sun",
          marks: [
            {
              kind: "sketch",
              id: "sun" + n,
              target,
              strokes: [
                { shape: "ellipse", x: 5, y: 5, w: 90, h: 90, fill: "yellow" },
              ],
            },
            ...["Core", "Corona"].map((label, i) => ({
              kind: "arrow",
              label,
              target: { in: "sun" + n, x: 30 + 40 * i, y: 50 },
            })),
          ],
        },
      ],
    ]);
    const bar = pageOf("bar.html");
    bar.show();
    bar.focus();
    await wait(500);
    await press(
      "the answer",
      `document.querySelector(".block:not(.leaving)")`,
      true,
    );
    bar.show();
    bar.focus();
    await wait(500);
    await press(
      "a part's label",
      things["a label"].replace("A fact", "Corona"),
      true,
    );
    bar.show();
    bar.focus();
    await wait(500);
    await press("the centred picture", things["a picture"], true);
  }
  server.close();
  app.exit(failed ? 1 : 0);
}

const stop = (error) => {
  console.error("FAIL " + (error?.stack || error));
  app.exit(1);
};
process.on("uncaughtException", stop);
if (isPage) runPage().catch(stop);
else if (process.platform !== "win32") {
  console.log("Windows only.");
  app.exit(0);
} else {
  setTimeout(() => stop("Timed out"), 240000).unref();
  run().catch(stop);
}
