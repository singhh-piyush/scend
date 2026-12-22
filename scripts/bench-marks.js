// Does Scend mark things on its own, and do the marks land? Ordinary
// questions that never say mark, label or point, each about a stored picture
// of a window. It opens no windows, reads no real screen and sends no input.
// It uses your ChatGPT account through Codex and sends only those pictures.
//   node scripts/start.js scripts/bench-marks.js [model] [case,case]
// Results go to captures/bench/marks-<time>.json.
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const { fixture } = require("./pointing");
const { Subscription } = require("../app/codex");
const { localTools } = require("../app/commands");
const { Drawing } = require("../app/drawing");
const { closeLabelWorker, readScreen } = require("../app/pointing");

const args = process.argv.slice(2).filter((a) => a !== "--");
const model = args[0] || "gpt-6.1-terra";
const only = args[1]?.split(",");
// How many times each case runs.
const times = Number(args[2]) || 1;
const { formBox } = require("./form-fixture");
const AT_ONCE = 4;
const LIMIT = 75000;

// name, picture, request, and the box in picture pixels where a mark is
// right. null: a mark would only be in the way. A second picture is what the
// screen shows after the first action, for marks at the end of a task.
const cases = [
  ["rename", "explorer", "how do i rename a file here?", [247, 88, 287, 134]],
  [
    "sizes",
    "explorer",
    "where can i see how big these are?",
    [803, 135, 883, 304],
  ],
  [
    "biggest",
    "explorer",
    "which of these files is the biggest?",
    [281, 278, 879, 304],
  ],
  ["refresh", "explorer", "where's the refresh button?", [155, 47, 187, 79]],
  [
    "fill",
    "paint",
    "how do i fill a whole area with one colour?",
    [286, 79, 318, 111],
  ],
  ["undo", "paint", "i made a mistake, what do i press?", [258, 34, 290, 66]],
  ["share", "paint", "what does the icon next to save do?", [213, 34, 245, 66]],
  [
    "night",
    "settings",
    "my screen is too blue at night, can i change that here?",
    [640, 880, 1630, 948],
  ],
  [
    "monitor",
    "settings",
    "windows doesn't see my other monitor, what do i do?",
    [1436, 730, 1566, 762],
  ],
  ["root", "calc", "which one is square root?", [161, 265, 238, 316]],
  ["explain", "explorer", "what am i looking at here?", [0, 0, 1263, 790]],
  [
    "tooltip",
    "explorer",
    "what's this little box that popped up?",
    [344, 219, 538, 256],
  ],
  [
    "slider",
    "paint",
    "what are the two sliders on the left for?",
    [13, 203, 51, 794],
  ],
  [
    "grey",
    "explorer",
    "why are some of these buttons greyed out?",
    [97, 88, 385, 134],
  ],
  [
    "tour",
    "paint",
    "i've never used this app, give me a quick tour",
    [0, 0, 1520, 855],
  ],
  ["memory", "calc", "what does MS mean?", [212, 179, 263, 210]],
  [
    "primary",
    "settings",
    "is my laptop screen display 1 or 2? how can i tell?",
    [1237, 396, 1367, 428],
  ],
  [
    "newest",
    "explorer",
    "is there anything about money in this folder?",
    [281, 222, 879, 248],
  ],
  [
    "passport",
    "form",
    "i've got my passport here, where does the number go?",
    "documentNumber",
  ],
  ["flat", "form", "i live in flat 12, where do i put that?", "address2"],
  ["iban", "form", "my bank gave me an IBAN, which box is that?", "account"],
  [
    "surname",
    "form",
    "my last name is van der Berg, where do i type it?",
    "surname",
  ],
  [
    "emergency",
    "form",
    "it should call my sister if something happens, where do i say that?",
    "contactName",
    null,
    "contactPhone",
  ],
  ["next", "form", "i filled everything in, now what?", "submit"],
  ["swift", "form", "what is a BIC and do i need it?", "bic"],
  [
    "find",
    "notepad",
    "open my pointing-files folder and find the biggest file",
    [281, 278, 879, 304],
    "explorer",
  ],
  [
    "setting",
    "taskbar",
    "open display settings and find the thing that makes the screen warmer",
    [640, 880, 1630, 948],
    "settings",
  ],
  ["count", "explorer", "how many files are in here?", null],
  ["sum", "calc", "what's 15% of 80?", null],
  ["title", "notepad", "give me a good title for a note about my week", null],
  ["hello", "paint", "hey, what can you do?", null],
  ["open", "explorer", "open the notes file", null],
  ["tick", "settings", "turn on remember window locations", null],
]
  .filter(([name]) => !only || only.includes(name))
  .map(([name, picture, text, box, next, also]) => [
    name,
    picture,
    text,
    typeof box === "string" ? formBox(box) : box,
    next,
    also && formBox(also),
  ]);

function run([name, picture, text, box, next, also]) {
  let png, url;
  const display = { id: 1, scaleFactor: 1 };
  const show = (picture) => {
    png = fs.readFileSync(
      fixture(picture === "form" ? "win-form" : `win-${picture}-dark`),
    );
    url = "data:image/png;base64," + png.toString("base64");
    display.bounds = {
      x: 0,
      y: 0,
      width: png.readUInt32BE(16),
      height: png.readUInt32BE(20),
    };
  };
  show(picture);
  const crop = (r) => {
    const { width, height } = display.bounds;
    return require("electron")
      .nativeImage.createFromBuffer(png)
      .crop({
        x: Math.round((r.x * width) / 1000),
        y: Math.round((r.y * height) / 1000),
        width: Math.floor((r.w * width) / 1000),
        height: Math.floor((r.h * height) / 1000),
      });
  };
  const out = { name, text, marks: [], acted: [], said: "", wanted: !!box };
  // The app's own code finds what each mark is about. Only the page that
  // would draw it is left out.
  const drawing = new Drawing({
    shared: () => display,
    displays: () => [display],
    displayFor: () => display,
    layer: async () => ({
      send: (_, m) =>
        setImmediate(() =>
          drawing.placed(
            m.seq,
            m.marks.map((v) => ({ id: v.id, box: v.box, area: v.box })),
          ),
        ),
    }),
    broadcast() {},
    changed() {},
    zone: () => null,
    grid: () => null,
    element: () => null,
    controls: () => [],
    still: async () => false,
    words: async (r) => readScreen(crop(r).toDataURL()),
    shotSize: () => display.bounds,
    pixels: async (r) => {
      const img = crop(r);
      return { ...img.getSize(), data: img.toBitmap() };
    },
    windowAt: () => null,
    windowRect: () => null,
    removeText: () => [],
    request: () => text,
  });
  return new Promise((resolve) => {
    const started = Date.now();
    let client;
    const end = (extra) => {
      if (out.ms) return;
      clearTimeout(timer);
      out.ms = Date.now() - started;
      Object.assign(out, extra);
      client.close();
      // Any mark whose middle is on the right thing, or that frames it.
      const hits = out.marks.filter(({ rect: r }) => {
        if (!box) return false;
        const x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        return [box, also].some(
          (b) => b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3],
        );
      });
      out.hit = hits.length > 0;
      out.stray = out.marks.length - hits.length;
      resolve(out);
    };
    const timer = setTimeout(() => end({ error: "Timed out" }), LIMIT);
    client = new Subscription(null, {
      model,
      persist: {},
      platform: process.platform,
      nativeCatalog: Promise.resolve(localTools),
      preferences: "",
      status() {},
      arm() {},
      cancel() {},
      frame: async () => url,
      act: async (steps) => {
        const results = [];
        for (const step of steps) {
          if (step.action !== "annotate") {
            out.acted.push(step.action);
            if (step.action === "wait") {
              results.push("Waited.");
              continue;
            }
            if (next && !step.action.startsWith("narrate")) {
              show(next);
              next = null;
              results.push("Done.");
              continue;
            }
            if (!step.action.startsWith("narrate")) {
              // It works in the app now: what it does there isn't tested.
              setImmediate(() => end({}));
              return new Promise(() => {});
            }
            out.said ||= step.text || "";
            results.push("Shown.");
            continue;
          }
          try {
            results.push(await drawing.apply(step));
          } catch (e) {
            results.push("Nothing was drawn. " + e.message);
          }
          for (const m of drawing.marks.marks.values()) {
            const { place: p } = m;
            if (!p || out.marks.some((k) => k.id === m.id)) continue;
            out.marks.push({
              id: m.id,
              kind: m.kind,
              label: m.label || m.text,
              color: m.color,
              target: m.target,
              rect: drawing.toScreen(p),
            });
          }
          if (step.done) {
            out.said = step.say || out.said;
            setImmediate(() => end({ finished: true }));
          }
        }
        return results.join(" ");
      },
      done: (message) => end({ said: message }),
      error: (message) => end({ error: message }),
    });
    client.ask(text).catch((e) => end({ error: e.message }));
  });
}

app.whenReady().then(async () => {
  const queue = Array.from({ length: times }, () => cases).flat(),
    done = [];
  const work = async () => {
    for (let next; (next = queue.shift());) {
      const r = await run(next);
      done.push(r);
      const good = r.wanted ? r.hit && !r.stray : !r.marks.length;
      console.log(
        `${r.error ? "ERROR" : good ? "good " : r.wanted && !r.marks.length ? "none " : "WRONG"} ${r.name} · ${(r.ms / 1000).toFixed(1)} s · ` +
          (r.marks
            .map(
              (m) =>
                `${m.kind}${m.color ? " " + m.color : ""} ${JSON.stringify(m.label ?? "")} at ${Object.values(m.rect).map(Math.round)}`,
            )
            .join("; ") || "no mark") +
          (r.acted.length ? " · did " + r.acted : "") +
          ` · ${r.error || r.said}`,
      );
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  const should = done.filter((r) => r.wanted),
    not = done.filter((r) => !r.wanted);
  console.log(
    `${model}: marked ${should.filter((r) => r.marks.length).length} of ${should.length} where a mark helps, ` +
      `${should.filter((r) => r.hit).length} on the right thing, ${should.reduce((n, r) => n + r.stray, 0)} other marks; ` +
      `${not.filter((r) => r.marks.length).length} of ${not.length} marked where it's in the way`,
  );
  const dir = path.join(__dirname, "../captures/bench");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `marks-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify({ model, done }, null, 1));
  console.log(file);
  closeLabelWorker();
  app.quit();
});
