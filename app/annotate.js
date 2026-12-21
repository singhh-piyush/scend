// Drawing on the screen: point, arrow, circle, highlight, path, text and
// sketch. Main checks what the model asked for, finds what it is about,
// decides how long it stays and in which colour. app/annotate-view.js draws
// it. Marks are pictures only: nothing here sends input to any app.
//  - Positions are 0 to 1000 on each axis of the shared display.
//  - A mark is tied to a control or to words on screen where possible, so it
//    lands on them exactly and follows their window.
//  - Text the model writes, or reads on screen, stays data.
const { COLORS, color, ink, against, contrast, textTone } = require("./ink");
const { clean, tone } = require("./narrate");

const KINDS = [
  "point",
  "arrow",
  "circle",
  "highlight",
  "path",
  "text",
  "sketch",
  "clear",
];
// Marks that say "look here". They are old news once Scend acts.
const POINTING = new Set(["point", "arrow", "circle", "highlight"]);
const UNTIL = ["auto", "next_action", "task_end", "manual"];
const SHAPES = ["polyline", "polygon", "ellipse", "arc", "text"];
const MAX = {
  call: 8, // marks in one call
  marks: 24, // on screen
  labels: 6,
  points: 128,
  strokes: 24,
  label: 80,
  text: 240,
};
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/;
// How long marks stay after the task ends: "look here" marks, then drawings.
const LINGER = 15000;
const KEEP = 120000;
// A mark left with "manual" goes when the second request after it starts.
const AGE = 2;

const finite = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const object = (v) => v && typeof v === "object" && !Array.isArray(v);

// Models write the same list of points in several ways.
function points(value, max = 1000) {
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
  if (!out.every((p) => finite(p.x, 0, max) && finite(p.y, 0, max)))
    throw Error(`Every point is 0 to ${max} on each axis.`);
  return out;
}

// What a mark is about: a control, words on screen, or a place.
function target(value, what = "target") {
  let t = value;
  if (typeof t === "string") t = { text: t };
  if (Array.isArray(t)) t = { x: t[0], y: t[1], w: t[2], h: t[3] };
  if (!object(t)) throw Error(`Give a ${what}: text, element, or x and y.`);
  const out = {};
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
    if (!finite(s.width, 0.5, 20)) throw Error("Stroke width is 0.5 to 20.");
    out.width = s.width;
  }
  if (shape === "text") {
    out.text = clean(s.text, 24);
    if (!out.text || !box(s.x) || !box(s.y))
      throw Error("A text stroke needs text, x and y.");
    Object.assign(out, { x: s.x, y: s.y });
    if (s.size != null) out.size = Math.max(4, Math.min(40, +s.size || 10));
  } else if (shape === "ellipse" || shape === "arc") {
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
    out.points = points(s.points, 100);
    if (s.smooth) out.smooth = true;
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
  if (value.label != null && kind !== "text" && kind !== "path") {
    const label = clean(value.label, MAX.label);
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
  if (kind === "path") {
    out.points = points(value.points);
    for (const k of ["closed", "smooth"]) if (value[k] === true) out[k] = true;
    if (value.fill != null && value.fill !== false && value.fill !== "none")
      out.fill =
        value.fill === true ? out.color || "accent" : color(value.fill);
    return out;
  }
  out.target = target(place);
  if (kind === "text") {
    out.text = clean(value.text ?? value.label, MAX.text);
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

// Shape checks, shared with the command validator (app/commands.js). Safe to
// run twice on the same step.
function check(step) {
  if (step.action !== "annotate" || step.checked) return;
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

// The colours a mark is drawn with. Lines get a thin edge in the opposite
// tone, so they show on any background.
function paint(m, grid, area) {
  const shade = tone(grid, area);
  const hex = ink(m.color, shade);
  if (m.kind === "text") {
    const box = m.color ? textTone(hex, shade) : shade;
    return {
      ink: m.color ? hex : ink("accent", box === "dark" ? "light" : "dark"),
      tone: box,
    };
  }
  const out = { ink: hex, edge: against(hex), on: against(hex) };
  if (m.fill) out.fill = ink(m.fill, shade);
  if (m.strokes)
    out.strokes = m.strokes.map((s) => ({
      ...s,
      color: ink(s.color || m.color, shade),
      ...(s.fill && { fill: ink(s.fill, shade) }),
    }));
  return out;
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
    if (text && word.confidence >= 0.5) line.push({ text, rect: word.rect });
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
  // A new request: only "manual" marks may stay, and not for long.
  begin() {
    this.requests++;
    return this.drop(
      (m) => m.until !== "manual" || this.requests - m.request >= AGE,
    );
  }
  // Scend is about to click, type or scroll.
  acting() {
    return this.drop(
      (m) =>
        m.until === "next_action" ||
        (m.until === "auto" && POINTING.has(m.kind)),
    );
  }
  finished() {
    return this.drop((m) => m.until === "task_end");
  }
  // Marks left over from a finished task: the ones that point (after
  // LINGER), or with `all` the drawings and text too (after KEEP).
  linger(all = false) {
    return this.drop(
      (m) => m.until === "auto" && (all || POINTING.has(m.kind)),
    );
  }
  clear() {
    return this.drop(() => true);
  }
  remove(ids) {
    return ids.filter((id) => this.marks.delete(id));
  }
  // An id nobody chose must not replace another mark.
  name(m) {
    if (m.named || !this.marks.has(m.id)) return m.id;
    let i = 2;
    while (this.marks.has(`${m.kind}-${i}`)) i++;
    return `${m.kind}-${i}`;
  }
  // Adds or replaces a mark. Returns the ids that had to go to make room,
  // oldest first, "manual" ones last.
  add(m) {
    this.marks.delete(m.id);
    this.marks.set(m.id, { ...m, request: this.requests });
    const gone = [];
    const evict = (list) => {
      const [id] = list.find(([, v]) => v.until !== "manual") || list[0];
      this.marks.delete(id);
      gone.push(id);
    };
    const others = (test) =>
      [...this.marks].filter(([id, v]) => id !== m.id && test(v));
    while (this.marks.size > MAX.marks) evict(others(() => true));
    const wordy = (v) => v.label || v.kind === "text";
    while (wordy(m) && others(wordy).length >= MAX.labels) evict(others(wordy));
    return gone;
  }
  // For the model's next request, quoted as data. Its screenshots never
  // include the marks.
  describe() {
    return [...this.marks]
      .map(([id, m]) => {
        const p = m.landed;
        return (
          `"${id}": ${m.kind}` +
          (m.text || m.label ? " " + JSON.stringify(m.text || m.label) : "") +
          (p ? ` at ${p.x},${p.y},${p.w},${p.h}` : "")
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

const place = { type: "number", minimum: 0, maximum: 1000 };
const about = {
  type: "object",
  description:
    "What it is about. Best: text, the exact words on the button, link or label. Or element, an element_token from get_window_state. Or x,y, with w,h for an area. Add x,y to text when the words appear more than once.",
  properties: {
    text: { type: "string" },
    element: { type: "string" },
    x: place,
    y: place,
    w: place,
    h: place,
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
    "Draw on the user's screen, over any app: point at something, circle it, put an arrow on it, highlight it, write next to it, or sketch a picture. Use it when the user asks where something is, asks you to show, point, circle, mark or draw on the screen, or when a mark makes your answer clearer. It never edits a document and never clicks. Send related marks together. Labels are placed for you and never cover the target. Marks never appear in your screenshots: the result says where each one landed. Marks that point go by themselves when you next act; use clear for anything no longer needed. Positions are 0 to 1000 on each axis.",
  parameters: {
    type: "object",
    required: ["marks"],
    properties: {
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
                "circle, arrow, highlight and point need target. text needs text and target. path needs points. sketch needs strokes and target x,y,w,h. clear removes ids, or everything without ids.",
            },
            id: {
              type: "string",
              description: "Short name. The same id replaces the mark.",
            },
            target: about,
            label: {
              type: "string",
              description: "A few words beside the mark.",
            },
            color: {
              type: "string",
              description: COLORS.join(", ") + " or #RRGGBB.",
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
                "For sketch: the picture in its own 100 by 100 square, y down, drawn in order, so big filled shapes first and details last. Draw everything the user named. Use the whole square, join the parts, and give each part a color and fill. Aim for 6 to 16 strokes.",
              items: {
                type: "object",
                required: ["shape"],
                properties: {
                  shape: { type: "string", enum: SHAPES },
                  points: { ...pairs, description: "polyline, polygon" },
                  x: { type: "number", description: "Centre, or text centre" },
                  y: { type: "number" },
                  rx: { type: "number" },
                  ry: { type: "number" },
                  from: { type: "number", description: "arc start, degrees" },
                  to: { type: "number" },
                  text: { type: "string" },
                  smooth: { type: "boolean" },
                  color: { type: "string" },
                  fill: { type: "string" },
                  width: { type: "number", description: "Normally 2" },
                },
              },
            },
            until: {
              type: "string",
              enum: UNTIL,
              description: "manual keeps it for the next request too.",
            },
            ids: { type: "array", items: { type: "string" } },
          },
        },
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
  paint,
  textTone,
  COLORS,
  KINDS,
  KEEP,
  LINGER,
  MAX,
  POINTING,
};
