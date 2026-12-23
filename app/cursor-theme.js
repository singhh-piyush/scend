// Scend's agent cursor theme for Cua Driver: Cua's arrow in the colour the
// person picks, black by default, with a thin white outline and no glow. The
// same in both app themes.
//
// The default colour ships compiled (packaging/cua, scripts/cursor-theme.js).
// Any other one is built on this computer when it is first used (cua.js).
const zlib = require("node:zlib");

const { token } = require("./tokens");

const accents = [
  "black",
  "pink",
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "violet",
];
const defaultAccent = "black";
// A named colour (--cursor-* in tokens.css) or the person's own hex colour.
// Anything else falls back to the default, also "none", the plain arrow of
// before.
const cursorAccent = (value) =>
  accents.includes(value)
    ? value
    : /^#[0-9a-f]{6}$/i.test(value)
      ? value.toLowerCase()
      : defaultAccent;
const accentColor = (accent) =>
  accents.includes(accent) ? token("cursor-" + accent) : accent;
// Installed themes are looked up by id. Change the number with the drawing,
// or people who have the old one installed keep it.
const themeId = (accent) =>
  "app.scend.cursor4." + accentColor(cursorAccent(accent)).replace("#", "");

const canvas = 128;
const fps = 30;
const actions = [
  "idle",
  "observe",
  "click",
  "drag",
  "scroll",
  "text",
  "key",
  "navigate",
  "app",
  "transfer",
  "record",
  "system",
];

// Cua Driver's own arrow, in the canvas of its default theme (0.82.1,
// cursor-overlay/assets/build_default_theme.py; MIT, Copyright (c) 2025 Cua
// AI, Inc., notice in packaging/cua/LICENSE.md). Its left edge stands
// upright, so it stays sharp. The tip is the point that clicks.
const hotspot = [55, 30];
const border = 5; // 1.6 px at 100 % scaling, where the canvas is 42 px wide
// Each point: x, y, then the tangents in and out, relative to the point.
const outline = [
  [55, 30, 0, 0, -5.89, -4.27],
  [39.96, 36.23, 1.8, -7.86, 0, 0],
  [40.2, 96.98, 0, 0, 0.08, 8.54],
  [52.07, 102.36, -6.15, 5.21, 0, 0],
  [67.37, 86.65, 0, 0, 3.25, -3.07],
  [78.91, 81.27, -4.44, 0.51, 0, 0],
  [93.52, 79.14, 0, 0, 7.95, -1.36],
  [97.02, 66.58, 5.55, 5.21, 0, 0],
];
const shape = {
  ty: "sh",
  ks: {
    a: 0,
    k: {
      i: outline.map((p) => p.slice(2, 4)),
      o: outline.map((p) => p.slice(4)),
      v: outline.map((p) => p.slice(0, 2)),
      c: true,
    },
  },
};
const color = (rgb) => ({ a: 0, k: [...rgb, 1] });
const fill = (rgb) => ({
  ty: "fl",
  c: color(rgb),
  o: { a: 0, k: 100 },
  r: 1,
});
const stroke = (rgb, width) => ({
  ty: "st",
  c: color(rgb),
  o: { a: 0, k: 100 },
  w: { a: 0, k: width },
  lj: 2,
  lc: 2,
});

// A click dips the arrow to 82 % around its tip and springs back
// (ease-out-expo for the return).
function transform(click) {
  const s = click
    ? {
        a: 1,
        k: [
          {
            t: 0,
            s: [100, 100, 100],
            o: { x: [0.45], y: [0] },
            i: { x: [0.55], y: [1] },
          },
          {
            t: 3,
            s: [82, 82, 100],
            o: { x: [0.16], y: [1] },
            i: { x: [0.3], y: [1] },
          },
          { t: 12, s: [100, 100, 100] },
        ],
      }
    : { a: 0, k: [100, 100, 100] };
  return {
    o: { a: 0, k: 100 },
    r: { a: 0, k: 0 },
    p: { a: 0, k: [...hotspot, 0] },
    a: { a: 0, k: [...hotspot, 0] },
    s,
  };
}

function animation(name, accent) {
  const click = name === "click";
  const end = click ? 13 : 2;
  const hex = accentColor(accent);
  const rgb = [1, 3, 5].map(
    (i) => +(parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4),
  );
  const layer = (index, nm, shapes) => ({
    ty: 4,
    ind: index,
    nm,
    ip: 0,
    op: end,
    st: 0,
    sr: 1,
    ks: transform(click),
    shapes,
  });
  // The first layer is drawn on top.
  return {
    v: "5.12.2",
    fr: fps,
    ip: 0,
    op: end,
    w: canvas,
    h: canvas,
    nm: name,
    ddd: 0,
    assets: [],
    layers: [
      layer(1, "Outline", [shape, stroke([1, 1, 1], border)]),
      layer(2, "Fill", [shape, fill(rgb)]),
    ],
  };
}

const files = (accent) => ({
  "manifest.json": {
    version: "2",
    animations: actions.map((id) => ({ id })),
  },
  "cua/theme.json": {
    schema: "cua.cursor-theme/2",
    id: themeId(accent),
    name: "Scend",
    version: "4.0.0",
    author: "Cua AI, Inc. and Scend contributors",
    license: "MIT",
    compatibility: { profile: "cua-driver-actions-v2", semantics: 2 },
    canvas: { width: canvas, height: canvas, fps },
    hotspot: { x: hotspot[0], y: hotspot[1] },
    actions: Object.fromEntries(
      actions.map((id) => [id, { animation: id, still_frame: 0 }]),
    ),
  },
  ...Object.fromEntries(
    actions.map((id) => ["a/" + id + ".json", animation(id, accent)]),
  ),
});

// A plain, stored (uncompressed) ZIP with a fixed date, so the same input
// always gives the same bytes.
function zip(entries) {
  const local = [],
    central = [];
  let offset = 0;
  for (const [name, value] of entries) {
    const data = Buffer.from(JSON.stringify(value));
    const crc = zlib.crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(0x5a21, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(Buffer.byteLength(name), 26);
    local.push(header, Buffer.from(name), data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(0x5a21, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(Buffer.byteLength(name), 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, Buffer.from(name));
    offset += 30 + Buffer.byteLength(name) + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

const cursorLottie = (accent) =>
  zip(Object.entries(files(cursorAccent(accent))));

module.exports = { defaultAccent, cursorAccent, themeId, cursorLottie };
