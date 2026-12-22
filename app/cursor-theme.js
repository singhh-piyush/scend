// Scend's agent cursor theme for Cua Driver: a soft arrow, white with a thin
// black border in both app themes, and a slight glow in the accent colour
// the person picks. On a click the arrow dips to 82 % and back; Cua draws
// the ripple.
//
// The default accent ships compiled (packaging/cua, scripts/cursor-theme.js).
// Any other one is built on this computer when it is first used (cua.js).
const zlib = require("node:zlib");

const { token } = require("./tokens");

const accents = [
  "pink",
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "violet",
];
const defaultAccent = "pink";
// A named glow (--cursor-* in tokens.css), the person's own hex colour, or
// "none" for the plain shadow. Anything else falls back to the default.
const cursorAccent = (value) =>
  value === "none" || accents.includes(value)
    ? value
    : /^#[0-9a-f]{6}$/i.test(value)
      ? value.toLowerCase()
      : defaultAccent;
const glowColor = (accent) =>
  accents.includes(accent) ? token("cursor-" + accent) : accent;
// Installed themes are looked up by id. Change the number with the drawing,
// or people who have the old one installed keep it.
const themeId = (accent) =>
  "app.scend.cursor2." + glowColor(cursorAccent(accent)).replace("#", "");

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

// The arrow from docs/design Cursor.dc.html (a 26 × 28 box) as Lottie vertices with
// in and out tangents relative to each vertex.
const arrow = {
  v: [
    [4.2, 3.1],
    [5.6, 1.6],
    [22.7, 8.9],
    [22.6, 11],
    [15.7, 13],
    [14.8, 13.8],
    [11.8, 20.4],
    [9.6, 20.4],
  ],
  i: [
    [0, 0],
    [-1, -0.4],
    [0, 0],
    [1, -0.3],
    [0, 0],
    [0.2, -0.4],
    [0, 0],
    [0.4, 1],
  ],
  o: [
    [-0.5, -0.9],
    [0, 0],
    [1, 0.4],
    [0, 0],
    [-0.4, 0.1],
    [0, 0],
    [-0.4, 1],
    [0, 0],
  ],
};
// The tip in the same box, and where it sits on the canvas.
const tip = [4.3, 2];
const hotspot = [22, 17];
const scale = 3.9;
const at = ([x, y]) => [
  +(hotspot[0] + (x - tip[0]) * scale).toFixed(2),
  +(hotspot[1] + (y - tip[1]) * scale).toFixed(2),
];
const by = ([x, y]) => [+(x * scale).toFixed(2), +(y * scale).toFixed(2)];

function shape(offset = [0, 0]) {
  return {
    ty: "sh",
    ks: {
      a: 0,
      k: {
        i: arrow.i.map(by),
        o: arrow.o.map(by),
        v: arrow.v.map((p) => {
          const [x, y] = at(p);
          return [x + offset[0], y + offset[1]];
        }),
        c: true,
      },
    },
  };
}
const color = (c, alpha = 1) => ({
  a: 0,
  k: [...(Array.isArray(c) ? c : [c, c, c]), alpha],
});
const fill = (c, alpha) => ({
  ty: "fl",
  c: color(c, alpha),
  o: { a: 0, k: 100 },
  r: 1,
});
const stroke = (c, alpha, width, opacity = 100) => ({
  ty: "st",
  c: color(c, alpha),
  o: { a: 0, k: opacity },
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

// The glow: wide, faint strokes of the accent under the arrow, widest last.
// It is part of the drawing, so it costs nothing while the cursor moves.
const glow = [
  [16, 10],
  [13, 16],
  [10, 22],
  [7, 28],
  [5, 34],
];
function under(accent) {
  if (accent === "none")
    return [
      ["Shadow edge", [shape([0, 6]), stroke(0, 0.14, 10)]],
      ["Shadow", [shape([0, 5]), fill(0, 0.3)]],
    ];
  const hex = glowColor(accent);
  const rgb = [1, 3, 5].map(
    (i) => +(parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4),
  );
  return glow.map(([opacity, width], i) => [
    "Glow " + (i + 1),
    [shape(), stroke(rgb, 1, width, opacity)],
  ]);
}

function animation(name, accent) {
  const click = name === "click";
  const end = click ? 13 : 2;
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
      layer(1, "Outline", [shape(), stroke(0, 1, 4.6)]),
      layer(2, "Fill", [shape(), fill(0.98, 1)]),
      ...under(accent).map(([nm, shapes], i) => layer(i + 3, nm, shapes)),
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
    version: "2.0.0",
    author: "Scend contributors",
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
