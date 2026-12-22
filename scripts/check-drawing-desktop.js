// Drawing, dragging and recording on a real Windows desktop. Scend runs with
// an empty profile and a stand-in model on 127.0.0.1 that gives fixed steps.
// It opens windows, moves the mouse and saves pictures of the main display.
// Do not use the computer while it runs.
//   node scripts/start.js scripts/check-drawing-desktop.js <output-folder>
const { app, BrowserWindow, desktopCapturer, screen } = require("electron");
const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const args = process.argv.slice(2);
const linesOnly = args.includes("--lines");
const isPage = process.env.SCEND_CHECK_PAGE === "1";

const page = `<meta charset=utf-8><title>Scend check</title><style>
body{margin:0;font:16px Segoe UI;background:#f4f6fa;color:#243353;height:100vh;overflow:hidden;user-select:none}
button,div{position:absolute;box-sizing:border-box}button{font:inherit;padding:8px 18px}
#box{left:60px;top:300px;width:90px;height:60px;background:#2f7ff0}
#area{left:360px;top:270px;width:150px;height:120px;border:2px dashed #789}
canvas{position:absolute;left:170px;top:270px}</style>
<canvas id=pad width=180 height=170></canvas>
<h1 style="margin:40px">Flight plan</h1><button style="left:40px;top:120px">Share</button>
<button style="left:360px;top:120px">Launch</button><div id=area></div><div id=box></div>
<script>let g;box.onmousedown=e=>g=[e.clientX-box.offsetLeft,e.clientY-box.offsetTop];
onmousemove=e=>{if(g){box.style.left=e.clientX-g[0]+"px";box.style.top=e.clientY-g[1]+"px"}};
onmouseup=()=>{if(!g)return;g=0;const a=box.getBoundingClientRect(),b=area.getBoundingClientRect();
document.title=a.x+45>b.x&&a.x+45<b.right&&a.y+30>b.y&&a.y+30<b.bottom?"dropped":"missed"}
// Strokes draw a line of single pixels. In the lower part only a dot appears.
const ink=pad.getContext("2d");let p;pad.onmousedown=e=>{p=[e.offsetX,e.offsetY];ink.fillRect(p[0],p[1],2,2)};
pad.onmousemove=e=>{if(p&&e.buttons&&p[1]<110){const q=[e.offsetX,e.offsetY],n=Math.max(Math.abs(q[0]-p[0]),Math.abs(q[1]-p[1]));
for(let i=1;i<=n;i++)ink.fillRect(Math.round(p[0]+(q[0]-p[0])*i/n),Math.round(p[1]+(q[1]-p[1])*i/n),1,1);p=q}};
pad.onmouseup=()=>p=0</script>`;

// The window under test, in a process of its own. It also watches from the
// outside: which windows are above it, and what a screen recorder may see.
async function runPage() {
  app.setPath("userData", process.env.SCEND_CHECK_DATA);
  const koffi = require("koffi");
  const user = koffi.load("user32.dll");
  const next = user.func(
    "uintptr_t FindWindowExW(uintptr_t, uintptr_t, str16, str16)",
  );
  const visible = user.func("int IsWindowVisible(uintptr_t)");
  const owner = user.func(
    "uint32_t GetWindowThreadProcessId(uintptr_t, _Out_ uint32_t *)",
  );
  const affinity = user.func(
    "int GetWindowDisplayAffinity(uintptr_t, _Out_ uint32_t *)",
  );
  const title = user.func(
    "int GetWindowTextW(uintptr_t, _Out_ uint16_t *, int)",
  );
  const style = user.func("intptr_t GetWindowLongPtrW(uintptr_t, int)");
  // The title of a window, and whether Windows keeps it topmost.
  const name = (handle) => {
    const text = new Array(64).fill(0);
    const size = title(handle, text, 64);
    return (
      String.fromCharCode(...text.slice(0, size)) +
      (Number(style(handle, -20)) & 8 ? "" : " (not topmost)")
    );
  };
  await app.whenReady();
  const area = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    x: area.x + 40,
    y: area.y + 40,
    width: 640,
    height: 480,
    autoHideMenuBar: true,
  });
  await win.loadURL("data:text/html," + encodeURIComponent(page));
  const id = Number(win.getNativeWindowHandle().readBigUInt64LE());
  let seen = null;
  const look = () => {
    if (!seen) return;
    let handle = 0,
      passed = false,
      under = 0,
      hidden = 0,
      shown = 0;
    for (let i = 0; i < 5000; i++) {
      handle = Number(next(0, handle, null, null));
      if (!handle) break;
      if (handle === id) {
        passed = true;
        continue;
      }
      if (!visible(handle)) continue;
      const pid = [0];
      owner(handle, pid);
      if (pid[0] !== process.ppid) continue;
      shown++;
      if (passed) {
        under++;
        const key = name(handle);
        seen.below[key] = (seen.below[key] || 0) + 1;
      }
      const mode = [0];
      if (affinity(handle, mode) && mode[0]) hidden++;
    }
    seen.looks++;
    const now = performance.now();
    if (!under) seen.since = 0;
    else {
      seen.since ||= now;
      seen.longest = Math.max(seen.longest, Math.round(now - seen.since));
    }
    seen.windows = Math.max(seen.windows, shown);
    if (under) seen.under++;
    if (hidden) seen.hidden++;
  };
  setInterval(look, 10);
  process.on("message", async (m) => {
    let reply = true;
    if (m.do === "front") {
      win.moveTop();
      win.focus();
      await wait(250);
      reply = win.isFocused();
    } else if (m.do === "watch")
      seen = {
        looks: 0,
        windows: 0,
        under: 0,
        hidden: 0,
        longest: 0,
        below: {},
      };
    else if (m.do === "report") {
      reply = { ...seen, title: win.getTitle() };
      seen = null;
    } else if (m.do === "picture") {
      const display = screen.getPrimaryDisplay();
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: display.size,
      });
      const source =
        sources.find((s) => s.display_id === String(display.id)) || sources[0];
      fs.writeFileSync(m.file, source.thumbnail.toPNG());
    } else if (m.do === "places") {
      const c = win.getContentBounds(),
        b = screen.getPrimaryDisplay().bounds;
      const at = (x, y) => ({
        x: Math.round(((c.x + x - b.x) * 1000) / b.width),
        y: Math.round(((c.y + y - b.y) * 1000) / b.height),
      });
      reply = {
        box: at(105, 330),
        area: at(435, 330),
        lines: [0, 1, 2, 3].map((i) => [
          [at(180 + 10 * i, 290), at(180 + 10 * i, 340)],
          [at(230 + 16 * i, 340), at(280 + 16 * i, 300)],
        ]),
        dead: [at(200, 410), at(300, 410)],
      };
    }
    process.send({ id: m.id, reply });
  });
  process.on("disconnect", () => app.exit(0));
  process.send({ ready: true });
}

const said = (content) => ({ role: "assistant", content });
const annotate = (marks) => ["annotate", { marks }];
const rocket = [
  {
    shape: "polygon",
    points: [
      [42, 68],
      [58, 68],
      [50, 98],
    ],
    fill: "orange",
  },
  {
    shape: "polygon",
    points: [
      [35, 45],
      [18, 80],
      [40, 70],
    ],
    fill: "red",
  },
  {
    shape: "polygon",
    points: [
      [65, 45],
      [82, 80],
      [60, 70],
    ],
    fill: "red",
  },
  {
    shape: "polygon",
    points: [
      [50, 3],
      [66, 35],
      [60, 72],
      [40, 72],
      [34, 35],
    ],
    fill: "white",
  },
  { shape: "ellipse", x: 41, y: 33, w: 18, h: 18, fill: "blue" },
];
async function run() {
  const output = path.resolve(
    args[0] || path.join(os.tmpdir(), "scend-drawing"),
  );
  fs.mkdirSync(output, { recursive: true });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "scend-drawing-"));
  let failed = false;
  const report = (name, ok, detail = "") => {
    failed ||= !ok;
    console.log(
      (ok ? "PASS " : "FAIL ") + name + (detail ? " · " + detail : ""),
    );
  };

  let queue = [],
    results = [];
  const server = http.createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text || "{}");
    let message;
    if (!body.tools)
      message = said(
        JSON.stringify({
          verdicts: [{ met: true, evidence: "stand-in" }], // one condition
        }),
      );
    else {
      const last = body.messages.filter((m) => m.role === "tool").at(-1);
      if (last) results.push(String(last.content));
      const call = queue.shift();
      message = call
        ? {
            role: "assistant",
            tool_calls: [
              {
                id: "call-" + results.length,
                type: "function",
                function: { name: call[0], arguments: JSON.stringify(call[1]) },
              },
            ],
          }
        : said("Finished.");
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
      // "Show Scend in recordings". It decides which pictures show a stroke.
      captureBar: !linesOnly,
      automaticUpdates: false,
    }),
  );
  app.setPath("userData", profile);
  // Counts what the check along a stroke decided.
  const looks = [];
  const clickPatch = require("../app/click-patch");
  const { strokeShows } = clickPatch;
  clickPatch.strokeShows = (...pictures) => {
    const shows = strokeShows(...pictures);
    looks.push(shows);
    return shows;
  };
  const { submit, startBench } = require("../app/main");
  await app.whenReady();
  await wait(4000);
  const bench = startBench();
  bench.allow = () => false;

  const child = spawn(process.execPath, [__filename], {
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
  const ask = (what, extra) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      child.send({ id, do: what, ...extra });
    });
  await ready;
  const front = async () => {
    for (let i = 0; i < 10; i++) {
      for (const w of BrowserWindow.getAllWindows()) {
        if (w.isDestroyed()) continue;
        if (/(desktop|studio)\.html/.test(w.webContents.getURL())) w.hide();
        if (w.isFocused()) w.blur();
      }
      if (await ask("front")) return true;
    }
    return false;
  };
  const task = async (name, request, calls) => {
    if (!(await front()))
      throw Error("The test window could not come to the front.");
    // The bar as the person sees it. It never takes focus from the page.
    const bar = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("bar.html"),
    );
    bar.showInactive();
    await wait(300);
    queue = calls;
    results = [];
    await ask("watch");
    const answer = new Promise((resolve) =>
      bench.events.once("answer", resolve),
    );
    submit(null, request);
    const message = await Promise.race([
      answer,
      wait(30000).then(() => "timed out"),
    ]);
    const seen = await ask("report");
    console.log(
      name,
      JSON.stringify({ message, seen, results }).slice(0, 1200),
    );
    await wait(1500);
    await ask("picture", { file: path.join(output, name + ".png") });
    return { message, seen, results: results.join(" ") };
  };

  const places = await ask("places");
  if (!linesOnly) {
    const mark = await task("mark", "mark the buttons", [
      annotate([
        {
          kind: "circle",
          target: { text: "Launch" },
          color: "red",
          label: "Press this next",
        },
        { kind: "arrow", target: { text: "Share" }, label: "Share is here" },
      ]),
    ]);
    report(
      "marks land on their buttons",
      (mark.results.match(/is drawn at/g) || []).length === 2,
      mark.results,
    );
    report(
      "Scend stays visible to recorders while it looks",
      !mark.seen.hidden,
      mark.seen.hidden + " of " + mark.seen.looks,
    );

    const draw = await task("draw", "draw a rocket and how to launch it", [
      annotate([
        {
          kind: "sketch",
          target: { x: 560, y: 60, w: 180, h: 400 },
          strokes: rocket,
        },
        {
          kind: "diagram",
          target: { x: 760, y: 60, w: 220, h: 700 },
          nodes: [
            { id: "a", text: "Fuel the rocket", shape: "round" },
            { id: "b", text: "Weather clear?", shape: "diamond" },
            { id: "c", text: "Launch", color: "green" },
            { id: "d", text: "Wait a day" },
          ],
          links: [
            ["a", "b"],
            ["b", "c", "Yes"],
            ["b", "d", "No"],
            ["d", "b"],
          ],
        },
      ]),
    ]);
    report(
      "a picture and a flowchart are drawn",
      (draw.results.match(/is drawn at/g) || []).length === 2,
      draw.results,
    );

    const mock = await task(
      "mockup",
      "show me what a notes app could look like",
      [
        annotate([
          {
            kind: "mockup",
            title: "Notes",
            color: "yellow",
            target: { x: 120, y: 160, w: 760, h: 700 },
            side: [{ type: "list", items: ["All notes", "Shared", "Trash"] }],
            parts: [
              { type: "heading", text: "Groceries for the weekend trip" },
              {
                type: "row",
                parts: [
                  { type: "input", text: "Search" },
                  { type: "button", text: "New note" },
                ],
              },
              { type: "tabs", items: ["Recent", "Pinned"] },
              { type: "card", parts: [{ type: "image" }, "Mountain photos"] },
              { type: "checkbox", text: "Keep on this computer" },
            ],
          },
        ]),
      ],
    );
    report(
      "a mock-up is drawn",
      /mockup "[^"]+" is drawn at/.test(mock.results),
      mock.results,
    );

    const drag = await task("drag", "drag the box to the area", [
      [
        "plan",
        { conditions: ["The box is in the area"], todo: ["Drag the box"] },
      ],
      [
        "desktop",
        {
          steps: [
            {
              action: "drag",
              ...places.box,
              toX: places.area.x,
              toY: places.area.y,
            },
          ],
        },
      ],
    ]);
    report(
      "the box is dragged",
      drag.seen.title === "dropped",
      drag.seen.title,
    );
    report(
      "the finish check passes",
      drag.message === "Finished.",
      drag.message,
    );
    // The driver lifts the dragged window first. Scend must be back before a
    // person sees it go: within about three frames.
    report(
      "Scend stays above the window it drags",
      drag.seen.windows > 0 && drag.seen.longest <= 50,
      `${drag.seen.under} of ${drag.seen.looks} looks, at most ${drag.seen.longest} ms ${JSON.stringify(drag.seen.below)}`,
    );
    report(
      "Scend stays visible to recorders during a drag",
      !drag.seen.hidden,
      drag.seen.hidden + " of " + drag.seen.looks,
    );
  }
  const across = ([from, to]) => ({
    action: "drag",
    ...from,
    toX: to.x,
    toY: to.y,
  });
  // More rounds where the agent cursor is in the screenshots: it is a matter
  // of timing there. One stroke per call, because the cursor arriving near the
  // next target can hold a second one, and the model then plans again.
  for (const lines of linesOnly ? places.lines : places.lines.slice(0, 1)) {
    const thin = await task("thin", "draw two thin lines", [
      ["plan", { conditions: ["Two lines"], todo: ["Draw the lines"] }],
      ...(linesOnly
        ? lines.map((line) => ["desktop", { steps: [across(line)] }])
        : [["desktop", { steps: lines.map(across) }]]),
    ]);
    report(
      "thin lines are noticed",
      thin.results.includes("The screen changed") &&
        !/No visible change|skipped|Nothing more was sent/.test(thin.results),
      thin.results,
    );
    report(
      "the look along the stroke found them",
      looks.filter(Boolean).length === 2,
      looks.join(),
    );
    looks.length = 0;
  }
  const lost = await task("lost", "draw where nothing can be drawn", [
    ["plan", { conditions: ["A line"], todo: ["Draw the line"] }],
    ["desktop", { steps: [across(places.dead)] }],
  ]);
  report(
    "a stroke that leaves only a dot is not taken for a line",
    lost.results.includes("No visible change"),
    lost.results,
  );
  report(
    "the look along the stroke found no line",
    looks.length > 0 && !looks.includes(true),
    looks.join(),
  );
  child.disconnect();
  server.close();
  app.exit(failed ? 1 : 0);
}

const stop = (error) => {
  console.error("FAIL " + (error?.stack || error));
  app.exit(1);
};
process.on("uncaughtException", stop);
setTimeout(() => stop("Timed out"), 180000).unref();
if (process.platform !== "win32") stop("This check is for Windows.");
else (isPage ? runPage() : run()).catch(stop);
