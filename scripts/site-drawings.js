// Draws the pictures on the website with Scend's own drawing code and saves
// each one as an SVG that knows when every line starts and how long it takes.
// The pictures are annotate steps, the same ones a model sends, and they pass
// the same checks. Off screen: it shows no window and sends no input.
//   npx electron scripts/site-drawings.js
// The screen must be at least as large as the largest picture, or that one
// shrinks. With Xvfb: xvfb-run -a -s "-screen 0 2000x1200x24" npx electron ...
// Edit scripts/site-drawings.json, then run this again.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { check } = require("../app/annotate");
const { Drawing } = require("../app/drawing");

const output = path.join(__dirname, "../site/drawings");
const pictures = require("./site-drawings.json");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "site-drawings-"));
app.setPath("userData", profile);
app.disableHardwareAcceleration();
app.on("window-all-closed", () => {});

// Runs in narrate.html, right after a picture arrived: its marks and labels
// as SVG, with the times of the app's own animations.
function read({ width, height, area }) {
  const n = (v) => Math.round(v * 10) / 10;
  const text = (s) => s.replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const times = (el) => {
    const effect = el.getAnimations()[0]?.effect;
    if (!effect) return "";
    const { delay, duration } = effect.getTiming();
    const draws = effect
      .getKeyframes()
      .some((k) => k.strokeDashoffset !== undefined);
    return ` class="${draws ? "line" : "show"}" style="--at:${Math.round(delay)}ms;--ms:${Math.round(duration)}ms"${draws ? ' pathLength="1"' : ""}`;
  };
  const kept = [
    "d",
    "fill",
    "stroke",
    "stroke-width",
    "stroke-opacity",
    "stroke-linecap",
    "stroke-linejoin",
    "x",
    "y",
    "font-size",
    "font-weight",
    "text-anchor",
    "dominant-baseline",
    "paint-order",
  ];
  const attributes = (el) =>
    kept
      .filter((name) => el.hasAttribute(name))
      .map((name) => {
        const value = el.getAttribute(name);
        return ` ${name}="${isNaN(value) ? text(value) : n(+value)}"`;
      })
      .join("");
  const one = (el) =>
    `<${el.localName}${attributes(el)}${times(el)}>${[...el.childNodes]
      .map((c) => (c.nodeType === 3 ? text(c.data) : one(c)))
      .join("")}</${el.localName}>`;
  let body = [...document.querySelectorAll("#marks > g")]
    .flatMap((g) => [...g.children])
    .map(one)
    .join("\n");
  // Labels come once the picture is there, one after the other.
  [...document.querySelectorAll(".mark-text")].forEach((el) => {
    const style = getComputedStyle(el);
    const box = {
      x: el.offsetLeft,
      y: el.offsetTop,
      w: el.offsetWidth,
      h: el.offsetHeight,
    };
    const ink = getComputedStyle(el.querySelector(".ink")).backgroundColor;
    body += `\n<g class="show label" style="--at:0ms;--ms:240ms"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${n(parseFloat(style.borderRadius))}" fill="${ink}"></rect><text x="${n(box.x + box.w / 2)}" y="${n(box.y + box.h / 2)}" fill="${style.color}" font-size="${n(parseFloat(style.fontSize))}" font-weight="600" text-anchor="middle" dominant-baseline="central">${text(el.innerText.trim())}</text></g>`;
  });
  const [x, y, w, h] = area || [0, 0, width, height];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" font-family="Geist, system-ui, sans-serif" font-weight="550">\n${body}\n</svg>\n`;
}

async function draw({ id, width, height, area, light = 245, marks }) {
  const win = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    frame: false,
    transparent: true,
    show: false,
    webPreferences: {
      offscreen: true,
      preload: path.join(__dirname, "../app/preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  await win.loadFile(path.join(__dirname, "../app/narrate.html"));
  await wc.executeJavaScript("document.fonts.ready.then(() => {})");
  const display = { id: 1, bounds: { x: 0, y: 0, width, height } };
  const drawing = new Drawing({
    shared: () => display,
    displays: () => [display],
    displayFor: () => display,
    layer: async () => ({ send: (channel, m) => wc.send(channel, m) }),
    broadcast: (m) => wc.send("annotate", m),
    changed() {},
    zone: () => null,
    grid: () => ({ width: 1, height: 1, luma: [light] }),
    controls: () => [],
    windowAt: () => null,
    windowRect: () => null,
    removeText: () => [],
  });
  wc.ipc.on("layer:placed", (_, seq, list) => drawing.placed(seq, list));
  const step = { action: "annotate", marks: structuredClone(marks) };
  check(step);
  const said = await drawing.apply(step);
  const svg = await wc.executeJavaScript(
    `(${read})(${JSON.stringify({ width, height, area })})`,
  );
  fs.writeFileSync(path.join(output, id + ".svg"), svg);
  console.log(id, Math.round(svg.length / 1024) + " KB", said);
  win.destroy();
}

app.whenReady().then(async () => {
  try {
    fs.mkdirSync(output, { recursive: true });
    for (const picture of pictures) await draw(picture);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
