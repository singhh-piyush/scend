// Drawing on the screen: point, arrow, circle, highlight, path, text,
// sketch, diagram and mockup. Main checks what the model asked for, finds what it is about,
// decides how long it stays and in which colour. app/annotate-view.js draws
// it. Marks are pictures only: nothing here sends input to any app.
//  - Positions are 0 to 1000 on each axis of the shared display.
//  - A mark is tied to a control or to words on screen where possible, so it
//    lands on them exactly and follows their window.
//  - Text the model writes, or reads on screen, stays data.
const fs = require("node:fs");
const {
  COLORS,
  color,
  ink,
  against,
  contrast,
  outline,
  alike,
  textTone,
} = require("./ink");
const { clean, greys, tone } = require("./narrate");

const KINDS = [
  "point",
  "arrow",
  "circle",
  "highlight",
  "path",
  "text",
  "sketch",
  "diagram",
  "mockup",
  "move",
  "clear",
];
// Marks that say "look here".
const POINTING = new Set(["point", "arrow", "circle", "highlight"]);
// Pictures. Labels and pointers on one belong to it.
const PICTURES = new Set(["sketch", "diagram", "mockup", "path"]);
const UNTIL = ["auto", "next_action", "task_end", "manual"];
const SHAPES = ["polyline", "polygon", "ellipse", "arc", "text"];
const MAX = {
  // A picture with its title, labels and arrows fits in one call.
  call: 24, // marks in one call
  marks: 80, // on screen
  labels: 40,
  points: 128,
  strokes: 40,
  nodes: 24,
  links: 40,
  parts: 60,
  label: 80,
  step: 200, // words in a step of a flowchart
  text: 240,
};
const NODES = ["box", "round", "diamond", "circle"];
// Where a picture or a diagram goes when the model gives no place.
const MIDDLE = { x: 500, y: 450 };
const WIDE = { x: 200, y: 110, w: 600, h: 700 };
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/;

// Text cut to a length ends at a word, and shows that it was cut.
function short(text, max) {
  const all = clean(text, 2000);
  if (all.length <= max) return all;
  const cut = all.slice(0, max - 1);
  return cut.replace(/\s+\S{0,24}$/u, "").trimEnd() + "…";
}
const finite = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const object = (v) => v && typeof v === "object" && !Array.isArray(v);

// Models write the same list of points in several ways.
function points(value, max = 1000, slack = 0) {
  let list = value;
  if (typeof list === "string") list = list.match(/-?\d+(?:\.\d+)?/g) || [];
  if (!Array.isArray(list)) throw Error("points is a list of [x, y] pairs.");
  if (list.every((v) => typeof v === "number" || typeof v === "string")) {
    const flat = list.map(Number);
    if (flat.length % 2) throw Error("points needs an x and a y for each.");
    list = flat.flatMap((v, i) => (i % 2 ? [] : [[v, flat[i + 1]]]));
  }
  const out = list.map((p) =>
    Array.isArray(p) ? { x: +p[0], y: +p[1] } : { x: +p?.x, y: +p?.y },
  );
  if (out.length < 2) throw Error("points needs at least two points.");
  if (out.length > MAX.points)
    throw Error(`points takes up to ${MAX.points} points.`);
  const near = (v) => finite(v, -slack, max + slack);
  if (!out.every((p) => near(p.x) && near(p.y)))
    throw Error(`Every point is 0 to ${max} on each axis.`);
  const edge = (v) => Math.max(0, Math.min(max, v));
  return out.map((p) => ({ x: edge(p.x), y: edge(p.y) }));
}

// What a mark is about: a control, words on screen, or a place.
function target(value, what = "target") {
  let t = value;
  if (typeof t === "string") t = { text: t };
  if (Array.isArray(t)) t = { x: t[0], y: t[1], w: t[2], h: t[3] };
  if (!object(t)) throw Error(`Give a ${what}: text, element, or x and y.`);
  const out = {};
  if (t.in != null) {
    if (
      typeof t.in !== "string" ||
      !finite(t.x, 0, 100) ||
      !finite(t.y, 0, 100)
    )
      throw Error(
        `${what} in is the id of a picture, with x and y 0 to 100 in its own frame.`,
      );
    return { in: t.in, x: t.x, y: t.y };
  }
  if (t.element != null) {
    if (typeof t.element !== "string" || !t.element || t.element.length > 200)
      throw Error("element is an element_token from get_window_state.");
    out.element = t.element;
  }
  if (t.text != null) {
    const text = clean(t.text, 96);
    if (!text) throw Error(`${what} text is empty.`);
    out.text = text;
  }
  // The edges of an area. Models mix up a corner and a middle in x,y,w,h.
  if (t.box != null) {
    const [left, top, right, bottom] = Array.isArray(t.box)
      ? t.box.map(Number)
      : [t.box.left, t.box.top, t.box.right, t.box.bottom];
    if (
      ![left, top, right, bottom].every((v) => finite(v, 0, 1000)) ||
      right <= left ||
      bottom <= top
    )
      throw Error(`${what} box is [left, top, right, bottom], 0 to 1000.`);
    t = { ...t, x: left, y: top, w: right - left, h: bottom - top };
  }
  if (t.x != null || t.y != null) {
    if (!finite(t.x, 0, 1000) || !finite(t.y, 0, 1000))
      throw Error(`${what} x and y are 0 to 1000.`);
    Object.assign(out, { x: t.x, y: t.y });
    if (t.w != null || t.h != null) {
      if (!(t.w > 0 && t.h > 0) || t.x + t.w > 1000 || t.y + t.h > 1000)
        throw Error(`${what} w and h must fit on the screen.`);
      Object.assign(out, { w: t.w, h: t.h });
    }
  }
  if (!Object.keys(out).length)
    throw Error(`Give a ${what}: text, element, or x and y.`);
  return out;
}

// A screen or page as a list of parts, top to bottom. The layer page lays
// them out, so nothing needs a position.
const PARTS = [
  "heading",
  "text",
  "input",
  "button",
  "link",
  "checkbox",
  "image",
  "list",
  "tabs",
  "divider",
  "row",
  "card",
];
const FRAMES = { window: 640, page: 760, phone: 300 };
function parts(value, count, depth = 0) {
  if (!Array.isArray(value)) throw Error("parts is a list.");
  return value.flatMap((v) => {
    if (++count.n > MAX.parts)
      throw Error(`A mockup takes up to ${MAX.parts} parts.`);
    const part = typeof v === "string" ? { type: "text", text: v } : v;
    const type = String(part?.type || "").toLowerCase();
    if (!PARTS.includes(type))
      throw Error(`A part's type is ${PARTS.join(", ")}.`);
    const out = { type };
    const text = clean(part.text ?? part.label ?? "", MAX.label * 2);
    if (text) out.text = text;
    if (Array.isArray(part.items))
      out.items = part.items
        .slice(0, 12)
        .map((i) => clean(typeof i === "string" ? i : (i?.text ?? ""), 80))
        .filter(Boolean);
    if (type === "row" || type === "card") {
      if (depth > 2) throw Error("row and card go three deep at most.");
      out.parts = parts(part.parts ?? out.items ?? [], count, depth + 1);
    } else if (!["image", "divider"].includes(type) && !text && !out.items)
      return []; // nothing to show
    return [out];
  });
}
function screenOf(value) {
  const count = { n: 0 };
  const out = {
    frame: Object.hasOwn(FRAMES, value.frame) ? value.frame : "window",
    parts: parts(value.parts, count),
  };
  if (!out.parts.length) throw Error("A mockup needs parts.");
  if (Array.isArray(value.side) && value.side.length)
    out.side = parts(value.side, count);
  const title = clean(value.title ?? "", 60);
  if (title) out.title = title;
  return out;
}

// The steps of a flowchart and what leads to what. Models write links as
// objects or as [from, to, text], and name a step by its id or its words.
function chart(value) {
  const list = value.nodes;
  if (!Array.isArray(list) || !list.length || list.length > MAX.nodes)
    throw Error(`A diagram needs 1 to ${MAX.nodes} nodes.`);
  const byName = new Map();
  const nodes = list.map((v, i) => {
    const node = typeof v === "string" ? { text: v } : v;
    if (!object(node)) throw Error("Each node has an id and text.");
    const text = short(node.text ?? node.label ?? node.id ?? "", MAX.step);
    if (!text) throw Error(`Node ${i + 1} needs text.`);
    const name = String(node.id ?? text);
    if (byName.has(name))
      throw Error(`Two nodes are called "${clean(name, 40)}".`);
    const out = { id: "n" + i, text, shape: "box" };
    if (NODES.includes(node.shape)) out.shape = node.shape;
    const tint = color(node.color);
    if (tint) out.color = tint;
    byName.set(name, out.id);
    return out;
  });
  for (const node of nodes)
    if (!byName.has(node.text)) byName.set(node.text, node.id);
  const joins = value.links ?? [];
  if (!Array.isArray(joins) || joins.length > MAX.links)
    throw Error(`links takes up to ${MAX.links} links.`);
  const links = joins.map((v, i) => {
    const link = Array.isArray(v) ? { from: v[0], to: v[1], text: v[2] } : v;
    const from = byName.get(String(link?.from)),
      to = byName.get(String(link?.to));
    if (!from || !to)
      throw Error(`Link ${i + 1}: from and to must be ids of nodes.`);
    if (from === to) throw Error(`Link ${i + 1}: a step can't lead to itself.`);
    const text = clean(link.text ?? link.label ?? "", 32);
    return { from, to, ...(text && { text }) };
  });
  return {
    nodes,
    links,
    ...(["down", "right"].includes(value.direction) && {
      direction: value.direction,
    }),
  };
}

function stroke(value) {
  if (!object(value)) throw Error("Each stroke is an object with a shape.");
  let s = value;
  let shape = String(s.shape || "").toLowerCase();
  if (shape === "line") shape = "polyline";
  if (shape === "circle") {
    shape = "ellipse";
    s = { ...s, rx: s.r ?? s.rx, ry: s.r ?? s.ry ?? s.rx };
  }
  const box = (v) => finite(v, 0, 100);
  if (shape === "rect") {
    const { x, y, w, h } = s;
    if (![x, y, x + w, y + h].every(box) || !(w > 0 && h > 0))
      throw Error("A rect stroke needs x, y, w and h, 0 to 100.");
    shape = "polygon";
    s = {
      ...s,
      rect: { x, y, w, h },
      points: [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
    };
  }
  if (!SHAPES.includes(shape))
    throw Error(`A stroke's shape is ${SHAPES.join(", ")}.`);
  const out = { shape, color: color(s.color) };
  if (s.fill != null && s.fill !== false && s.fill !== "none")
    out.fill = s.fill === true ? out.color || "accent" : color(s.fill);
  if (s.width != null) {
    if (!finite(s.width, 0, 100)) throw Error("Stroke width is 0.5 to 20.");
    // A little too thin or thick is no reason to send the drawing again.
    out.width = Math.max(0.5, Math.min(20, s.width));
  }
  if (shape === "text") {
    out.text = short(s.text, MAX.label);
    if (!out.text || !box(s.x) || !box(s.y))
      throw Error("A text stroke needs text, x and y.");
    Object.assign(out, { x: s.x, y: s.y });
    if (s.size != null) out.size = Math.max(2, Math.min(40, +s.size || 10));
    if (["left", "center"].includes(s.align)) out.align = s.align;
  } else if (shape === "ellipse" || shape === "arc") {
    // Models often give a round shape the box around it, like a rect.
    if (s.rx == null && s.w > 0) {
      const rx = s.w / 2,
        ry = (s.h > 0 ? s.h : s.w) / 2;
      s = { ...s, x: s.x + rx, y: s.y + ry, rx, ry };
    }
    const ry = s.ry ?? s.rx;
    if (
      !box(s.x) ||
      !box(s.y) ||
      !(s.rx > 0 && s.rx <= 60 && ry > 0 && ry <= 60)
    )
      throw Error("An ellipse or arc needs x, y (its centre), rx and ry.");
    Object.assign(out, { x: s.x, y: s.y, rx: s.rx, ry });
    if (shape === "arc") {
      out.from = s.from ?? 0;
      out.to = s.to ?? 180;
      if (!finite(out.from, -720, 720) || !finite(out.to, -720, 720))
        throw Error("Arc angles from and to are degrees.");
    }
  } else {
    // A little past the edge is common. The picture still reads well.
    out.points = points(s.points, 100, 25);
    if (s.smooth) out.smooth = true;
    // Words inside a rectangle, for buttons and fields.
    if (s.rect) {
      out.rect = s.rect;
      const text = short(s.text ?? "", MAX.label);
      if (text) out.text = text;
      if (text && s.size != null)
        out.size = Math.max(2, Math.min(40, +s.size || 6));
      if (text && s.align === "left") out.align = "left";
    }
  }
  return out;
}

// Rewrites one mark in the one form the rest of the app uses, or throws an
// error the model can act on.
function mark(value, index) {
  if (!object(value)) throw Error("Each mark is an object with a kind.");
  const kind = String(value.kind || "").toLowerCase();
  if (!KINDS.includes(kind)) throw Error(`kind is ${KINDS.join(", ")}.`);
  if (kind === "clear") {
    const ids = value.ids ?? (value.id == null ? [] : [value.id]);
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
      throw Error("ids is a list of names.");
    return { kind, ids: ids.slice(0, 40) };
  }
  if (kind === "move" && value.id == null)
    throw Error("move needs the id of a drawing.");
  const id = value.id == null ? `${kind}-${index + 1}` : String(value.id);
  if (!ID.test(id))
    throw Error("Name a mark with a short id (letters, digits, - or _).");
  const out = { kind, id, named: value.id != null };
  out.color = color(value.color);
  if (value.until != null) {
    if (!UNTIL.includes(value.until))
      throw Error(`until is ${UNTIL.join(", ")}.`);
    out.until = value.until;
  }
  out.until ??= "auto";
  // The picture this one is meant to lie on.
  if (PICTURES.has(kind) && value.on != null) out.on = String(value.on);
  // A picture's title is its label, above it.
  const titled =
    value.label == null &&
    value.title != null &&
    ["sketch", "diagram"].includes(kind);
  if (titled) out.side = "above";
  if (titled || (value.label != null && kind !== "text" && kind !== "path")) {
    const label = short(value.label ?? value.title, MAX.label);
    if (label) out.label = label;
  }
  if (value.width != null) {
    if (!finite(value.width, 1, 24)) throw Error("width is 1 to 24.");
    out.width = value.width;
  }
  // x and y next to kind, without target, are a common slip.
  const place =
    value.target ??
    value.box ??
    (value.x != null
      ? { x: value.x, y: value.y, w: value.w, h: value.h }
      : undefined);
  if (kind === "move") {
    out.target = target(place);
    if (out.target.x == null) throw Error("move needs x and y.");
    return out;
  }
  if (kind === "path") {
    out.points = points(value.points);
    for (const k of ["closed", "smooth"]) if (value[k] === true) out[k] = true;
    if (value.fill != null && value.fill !== false && value.fill !== "none")
      out.fill =
        value.fill === true ? out.color || "accent" : color(value.fill);
    return out;
  }
  if (kind === "diagram") {
    out.target = place == null ? { ...WIDE } : target(place);
    return Object.assign(out, chart(value));
  }
  if (kind === "mockup") {
    delete out.label;
    out.target = place == null ? { ...WIDE } : target(place);
    return Object.assign(out, screenOf(value));
  }
  out.target =
    kind === "sketch" && place == null ? { ...MIDDLE } : target(place);
  if (kind === "text") {
    out.text = short(value.text ?? value.label, MAX.text);
    if (!out.text) throw Error("A text mark needs text.");
    if (value.size != null) {
      if (!finite(value.size, 12, 72)) throw Error("Text size is 12 to 72.");
      out.size = value.size;
    }
  }
  if (["auto", "above", "below", "left", "right"].includes(value.side))
    out.side = value.side;
  if (kind === "arrow") {
    if (value.from != null) out.from = target(value.from, "from");
    if (value.bend != null) {
      if (!finite(value.bend, -1, 1)) throw Error("bend is -1 to 1.");
      out.bend = value.bend;
    }
  }
  if (kind === "circle" && value.style === "neat") out.style = "neat";
  if (kind === "highlight")
    out.mode = ["outline", "wash", "spotlight"].includes(value.mode)
      ? value.mode
      : "outline";
  if (kind === "sketch") {
    // A wrong shape of frame is no reason to draw nothing.
    if (finite(+value.aspect, 0.25, 4)) out.aspect = +value.aspect;
    const list = value.strokes;
    if (!Array.isArray(list) || !list.length || list.length > MAX.strokes)
      throw Error(`A sketch needs 1 to ${MAX.strokes} strokes.`);
    out.strokes = list.map((s, i) => {
      try {
        return stroke(s);
      } catch (e) {
        throw Error(`Stroke ${i + 1}: ${e.message}`);
      }
    });
  }
  return out;
}

// For development: with SCEND_DRAWINGS set to a local file, every call is kept
// there as the model sent it, one JSON line each, to draw it again later.
function keep(marks, file = process.env.SCEND_DRAWINGS) {
  if (!file) return;
  try {
    fs.appendFileSync(file, JSON.stringify(marks) + "\n");
  } catch {}
}
// Shape checks, shared with the command validator (app/commands.js). Safe to
// run twice on the same step.
function check(step) {
  if (step.action !== "annotate" || step.checked) return;
  keep(step.marks);
  const list = Array.isArray(step.marks) ? step.marks : [step.marks];
  if (!list[0] || list.length > MAX.call)
    throw Error(`Send 1 to ${MAX.call} marks.`);
  step.marks = list.map((m, i) => {
    try {
      return mark(m, i);
    } catch (e) {
      throw Error(`Mark ${i + 1}: ${e.message}`);
    }
  });
  Object.defineProperty(step, "checked", { value: true });
}

// --- Colour ---------------------------------------------------------------

// Scend points in blue. The model picks another colour when the mark means
// something else, such as red for a problem.
const POINTER = "blue";

// The colours a mark is drawn with. A line gets an edge only where the screen
// behind it would hide it.
// `picture` is the mark it points into, if any.
function paint(m, grid, area, part, picture) {
  const shade = tone(grid, area);
  const plain = POINTING.has(m.kind) && !part ? POINTER : undefined;
  const hex = ink(m.color || plain, shade);
  if (m.kind === "text") {
    const box = m.color ? textTone(hex, shade) : shade;
    return {
      ink: m.color ? hex : ink("accent", box === "dark" ? "light" : "dark"),
      tone: box,
    };
  }
  const behind = greys(grid, area, POINTING.has(m.kind) ? 60 : 0);
  const out = { ink: hex, edge: outline(hex, behind), on: against(hex) };
  // Scend's own black gives way to white where white needs no edge, and in the
  // arrows of a flowchart always: thin black lines look blurred in white ones.
  const light = ink("accent", "light");
  const own =
    (!m.color && !plain) || (m.kind === "diagram" && out.edge === light);
  if (
    own &&
    out.edge &&
    (m.kind === "diagram" || !behind || !outline(light, behind))
  )
    Object.assign(out, {
      ink: light,
      edge: outline(light, behind),
      on: against(light),
    });
  const under = picture?.strokes && fillAt(picture, area, grid);
  if (under && alike(out.ink, under)) out.edge = against(out.ink);
  if (m.nodes) out.chip = against(out.ink);
  if (m.fill) out.fill = ink(m.fill, shade);
  if (m.strokes) {
    out.strokes = [];
    for (const s of m.strokes) {
      const next = {
        ...s,
        color: s.color ? ink(s.color, shade) : out.ink,
        ...(s.fill && { fill: ink(s.fill, shade) }),
      };
      if (s.text) {
        // Words stay readable on whatever was drawn under them.
        const at = s.rect
          ? { x: s.rect.x + s.rect.w / 2, y: s.rect.y + s.rect.h / 2 }
          : s;
        const below = out.strokes.findLast((o) => o.fill && inside(o, at));
        const under = next.fill || below?.fill;
        if (!s.rect && below?.rect) next.within = below.rect;
        next.under = !!under;
        const wanted = s.rect ? null : next.color;
        next.words = !under
          ? next.color
          : wanted && contrast(wanted, under) >= 3
            ? wanted
            : against(under);
      }
      // A line on a shape is seen against that shape, not the screen.
      const at = s.points ? s.points[s.points.length >> 1] : { x: s.x, y: s.y };
      const below = s.text
        ? null
        : out.strokes.findLast((o) => o.fill && inside(o, at));
      next.edge = outline(next.color, below ? [below.fill] : behind);
      out.strokes.push(next);
    }
  }
  if (m.parts) {
    const main = ink(m.color || "accent", "dark");
    Object.assign(out, { main, on: against(main) });
  }
  if (m.nodes)
    out.nodes = m.nodes.map((node) => {
      const fill = ink(node.color, shade);
      return { fill, on: against(fill) };
    });
  return out;
}
// The colour a picture has in the middle of an area, or undefined.
function fillAt({ strokes, place }, area, grid) {
  if (!place?.w || !place.h) return undefined;
  const at = {
    x: ((area.x + (area.w || 0) / 2 - place.x) * 100) / place.w,
    y: ((area.y + (area.h || 0) / 2 - place.y) * 100) / place.h,
  };
  const top = strokes.findLast((s) => s.fill && inside(s, at));
  return top && ink(top.fill, tone(grid, place));
}
// Whether a point is in the box around a filled stroke.
function inside(s, at) {
  const xs = s.points ? s.points.map((p) => p.x) : [s.x - s.rx, s.x + s.rx],
    ys = s.points ? s.points.map((p) => p.y) : [s.y - s.ry, s.y + s.ry];
  return (
    at.x >= Math.min(...xs) &&
    at.x <= Math.max(...xs) &&
    at.y >= Math.min(...ys) &&
    at.y <= Math.max(...ys)
  );
}

// --- Words on screen --------------------------------------------------------

const words = (text) =>
  String(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
// Every place the words appear, as boxes in thousandths of the image.
// Reading order comes from the OCR: a line ends at a word with flag 2.
function findWords(list, wanted, width, height) {
  const goal = words(wanted);
  if (!goal || !list?.length) return [];
  const parts = goal.split(" ");
  const found = [];
  let line = [];
  const search = () => {
    for (let i = 0; i < line.length; i++) {
      let text = "";
      for (let j = i; j < line.length && text.length < goal.length; j++) {
        text = (text + " " + line[j].text).trim();
        if (text !== goal) continue;
        const part = line.slice(i, j + 1);
        const left = Math.min(...part.map((w) => w.rect.left)),
          top = Math.min(...part.map((w) => w.rect.top)),
          right = Math.max(...part.map((w) => w.rect.right)),
          bottom = Math.max(...part.map((w) => w.rect.bottom));
        // Words far apart on one line belong to different controls.
        const tall = bottom - top;
        if (
          part.some(
            (w, k) => k && w.rect.left - part[k - 1].rect.right > 2 * tall,
          )
        )
          continue;
        found.push({
          x: (left * 1000) / width,
          y: (top * 1000) / height,
          w: ((right - left) * 1000) / width,
          h: ((bottom - top) * 1000) / height,
          whole: part.length === line.length,
        });
      }
    }
    line = [];
  };
  for (const word of list) {
    const text = words(word.text);
    // An unsure reading of exactly a word that is looked for is good enough.
    if (text && word.confidence >= (parts.includes(text) ? 0.25 : 0.5))
      line.push({ text, rect: word.rect });
    if (word.flags & 2) search();
  }
  search();
  // The words alone beat the same words inside a sentence.
  return found.some((f) => f.whole) ? found.filter((f) => f.whole) : found;
}
// The one that is meant: the only one, or the one nearest to the model's
// point. null when it can't be told.
function choose(boxes, hint) {
  if (boxes.length < 2) return boxes[0] ?? null;
  if (hint?.x == null) return null;
  const x = hint.x + (hint.w || 0) / 2,
    y = hint.y + (hint.h || 0) / 2;
  const away = (b) => Math.hypot(b.x + b.w / 2 - x, b.y + b.h / 2 - y);
  return [...boxes].sort((a, b) => away(a) - away(b))[0];
}

// --- What is showing --------------------------------------------------------

const loose = (m) =>
  POINTING.has(m.kind) && !m.part && (!m.label || m.until === "next_action");
// A mark about something in an app, not on a picture Scend drew.
const onApp = (m) => !m.part && (POINTING.has(m.kind) || !!m.anchor);

class Annotations {
  constructor() {
    this.marks = new Map();
    this.requests = 0;
    this.removed = [];
  }
  get size() {
    return this.marks.size;
  }
  drop(test) {
    const ids = [...this.marks].filter(([, m]) => test(m)).map(([id]) => id);
    for (const id of ids) this.marks.delete(id);
    return ids;
  }
  // A new request. What the person asked for stays: only they take it away.
  // What Scend pointed at by itself belonged to the last answer.
  begin() {
    this.requests++;
    return this.drop((m) => m.own);
  }
  // Scend is about to click, type or scroll. A bare "look here" is old news
  // then, and so is what Scend pointed at by itself. Labels on an app go too
  // once Scend works on a later request, or scrolls what they are on away.
  // Pictures and what is on them stay.
  acting(scrolls = false) {
    return this.drop(
      (m) =>
        m.own ||
        loose(m) ||
        (onApp(m) && (scrolls || m.request < this.requests)),
    );
  }
  // Scend points at something new by itself. Labels on apps from earlier
  // requests make way.
  outdated() {
    return this.drop((m) => onApp(m) && m.request < this.requests);
  }
  // The picture a place is on, newest first. `box` is in thousandths.
  under(box, display) {
    const x = box.x + (box.w || 0) / 2,
      y = box.y + (box.h || 0) / 2;
    return [...this.marks.values()]
      .reverse()
      .find(
        (m) =>
          PICTURES.has(m.kind) &&
          m.display === display &&
          m.place &&
          x >= m.place.x &&
          y >= m.place.y &&
          x <= m.place.x + m.place.w &&
          y <= m.place.y + m.place.h,
      )?.id;
  }
  // A picture with everything that belongs to it: what is on it, and the
  // title and labels of the same request when it was the only picture.
  family(id) {
    const main = this.marks.get(id);
    if (!main) return [];
    if (!PICTURES.has(main.kind)) return [id];
    const all = [...this.marks];
    const alone = !all.some(
      ([other, m]) =>
        other !== id &&
        PICTURES.has(m.kind) &&
        m.on !== id &&
        m.request === main.request,
    );
    return [
      id,
      ...all
        .filter(
          ([other, m]) =>
            other !== id &&
            (m.on === id ||
              (!PICTURES.has(m.kind) &&
                (m.part === id ||
                  (alone &&
                    !m.part &&
                    !m.anchor &&
                    m.request === main.request)))),
        )
        .map(([other]) => other),
    ];
  }
  clear() {
    return this.drop(() => true);
  }
  remove(ids) {
    return ids.filter((id) => this.marks.delete(id));
  }
  // An id nobody chose must not replace another mark. Neither may one that
  // this call already used (`used`), or that an earlier request gave to
  // another kind of mark.
  name(m, used = new Set()) {
    const old = this.marks.get(m.id);
    const same = old?.kind === m.kind || old?.request === this.requests;
    if (!old || (m.named && !used.has(m.id) && same)) return m.id;
    const stem = m.named ? m.id.slice(0, 20) : m.kind;
    let i = 2;
    while (this.marks.has(`${stem}-${i}`)) i++;
    return `${stem}-${i}`;
  }
  // Adds or replaces a mark. Returns the ids that had to go to make room:
  // bare pointers only, oldest first. Anything else stays, and a mark with
  // no room left is refused.
  add(m) {
    const others = [...this.marks].filter(([id]) => id !== m.id);
    const wordy = (v) => v.label || v.kind === "text";
    if (wordy(m) && others.filter(([, v]) => wordy(v)).length >= MAX.labels)
      throw Error(
        `there are already ${MAX.labels} labels on the screen, the most that fit.`,
      );
    const gone = others
      .filter(([, v]) => loose(v))
      .slice(0, Math.max(0, others.length + 1 - MAX.marks))
      .map(([id]) => id);
    if (others.length + 1 - gone.length > MAX.marks)
      throw Error(
        `there are already ${MAX.marks} marks on the screen, the most that fit.`,
      );
    this.remove([m.id, ...gone]);
    this.marks.set(m.id, { ...m, request: m.request ?? this.requests });
    return gone;
  }
  // For the model's next request, quoted as data. Its screenshots never
  // include the marks.
  // where: the words for a display that isn't in the model's picture.
  describe(where = () => "") {
    return [...this.marks]
      .map(([id, m]) => {
        const p = m.landed;
        return (
          `"${id}": ${m.kind}` +
          (m.text || m.label ? " " + JSON.stringify(m.text || m.label) : "") +
          (p ? ` at ${p.x},${p.y},${p.w},${p.h}` : "") +
          where(m.display)
        );
      })
      .join("; ");
  }
}

// Lays the drawings over a screenshot, for the done-check only. Both are
// BGRA with premultiplied alpha and the same size.
function composite(under, over) {
  if (under.length !== over.length) return null;
  const out = Buffer.from(under);
  for (let i = 0; i < out.length; i += 4) {
    const a = over[i + 3];
    if (!a) continue;
    for (let k = 0; k < 3; k++)
      out[i + k] = Math.min(
        255,
        over[i + k] + Math.round((out[i + k] * (255 - a)) / 255),
      );
    out[i + 3] = 255;
  }
  return out;
}

// Whether the person's own words ask to take something away. Scend's model
// sometimes clears its work to start again, which nobody asked for.
const asksToClear = (text) =>
  /\b(?:clear|remov|delet|eras|wip(?:e|ing)|hid(?:e|ing)|clean|undo|get rid|start over|take (?:\S+ ){0,4}(?:off|away|down)|efface|enl[eè]ve|supprime|retire)/iu.test(
    text,
  ) ||
  /清除|清空|清掉|删|刪|擦|去掉|移除|拿掉|隐藏|隱藏|지워|지우|삭제|제거|없애|치워|숨겨/u.test(
    text,
  );
// Whether the person's own words ask for a mark. Those stay; what Scend
// points at by itself while it answers goes with the next request.
const asksToMark = (text) =>
  /\b(?:point(?:s|ing|er)?|show(?:s|ing)?|mark(?:s|ed|ing)?|highlight\w*|circle\w*|arrows?|(?:box|frame|rectangle) around|label\w*|annotat\w*|draw\w*|sketch\w*|underlin\w*|outlin\w*|montre\w*|pointe\w*|entoure\w*|surligne\w*|fl[eè]ches?|dessine\w*|[eé]tiquet\w*)\b/iu.test(
    text,
  ) ||
  /指出|指给|指給|标出|標出|标记|標記|标注|標註|圈|箭头|箭頭|高亮|画|畫|显示|顯示|가리|표시|화살표|강조|동그라미|그려|보여/u.test(
    text,
  );
// "Clear the drawings" and its common forms, alone. Scend does these itself,
// without a model, while something is drawn. "Remove the labels" is not one
// of them: the picture must stay.
const clearsScreen = (text) => {
  const t = String(text)
    .trim()
    .replace(/[.!?。！？]+$/u, "")
    .replace(/^(?:please\s+|(?:can|could) you\s+(?:please\s+)?)/i, "")
    .replace(/,?\s+please$/i, "");
  return (
    /^(?:clear|remove|delete|erase|hide|wipe|close|get rid of)\s+(?:all\s+)?(?:of\s+)?(?:(?:the|my|your|these|those|this|that)\s+)?(?:drawings?|annotations?|sketch(?:es)?|doodles?|marks)(?:\s+(?:from|on|off)\s+(?:the|my)\s+screen)?$/iu.test(
      t,
    ) ||
    /^(?:请|請)?(?:清除|清空|删除|刪除|擦掉|去掉)(?:屏幕上的|螢幕上的)?(?:所有|全部)?的?(?:图画|圖畫|绘图|繪圖|涂鸦|塗鴉|画|畫|标记|標記)$/u.test(
      t,
    ) ||
    /^(?:화면의?\s*)?(?:모든\s*)?(?:그림|표시|낙서)(?:을|를)?\s*(?:모두\s*|다\s*)?(?:지워|삭제해|없애)\s*(?:줘|주세요)?$/u.test(
      t,
    )
  );
};

const across = {
  type: "number",
  minimum: 0,
  maximum: 1000,
  description: "Thousandths of the screen's width, never pixels.",
};
const down = {
  ...across,
  description: "Thousandths of the screen's height, never pixels.",
};
const about = {
  type: "object",
  description:
    "What it is about. Give box, the edges of the button, icon, field, row or picture. Always give text too when it has words on it: copy the exact words from the screen, not your label. Scend finds those words and puts the mark on them, so it lands right even when the box is a little off. For an icon, text is its name, such as Undo. Or element, an element_token from get_window_state. x,y is for an empty place, and x,y,w,h for the place of a sketch, diagram or mockup.",
  properties: {
    text: { type: "string" },
    element: { type: "string" },
    in: {
      type: "string",
      description:
        "For a part of a picture you drew: the picture's id. x and y are then 0 to 100 in the picture's own frame, as in its strokes.",
    },
    box: {
      type: "array",
      items: { type: "number" },
      minItems: 4,
      maxItems: 4,
      description:
        "[left, top, right, bottom], each in thousandths of the screen, never pixels.",
    },
    x: across,
    y: down,
    w: across,
    h: down,
  },
};
const pairs = {
  type: "array",
  items: { type: "array", items: { type: "number" } },
};
const annotateTool = {
  type: "function",
  name: "annotate",
  description:
    "Draw on the user's screen, over any app: point at something, circle it, put an arrow on it, highlight it, write next to it, sketch a picture or a mock-up, or lay out a flowchart. Use it when the user asks you to show, point, circle, mark or draw, and on your own as your instructions say. A request to draw something means here, over whatever is open, unless the user names an app or wants a file. It never edits a document and never clicks. To point at one thing, one arrow is enough: never add a highlight or circle on the same thing. Draw everything in one call: the picture, its title and all its labels. To label the parts of a picture, use one arrow for each part, with a label and target {in: the picture's id, x, y} on that part, using the same 0 to 100 frame as its strokes: it places the words and the arrow together. To label or add notes to something in an app, use text or arrow marks over it, and never write them into the app unless asked. Labels are placed for you and never cover the target. Nothing may overlap by accident: give each picture its own part of the screen, away from what is already drawn there and from what the user is looking at. A picture that would cover another drawing or text moves to free space, smaller if it must, and the result says so. Marks never appear in your screenshots, and that is normal: the result says where each one landed. Drawings the user asked for stay on screen until they close them or ask you to remove them, so add to what is there and never clear it to start again. Marks on something in an app go when you scroll, and when you act on a later request. Positions are 0 to 1000 on each axis.",
  parameters: {
    type: "object",
    required: ["unit", "marks", "done"],
    properties: {
      // Written first, it keeps models from giving pixels.
      unit: {
        type: "string",
        enum: ["thousandths"],
        description:
          "The unit of every position below: 0 is the left or top edge of the screen, 500 its middle, 1000 the right or bottom edge. Work it out from the picture's size. Never pixels.",
      },
      marks: {
        type: "array",
        minItems: 1,
        maxItems: MAX.call,
        items: {
          type: "object",
          required: ["kind"],
          properties: {
            kind: {
              type: "string",
              enum: KINDS,
              description:
                "circle, arrow, highlight and point need target. text needs text and target. path needs points. sketch needs strokes, and target x,y,w,h for its place and size. diagram needs nodes and links: use it for any flowchart, process, tree or map of ideas. mockup needs parts: use it for any screen, page, form or app design. move needs the id of a drawing that is showing and target x,y (its new centre) or x,y,w,h: it moves or resizes the drawing with its labels, so never draw it again for that. clear removes ids, or everything without ids, and only when the user asked to remove them.",
            },
            id: {
              type: "string",
              description: "Short name. The same id replaces the mark.",
            },
            target: about,
            on: {
              type: "string",
              description:
                "Only for a sketch or path that belongs on a picture you drew, such as a hat on a person: that picture's id. It then stays where you put it.",
            },
            label: {
              type: "string",
              description: "A few words beside the mark.",
            },
            color: {
              type: "string",
              description:
                "You choose it. On something in an app it has a meaning: blue points something out (the default), red is wrong, missing or dangerous, orange needs care, green is right or done. Say the same in the label, such as Missing, since not everyone sees the colour. Use another only when the user names one, or to tell several things apart. In a picture use any: " +
                COLORS.join(", ") +
                " or #RRGGBB.",
            },
            text: { type: "string" },
            size: { type: "number", description: "Text size, 12 to 72." },
            side: {
              type: "string",
              enum: ["auto", "above", "below", "left", "right"],
            },
            from: {
              ...about,
              description: "Where an arrow starts. Usually leave it out.",
            },
            mode: { type: "string", enum: ["outline", "wash", "spotlight"] },
            points: {
              ...pairs,
              description: "For path: [x,y] pairs in screen positions.",
            },
            closed: { type: "boolean" },
            smooth: { type: "boolean" },
            fill: { type: "string" },
            width: { type: "number" },
            strokes: {
              type: "array",
              maxItems: MAX.strokes,
              description:
                "For sketch: the picture in its own 100 by 100 frame, y down, drawn in order, so big filled shapes first and details last. Work out where each part goes so that parts meet, such as a head on its body. Draw everything the user named. Use the whole frame, join the parts, and give each part a color and fill. Aim for 6 to 16 strokes. Draw things with shapes, never with letters or signs such as X or <. Name parts with arrow marks, not text strokes. A text stroke must fit inside its shape or stand clear of every shape and other text; beside a shape, give it align left and an x just past the shape. For several stages, put one under the other, each with its words to its right: side by side there is little room for words. Steps of a process are a diagram, not a sketch.",
              items: {
                type: "object",
                required: ["shape"],
                properties: {
                  shape: { type: "string", enum: [...SHAPES, "rect"] },
                  points: { ...pairs, description: "polyline, polygon" },
                  x: {
                    type: "number",
                    description:
                      "Left edge of a rect, an ellipse or a text with align left. Centre of an arc or any other text",
                  },
                  y: {
                    type: "number",
                    description:
                      "Top edge of a rect or ellipse. Centre of an arc or text",
                  },
                  w: {
                    type: "number",
                    description: "rect, ellipse: full width",
                  },
                  h: {
                    type: "number",
                    description: "rect, ellipse: full height",
                  },
                  rx: { type: "number", description: "arc only" },
                  ry: { type: "number", description: "arc only" },
                  from: { type: "number", description: "arc start, degrees" },
                  to: { type: "number" },
                  text: { type: "string", description: "text, rect" },
                  size: {
                    type: "number",
                    description:
                      "Text height: 3 to 4 for a label, 6 for a title",
                  },
                  align: {
                    type: "string",
                    enum: ["center", "left"],
                    description: "What x means for a text. center if left out",
                  },
                  smooth: { type: "boolean" },
                  color: { type: "string" },
                  fill: { type: "string" },
                  width: { type: "number", description: "Normally 2" },
                },
              },
            },
            nodes: {
              type: "array",
              maxItems: MAX.nodes,
              description:
                "For diagram: the steps. They are placed for you, so give no positions. diamond is a decision, round a start or an end.",
              items: {
                type: "object",
                required: ["id", "text"],
                properties: {
                  id: { type: "string" },
                  text: { type: "string", description: "A few words" },
                  shape: { type: "string", enum: NODES },
                  color: { type: "string" },
                },
              },
            },
            links: {
              type: "array",
              maxItems: MAX.links,
              description: "For diagram: arrows between node ids.",
              items: {
                type: "object",
                required: ["from", "to"],
                properties: {
                  from: { type: "string" },
                  to: { type: "string" },
                  text: { type: "string", description: "Such as Yes or No" },
                },
              },
            },
            direction: { type: "string", enum: ["down", "right"] },
            frame: {
              type: "string",
              enum: Object.keys(FRAMES),
              description: "For mockup",
            },
            title: {
              type: "string",
              description:
                "mockup: the name in its title bar. sketch, diagram: a heading above it",
            },
            parts: {
              type: "array",
              description:
                "For mockup: what is on the screen, top to bottom, with real words. They are placed for you. row puts its parts side by side, card groups them. list and tabs take items. color on the mark is the color of its main button.",
              items: {
                type: "object",
                required: ["type"],
                properties: {
                  type: { type: "string", enum: PARTS },
                  text: { type: "string" },
                  items: { type: "array", items: { type: "string" } },
                  parts: { type: "array", items: { type: "object" } },
                },
              },
            },
            side: {
              type: "array",
              description: "For mockup: parts of a side bar, if it has one.",
              items: { type: "object" },
            },
            until: {
              type: "string",
              enum: ["next_action"],
              description:
                "Only for a pointer that means nothing once you click or type. Leave it out otherwise.",
            },
            ids: { type: "array", items: { type: "string" } },
          },
        },
      },
      done: {
        type: "boolean",
        description:
          "true when these marks finish the request: they are shown and the task ends, with no look back. false only when more marks or other work must follow.",
      },
      say: {
        type: "string",
        description: "With done: one short sentence for the user.",
      },
    },
  },
};

module.exports = {
  Annotations,
  annotateTool,
  check,
  choose,
  composite,
  contrast,
  findWords,
  ink,
  loose,
  onApp,
  paint,
  textTone,
  COLORS,
  KINDS,
  MAX,
  PICTURES,
  POINTING,
  asksToClear,
  asksToMark,
  clearsScreen,
};
