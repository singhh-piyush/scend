// Draws the annotate tool's marks at four display scales and checks where
// they land. Off screen: it shows no window and sends no input.
//   npx electron scripts/check-drawings.js <output-folder>
// Run each scale in its own compositor. Never load the desktop entry point.
const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { check, paint } = require("../app/annotate");
const { Drawing } = require("../app/drawing");
const { Narration } = require("../app/narrate");

const scales = [1, 1.25, 1.5, 2];
const width = 1280,
  height = 800;
const scale = Number(process.env.DRAWINGS_SCALE);
const output = process.argv[2];
// One temporary profile per scale, inside the first process's own, which
// removes them all at the end.
const root =
  process.env.DRAWINGS_PROFILE ||
  fs.mkdtempSync(path.join(os.tmpdir(), "check-drawings-"));
const profile = path.join(root, String(scale || "main"));
fs.mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
app.setPath("sessionData", profile);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("noerrdialogs");
app.on("window-all-closed", () => {});
let failed = false;
function report(name, ok, detail = "") {
  if (!ok) failed = true;
  console.log(
    `${ok ? "PASS" : "FAIL"} ${scale ? scale + "x " : ""}${name}${!ok && detail ? " — " + detail : ""}`,
  );
}
function fatal(error) {
  report("drawings", false, String(error).replace(/\s+/g, " "));
  app.exit(1);
}
process.on("uncaughtException", fatal);

function worker(factor) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [__filename, path.resolve(output), "--noerrdialogs"],
      {
        windowsHide: true,
        stdio: "inherit",
        env: {
          ...process.env,
          DRAWINGS_SCALE: String(factor),
          DRAWINGS_PROFILE: root,
        },
        timeout: 52000,
      },
    );
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code !== 0)
        report(factor + "x worker", false, signal || "exit " + code);
      resolve();
    });
  });
}

// [left, top, width, height, caption] in the fake app's DIPs.
const controls = {
  circle: [32, 32, 88, 32, "Mission"],
  arrow: [1144, 32, 104, 32, "Launch"],
  outline: [164, 320, 104, 36, "Route"],
  wash: [280, 320, 104, 36, "Fuel"],
  point: [396, 320, 104, 36, "Crew"],
  note: [32, 736, 112, 32, "Save draft"],
  rocket: [872, 224, 176, 176, ""],
};
async function background(controls) {
  const panel = document.createElement("div");
  panel.style.cssText =
    "position:absolute;inset:0;background:linear-gradient(to right,#f4f6fa 50%,#152137 50%);font:500 15px var(--font-sans)";
  document.body.prepend(panel);
  function add(tag, x, y, text, style) {
    const el = document.createElement(tag);
    el.style.cssText = `position:absolute;left:${x}px;top:${y}px;color:${x < 640 ? "#243353" : "#e0ecff"};${style}`;
    el.textContent = text;
    panel.append(el);
    return el;
  }
  for (const [id, [x, y, w, h, caption]] of Object.entries(controls)) {
    const el = add(
      caption ? "button" : "div",
      x,
      y,
      caption,
      `box-sizing:border-box;width:${w}px;height:${h}px;font:inherit;border-radius:8px;border:1px solid #8698b566;background:#ffffff14`,
    );
    el.dataset.target = id;
  }
  for (const [x, title, subtitle] of [
    [32, "Flight plan", "Mission 07   /   Polar orbit"],
    [672, "Launch pad", "Site 03   /   Systems ready"],
  ]) {
    add("div", x, 136, title, "font-size:32px;font-weight:650");
    add("div", x, 186, subtitle, "opacity:.72");
  }
  add("div", 32, 482, "Altitude   /   km", "opacity:.72");
  add(
    "div",
    32,
    524,
    "",
    "width:576px;height:150px;background:repeating-linear-gradient(#9db3cc55 0 1px, transparent 1px 36px)",
  );
  await document.fonts.ready;
  return [innerWidth, innerHeight, devicePixelRatio];
}

function target(id) {
  const [x, y, w, h] = controls[id];
  return {
    x: (x * 1000) / width,
    y: (y * 1000) / height,
    w: (w * 1000) / width,
    h: (h * 1000) / height,
  };
}
function polygon(fill, points) {
  return { shape: "polygon", color: "#243353", fill, points };
}
const rocket = [
  polygon("orange", [42, 68, 58, 68, 50, 98]),
  polygon("red", [35, 44, 20, 65, 20, 82, 40, 70]),
  polygon("red", [65, 44, 80, 65, 80, 82, 60, 70]),
  polygon(
    "white",
    [50, 3, 61, 17, 67, 35, 65, 58, 60, 73, 40, 73, 35, 58, 33, 35, 39, 17],
  ),
  polygon("red", [50, 3, 39, 17, 37, 23, 63, 23, 61, 17]),
  { shape: "ellipse", x: 50, y: 42, rx: 10, color: "#243353", fill: "#63d9ff" },
  { shape: "polyline", points: [39, 64, 61, 64], color: "blue", width: 3 },
];
const scenes = {
  drawings: [
    { id: "circle", kind: "circle", color: "red", label: "Start here" },
    { id: "arrow", kind: "arrow", color: "yellow", label: "Start countdown" },
    {
      id: "outline",
      kind: "highlight",
      mode: "outline",
      color: "blue",
      label: "Check trajectory",
    },
    { id: "wash", kind: "highlight", mode: "wash", color: "orange" },
    { id: "point", kind: "point", color: "purple", label: "Assign crew" },
    {
      id: "note",
      kind: "text",
      text: "Keep a copy",
      size: 21,
      color: "#73e7c2",
    },
    {
      id: "profile",
      kind: "path",
      color: "blue",
      smooth: true,
      points: [
        [25, 830],
        [110, 818],
        [195, 765],
        [310, 685],
        [390, 670],
        [475, 661],
      ],
    },
    {
      id: "rocket",
      kind: "sketch",
      strokes: rocket,
      label: "Orbiter",
      side: "below",
    },
  ],
  spotlight: [
    {
      id: "wash",
      kind: "highlight",
      mode: "spotlight",
      color: "yellow",
      label: "Check fuel",
    },
  ],
};

const layouts = [
  {
    id: "flow",
    kind: "diagram",
    target: { x: 30, y: 100, w: 420, h: 800 },
    nodes: [
      { id: "s", text: "Open the app", shape: "round" },
      { id: "l", text: "Enter email and password" },
      { id: "q", text: "Correct?", shape: "diamond", color: "blue" },
      { id: "h", text: "Home page", shape: "round", color: "green" },
      { id: "t", text: "Tried three times?", shape: "diamond" },
      { id: "r", text: "重置密码并通过电子邮件发送链接给用户", color: "red" },
    ],
    links: [
      ["s", "l"],
      ["l", "q"],
      ["q", "h", "Yes"],
      ["q", "t", "No"],
      ["t", "l", "No"],
      ["t", "r", "Yes"],
      ["r", "l"],
    ],
  },
  {
    id: "screen",
    kind: "mockup",
    title: "Notes",
    color: "yellow",
    target: { x: 500, y: 100, w: 470, h: 800 },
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
];
// Runs in narrate.html, like inspect().
function inspectLayouts() {
  const rect = (el) => el.getBoundingClientRect();
  const over = (a, b) =>
    a.left < b.right - 1 &&
    b.left < a.right - 1 &&
    a.top < b.bottom - 1 &&
    b.top < a.bottom - 1;
  const nodes = [...document.querySelectorAll("[data-node]")];
  const words = [...document.querySelectorAll("#marks text")];
  const leaves = [...document.querySelectorAll(".mock *")].filter(
    (el) => !el.children.length && el.textContent,
  );
  const found = [];
  for (const list of [nodes, words, leaves])
    list.forEach((a, i) => {
      for (const b of list.slice(i + 1))
        if (over(rect(a), rect(b)))
          found.push(
            (a.textContent || "box") + " / " + (b.textContent || "box"),
          );
    });
  for (const el of [...nodes, ...words, ...leaves]) {
    const r = rect(el);
    if (
      r.left < 0 ||
      r.top < 0 ||
      r.right > innerWidth ||
      r.bottom > innerHeight
    )
      found.push(el.textContent + " outside");
  }
  // The words of a step stay inside its shape.
  nodes.forEach((el) => {
    const n = rect(el);
    const text = words.find((w) => {
      const r = rect(w);
      const x = (r.left + r.right) / 2,
        y = (r.top + r.bottom) / 2;
      return x > n.left && x < n.right && y > n.top && y < n.bottom;
    });
    const r = text && rect(text);
    if (
      !r ||
      r.left < n.left ||
      r.right > n.right ||
      r.top < n.top ||
      r.bottom > n.bottom
    )
      found.push("words of " + el.dataset.node + " don't fit");
  });
  if (nodes.length !== 6 || leaves.length < 10) found.push("parts missing");
  return found;
}

const grid = { width: 2, height: 1, luma: [245, 33] };
function payloads(scene) {
  const step = {
    action: "annotate",
    marks: scene.map((m) =>
      m.kind === "path" ? m : { ...m, target: target(m.id) },
    ),
  };
  check(step);
  const near = Object.values(controls)
    .filter((c) => c[4])
    .map(([x, y, width, height]) => ({ x, y, width, height }));
  return step.marks.map((m) => {
    const { id, kind, label, text, size, side, mode, smooth } = m;
    const points = m.points?.map((p) => ({
      x: (p.x * width) / 1000,
      y: (p.y * height) / 1000,
    }));
    const [x, y, w, h] = controls[id] || [
      points[0].x,
      points.at(-1).y,
      points.at(-1).x - points[0].x,
      points[0].y - points.at(-1).y,
    ];
    const area = {
      x: Math.round((x * 1000) / width),
      y: Math.round((y * 1000) / height),
      w: Math.round((w * 1000) / width),
      h: Math.round((h * 1000) / height),
    };
    return {
      id,
      kind,
      label,
      text,
      size,
      side,
      mode,
      smooth,
      points,
      exact: false,
      box: { x, y, width: w, height: h },
      near: label || text ? near : undefined,
      paint: paint(m, grid, area),
    };
  });
}

// These functions run in narrate.html. Measure the final DOM independently
// of the placement replies (which include labels in their reported bounds).
async function settle() {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  await frame();
  await document.fonts.ready;
  await Promise.all(document.getAnimations().map((a) => a.finished));
  await frame();
  await frame();
}
function inspect(marks) {
  const rect = (el) => el.getBoundingClientRect();
  const groups = [...document.querySelectorAll("#marks > g")];
  const labels = [...document.querySelectorAll(".mark-text")];
  const blocks = [...document.querySelectorAll(".block")];
  const texts = [...labels, ...blocks];
  const targets = marks
    .filter((m) => m.kind !== "path")
    .map((m) => [
      m.id,
      rect(document.querySelector('[data-target="' + m.id + '"]')),
    ]);
  const overlap = (a, b) =>
    a.left < b.right &&
    b.left < a.right &&
    a.top < b.bottom &&
    b.top < a.bottom;
  const collisions = [],
    outside = [],
    covered = [],
    missing = [];
  for (const [i, el] of texts.entries()) {
    const a = rect(el);
    for (const other of texts.slice(i + 1))
      if (overlap(a, rect(other)))
        collisions.push(el.textContent + " / " + other.textContent);
    for (const [id, b] of targets)
      if (overlap(a, b)) covered.push(el.textContent + " over " + id);
    if (
      [el, ...el.querySelectorAll(".ln")]
        .map(rect)
        .some(
          (b) =>
            b.left < 0 ||
            b.top < 0 ||
            b.right > innerWidth ||
            b.bottom > innerHeight ||
            !b.width ||
            !b.height,
        )
    )
      outside.push(el.textContent);
  }
  for (const [i, m] of marks.entries()) {
    if (m.kind !== "text" && !groups[i]?.querySelector("path"))
      missing.push(m.id);
    if (
      (m.label || m.text) &&
      !labels.some((el) => el.textContent === (m.label || m.text))
    )
      missing.push(m.id + " text");
  }
  if (groups.length !== marks.length || blocks.length !== 2)
    missing.push(groups.length + " groups, " + blocks.length + " blocks");
  const results = {
    "rendered marks and narration": missing,
    "text overlap": collisions,
    "text outside viewport": outside,
    "text covering targets": covered,
  };
  const group = (kind) => groups[marks.findIndex((m) => m.kind === kind)];
  if (group("arrow")) {
    const shaft = group("arrow").querySelector("path");
    const tip = shaft
      .getPointAtLength(shaft.getTotalLength())
      .matrixTransform(shaft.getScreenCTM());
    const b = Object.fromEntries(targets).arrow;
    const dx = Math.abs(tip.x - (b.left + b.width / 2)) - b.width / 2;
    const dy = Math.abs(tip.y - (b.top + b.height / 2)) - b.height / 2;
    const distance = Math.abs(
      Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) +
        Math.min(Math.max(dx, dy), 0),
    );
    results["arrow tip within 10 px of edge"] =
      distance <= 10 ? [] : [distance + " px"];
  }
  if (group("circle")) {
    const ring = group("circle").querySelector("path");
    const b = Object.fromEntries(targets).circle;
    const misses = [];
    for (const x of [b.left, b.right])
      for (const y of [b.top, b.bottom]) {
        const p = new DOMPoint(x, y).matrixTransform(
          ring.getScreenCTM().inverse(),
        );
        if (!ring.isPointInFill(p)) misses.push(x + "," + y);
      }
    results["circle encloses all corners"] = misses;
  }
  return results;
}

function arrowPosition() {
  return [
    document.querySelectorAll("#marks > g")[1],
    document.querySelectorAll(".mark-text")[1],
  ].map((el) => {
    const { x, y } = el.getBoundingClientRect();
    return { x, y };
  });
}
async function run() {
  const win = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    focusable: false,
    skipTaskbar: true,
    webPreferences: {
      offscreen: { deviceScaleFactor: scale },
      preload: path.join(__dirname, "../app/preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("render-process-gone", (_, details) => fatal(details.reason));
  wc.on("preload-error", (_, file, error) => fatal(error));
  wc.setFrameRate(30);
  const page = (fn, arg) =>
    wc.executeJavaScript(`(${fn})(${JSON.stringify(arg)})`);
  let seq = 0;
  function send(channel, message) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      function receive(_, reply, placed) {
        if (reply !== id) return;
        clearTimeout(timer);
        wc.ipc.off("layer:placed", receive);
        resolve(placed);
      }
      const timer = setTimeout(() => {
        wc.ipc.off("layer:placed", receive);
        reject(Error("Missing layer:placed for " + message.op + " seq " + id));
      }, 4000);
      wc.ipc.on("layer:placed", receive);
      wc.send(channel, { ...message, seq: id });
    });
  }
  await win.loadFile(path.join(__dirname, "../app/narrate.html"));
  const size = await page(background, controls);
  report(
    "viewport and DPR",
    size[0] === width && size[1] === height && size[2] === scale,
    size.join(", "),
  );
  for (const [name, scene] of Object.entries(scenes)) {
    const marks = payloads(scene);
    for (const mark of marks) {
      const placed = await send("annotate", {
        op: "draw",
        marks: [mark],
        zone: null,
        cursor: null,
      });
      report(
        name + " reply " + mark.id,
        placed?.length === 1 && placed[0].id === mark.id && !!placed[0].box,
        JSON.stringify(placed),
      );
    }
    const narrator = new Narration();
    narrator.seen(grid);
    for (const block of [
      {
        id: "plan",
        x: 170,
        y: 394,
        text: "Review the flight plan before launch.",
      },
      { id: "pad", x: 670, y: 725, text: "All systems are ready for liftoff." },
    ]) {
      const { view } = narrator.apply({ action: "narrate", ...block });
      const placed = await send("narrate", { ...view, zone: null });
      report(
        name + " reply " + block.id,
        placed?.length === 1 && placed[0].id === block.id,
      );
    }
    await page(settle);
    for (const [test, errors] of Object.entries(await page(inspect, marks)))
      report(name + " " + test, !errors.length, errors.join(", "));
    const image = await wc.capturePage(undefined, { stayHidden: true });
    const png = image.toPNG({ scaleFactor: scale });
    const file = name + "-" + scale + "x.png";
    const w = png.readUInt32BE(16),
      h = png.readUInt32BE(20);
    fs.writeFileSync(path.join(output, file), png);
    report(file, w === width * scale && h === height * scale, w + "x" + h);
    // Shift and remove have no reply. A veil(false) acknowledgement is
    // ordered after them and waits for two frames in the renderer.
    if (name === "drawings") {
      const before = await page(arrowPosition);
      const dx = -37,
        dy = 23;
      wc.send("annotate", { op: "shift", ids: ["arrow"], dx, dy });
      await send("annotate", { op: "veil", on: false });
      const after = await page(arrowPosition);
      after.forEach(({ x, y }, i) => {
        const mx = x - before[i].x,
          my = y - before[i].y;
        report(
          "shift arrow " + (i ? "label" : "SVG"),
          Math.abs(mx - dx) < 0.01 && Math.abs(my - dy) < 0.01,
          `expected ${dx},${dy}, got ${mx},${my}`,
        );
      });
    }
    wc.send("annotate", { op: "remove", ids: marks.map((m) => m.id) });
    wc.send("narrate", { op: "clear" });
    await send("annotate", { op: "veil", on: false });
    await page(settle);
    const left = await page(
      () => document.querySelectorAll("#marks > *, .mark-text, .block").length,
    );
    report(name + " remove after fade", left === 0, left + " elements remain");
  }
  // A flowchart and a mock-up, which place their own parts.
  const step = { action: "annotate", marks: structuredClone(layouts) };
  check(step);
  for (const m of step.marks) {
    const t = m.target;
    const placed = await send("annotate", {
      op: "draw",
      marks: [
        {
          ...m,
          side: undefined,
          bar: m.kind === "mockup" ? m.side : undefined,
          box: {
            x: (t.x * width) / 1000,
            y: (t.y * height) / 1000,
            width: (t.w * width) / 1000,
            height: (t.h * height) / 1000,
          },
          paint: paint(m, grid, t),
        },
      ],
      zone: null,
      cursor: null,
    });
    report("layouts reply " + m.id, !!placed?.[0]?.box);
  }
  await page(settle);
  const problems = await page(inspectLayouts);
  report(
    "layouts overlap or leave the screen",
    !problems.length,
    problems.join(", "),
  );
  const picture = await wc.capturePage(undefined, { stayHidden: true });
  fs.writeFileSync(
    path.join(output, "layouts-" + scale + "x.png"),
    picture.toPNG({ scaleFactor: scale }),
  );
  wc.send("annotate", { op: "remove", ids: step.marks.map((m) => m.id) });
  await page(settle);
  const kept = await page(
    () => document.querySelectorAll("#marks > *, .mark-text, .mock").length,
  );
  report("layouts remove after fade", kept === 0, kept + " elements remain");
  await labelled(wc, page, send);
  await crowded(wc, page);
  await oversized(wc, page);
  win.destroy();
}

// Main's side of the drawings, on a display the size of the test window.
function surface(wc) {
  const display = { id: 1, bounds: { x: 0, y: 0, width, height } };
  const drawing = new Drawing({
    shared: () => display,
    displays: () => [display],
    displayFor: () => display,
    layer: async () => ({ send: (channel, m) => wc.send(channel, m) }),
    broadcast: (m) => wc.send("annotate", m),
    changed() {},
    zone: () => null,
    grid: () => grid,
    controls: () => [],
    windowAt: () => null,
    windowRect: () => null,
    removeText: () => [],
  });
  const placed = (_, seq, list) => drawing.placed(seq, list);
  wc.ipc.on("layer:placed", placed);
  return { drawing, stop: () => wc.ipc.off("layer:placed", placed) };
}

// "Draw a rocket and label its parts", as main does it: seven labels in one
// call, one X that takes it all away, and a move that keeps it together.
async function labelled(wc, page, send) {
  const { drawing, stop } = surface(wc);
  const step = {
    action: "annotate",
    marks: [
      {
        kind: "sketch",
        id: "rocket",
        target: { x: 390, y: 220, w: 220, h: 560 },
        strokes: rocket,
      },
      { kind: "text", text: "Parts of a rocket", target: { x: 500, y: 140 } },
      ...[
        ["Nose cone", 50, 12],
        ["Body", 57, 30],
        ["Porthole", 50, 42],
        ["Left fin", 27, 70],
        ["Right fin", 73, 70],
        ["Engine", 50, 70],
        ["Exhaust flame", 50, 85],
      ].map(([label, x, y]) => ({
        kind: "arrow",
        label,
        target: { in: "rocket", x, y },
        color: "blue",
      })),
    ],
  };
  await drawing.apply(step);
  await page(settle);
  const look = async () =>
    page(() => {
      const texts = [...document.querySelectorAll(".mark-text")].map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return { text: el.textContent, left, top, right, bottom };
      });
      const over = (a, b) =>
        a.left < b.right &&
        b.left < a.right &&
        a.top < b.bottom &&
        b.top < a.bottom;
      const { left, top, right, bottom } = document
        .querySelector("#marks > g")
        .getBoundingClientRect();
      const picture = { left, top, right, bottom };
      const bad = texts.flatMap((a, i) => [
        ...texts
          .slice(i + 1)
          .filter((b) => over(a, b))
          .map((b) => a.text + " / " + b.text),
        ...(over(a, picture) ? [a.text + " over the picture"] : []),
        ...(a.left < 0 ||
        a.top < 0 ||
        a.right > innerWidth ||
        a.bottom > innerHeight
          ? [a.text + " outside"]
          : []),
      ]);
      return { count: texts.length, bad, picture };
    });
  const shoot = async (name) =>
    fs.writeFileSync(
      path.join(output, name + "-" + scale + "x.png"),
      (await wc.capturePage(undefined, { stayHidden: true })).toPNG({
        scaleFactor: scale,
      }),
    );
  const first = await look();
  report("labels all drawn", step.drawn && first.count === 8, first.count + "");
  report("labels keep clear", !first.bad.length, first.bad.join(", "));

  // The X: main sends the mouse, the page says when it is on the X.
  const hover = [];
  const heard = (_, on) => hover.push(on);
  wc.ipc.on("annotate:hover", heard);
  const point = async (x, y) => {
    wc.send("annotate", { op: "pointer", x, y });
    await send("annotate", { op: "veil", on: false });
  };
  const p = first.picture;
  const box = drawing.marks.marks.get("rocket").landed;
  const right = ((box.x + box.w) * width) / 1000,
    top = (box.y * height) / 1000;
  await point((p.left + p.right) / 2, (p.top + p.bottom) / 2);
  await shoot("labels");
  await point(right, top);
  await point(5, 5);
  report(
    "only the X takes the mouse",
    JSON.stringify(hover) === "[false,true,false]",
    JSON.stringify(hover),
  );
  await point(right, top);
  const closed = new Promise((resolve) =>
    wc.ipc.once("annotate:close", (_, id) => resolve(id)),
  );
  const mouse = { x: Math.round(right), y: Math.round(top), button: "left" };
  for (const type of ["mouseDown", "mouseUp"])
    wc.sendInputEvent({ type, clickCount: 1, ...mouse });
  const id = await Promise.race([
    closed,
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);
  report("the X names its drawing", id === "rocket", String(id));
  await point();

  drawing.begin();
  await drawing.apply({
    action: "annotate",
    marks: [
      { kind: "move", id: "rocket", target: { x: 60, y: 300, w: 120, h: 300 } },
    ],
  });
  await page(settle);
  const second = await look();
  report("a moved drawing keeps its labels", second.count === 8);
  report("moved labels keep clear", !second.bad.length, second.bad.join(", "));
  await shoot("moved");
  drawing.close("rocket");
  await page(settle);
  const rest = await page(
    () => document.querySelectorAll("#marks > *, .mark-text").length,
  );
  report("the X takes the labels too", rest === 0, rest + " elements remain");
  stop();
  wc.ipc.off("annotate:hover", heard);
}

// "Label my desktop folders and draw mitosis": labels, a picture whose names
// were written over its own circles, and a flowchart asked for on top of it.
const stages = [
  "Prophase",
  "Metaphase",
  "Anaphase",
  "Telophase",
  "Cytokinesis",
];
async function crowded(wc, page) {
  const { drawing, stop } = surface(wc);
  const step = {
    action: "annotate",
    marks: [
      ...["Games", "Photos", "School", "Music"].map((text, i) => ({
        kind: "text",
        text,
        target: { x: 60 + (i % 2) * 90, y: 200 + (i >> 1) * 160 },
      })),
      {
        kind: "sketch",
        id: "cells",
        target: { x: 300, y: 150, w: 400, h: 640 },
        strokes: stages.flatMap((text, i) => [
          { shape: "ellipse", x: 30, y: 10 + i * 20, rx: 11, ry: 8 },
          { shape: "text", text: "XX", x: 30, y: 10 + i * 20, size: 8 },
          { shape: "text", text, x: 34, y: 10 + i * 20, size: 10 },
        ]),
      },
      {
        kind: "diagram",
        id: "steps",
        nodes: stages.map((text) => ({ id: text, text, shape: "round" })),
        links: stages.slice(1).map((to, i) => [stages[i], to]),
      },
    ],
  };
  const said = await drawing.apply(step);
  await page(settle);
  const bad = await page(() => {
    const boxes = (selector) =>
      [...document.querySelectorAll(selector)].map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return { name: el.textContent || "shape", left, top, right, bottom };
      });
    const over = (a, b) =>
      a.left < b.right - 1 &&
      b.left < a.right - 1 &&
      a.top < b.bottom - 1 &&
      b.top < a.bottom - 1;
    const groups = [...document.querySelectorAll("#marks > g")];
    const cells = groups.find(
      (g) =>
        g.querySelector("ellipse, path") && !g.querySelector("[data-node]"),
    );
    cells.id = "cells";
    const words = boxes("#marks text"),
      labels = boxes(".mark-text"),
      nodes = boxes("[data-node]"),
      drawn = boxes("#cells path");
    const names = boxes("#cells text").filter((t) => t.name !== "XX");
    const found = [];
    const compare = (list, others) => {
      for (const a of list)
        for (const b of others)
          if (a !== b && over(a, b)) found.push(a.name + " / " + b.name);
    };
    compare(words, words);
    compare(labels, [...labels, ...words, ...nodes, ...drawn]);
    compare(names, drawn);
    compare(nodes, [...drawn, ...boxes("#cells text")]);
    for (const b of [...words, ...labels, ...nodes, ...drawn])
      if (
        b.left < 0 ||
        b.top < 0 ||
        b.right > innerWidth ||
        b.bottom > innerHeight
      )
        found.push(b.name + " outside");
    if (labels.length !== 4 || nodes.length !== 5 || names.length !== 5)
      found.push("parts missing");
    return found;
  });
  report("a crowded screen keeps clear", !bad.length, bad.join(", "));
  report(
    "the model hears what moved",
    /diagram "steps".*moved from where you asked.*"cells"/.test(said),
    said,
  );
  fs.writeFileSync(
    path.join(output, "crowded-" + scale + "x.png"),
    (await wc.capturePage(undefined, { stayHidden: true })).toPNG({
      scaleFactor: scale,
    }),
  );
  drawing.clear();
  await page(settle);
  stop();
}

// "Add some images to help me understand it": a large sketch near the right
// edge, with no sizes or widths, and words whose x is their start.
async function oversized(wc, page) {
  const { drawing, stop } = surface(wc);
  const cell = { shape: "ellipse", x: 5, w: 36, h: 17, color: "white" };
  const names = [
    "Prophase: DNA condenses",
    "Metaphase: chromosomes line up at the equator",
    "Anaphase: pulled apart to the poles",
  ];
  await drawing.apply({
    action: "annotate",
    marks: [
      {
        kind: "sketch",
        id: "stages",
        target: { x: 560, y: 100, w: 420, h: 800 },
        strokes: [
          { shape: "text", text: "Mitosis, pictured", x: 5, y: 3 },
          ...names.flatMap((text, i) => [
            { ...cell, y: 10 + i * 24, fill: "#dceeff" },
            { shape: "text", text: "X  X", x: 12, y: 18 + i * 24 },
            { shape: "text", text, x: 45, y: 18 + i * 24 },
          ]),
        ],
      },
    ],
  });
  await page(settle);
  const bad = await page(() => {
    const found = [];
    const cells = [...document.querySelectorAll("#marks path[fill^='#']")].map(
      (el) => el.getBoundingClientRect(),
    );
    const words = [...document.querySelectorAll("#marks text")];
    if (cells.length !== 3 || words.length !== 7) found.push("parts missing");
    for (const el of words) {
      const r = el.getBoundingClientRect();
      const size = parseFloat(el.getAttribute("font-size"));
      const name = el.textContent;
      if (
        r.left < 0 ||
        r.top < 0 ||
        r.right > innerWidth ||
        r.bottom > innerHeight
      )
        found.push(name + " outside");
      const letters = name.startsWith("X");
      if (!letters && (size < 12 || size > 32)) found.push(name + " " + size);
      const on = cells.some(
        (c) =>
          r.left < c.right &&
          r.right > c.left &&
          r.top < c.bottom &&
          r.bottom > c.top,
      );
      const within = cells.some((c) => r.left >= c.left && r.right <= c.right);
      if (letters ? !within : on) found.push(name + " misplaced");
    }
    return found;
  });
  report("a large sketch is readable", !bad.length, bad.join(", "));
  fs.writeFileSync(
    path.join(output, "large-" + scale + "x.png"),
    (await wc.capturePage(undefined, { stayHidden: true })).toPNG({
      scaleFactor: scale,
    }),
  );
  stop();
}

async function main() {
  if (!output)
    throw Error(
      "Usage: npx electron scripts/check-drawings.js <output-folder>",
    );
  fs.mkdirSync(output, { recursive: true });
  if (!scale) {
    await Promise.all(scales.map(worker));
    for (const factor of scales)
      fs.rmSync(path.join(root, String(factor)), {
        recursive: true,
        force: true,
        maxRetries: 3,
      });
  } else await run();
  app.exit(failed ? 1 : 0);
}
app.whenReady().then(main).catch(fatal);
