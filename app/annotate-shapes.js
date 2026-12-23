// Turns marks into SVG paths, in the window's own pixels. No DOM here, so
// the tests can check where a mark really lands.
(() => {
  const n = (v) => Math.round(v * 10) / 10;
  const at = (p) => n(p.x) + " " + n(p.y);
  const line = (points, closed = false) =>
    "M" + points.map(at).join("L") + (closed ? "Z" : "");

  // A Catmull-Rom curve through every point, as Bézier segments.
  function curve(points, closed = false) {
    if (points.length < 3) return line(points, closed);
    const p = (i) =>
      closed
        ? points[(i + points.length) % points.length]
        : points[Math.max(0, Math.min(points.length - 1, i))];
    let d = "M" + at(points[0]);
    const last = closed ? points.length : points.length - 1;
    for (let i = 0; i < last; i++) {
      const [a, b, c, e] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
      d +=
        "C" +
        at({ x: b.x + (c.x - a.x) / 6, y: b.y + (c.y - a.y) / 6 }) +
        " " +
        at({ x: c.x - (e.x - b.x) / 6, y: c.y - (e.y - b.y) / 6 }) +
        " " +
        at(c);
    }
    return d + (closed ? "Z" : "");
  }

  function length(points) {
    let sum = 0;
    for (let i = 1; i < points.length; i++)
      sum += Math.hypot(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y,
      );
    return sum;
  }

  // Points on an ellipse. Angles in degrees, clockwise from the right.
  function arc({ x, y, rx, ry, from = 0, to = 360 }, steps) {
    const count = steps ?? Math.max(8, Math.ceil(Math.abs(to - from) / 8));
    return Array.from({ length: count + 1 }, (_, i) => {
      const a = ((from + ((to - from) * i) / count) * Math.PI) / 180;
      return { x: x + rx * Math.cos(a), y: y + ry * Math.sin(a) };
    });
  }

  // A ring around a box that keeps the box's corners inside. Slightly
  // squarer than an ellipse, so it stays close to wide, short controls.
  // "hand" overshoots its start and wobbles a little, the same way each time.
  function ring(box, { style = "hand" } = {}) {
    const cx = box.x + box.width / 2,
      cy = box.y + box.height / 2;
    // Rounder around small controls, squarer around large areas, and just
    // wide enough for the corners.
    const square = 2.6 + Math.min(2.4, Math.min(box.width, box.height) / 80);
    const w = box.width / 2,
      h = box.height / 2;
    let pad = 8;
    while (
      pad < 60 &&
      (w / (w + pad)) ** square + (h / (h + pad)) ** square > 0.88
    )
      pad += 2;
    const rx = w + pad,
      ry = h + pad;
    const hand = style !== "neat";
    const sweep = hand ? 378 : 360,
      start = -110,
      count = 44;
    const power = 2 / square;
    const points = [];
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const a = ((start + sweep * t) * Math.PI) / 180;
      const c = Math.cos(a),
        s = Math.sin(a);
      const grow = hand
        ? 1 + 0.018 * Math.sin(3 * a + 1) + 0.05 * Math.max(0, t - 0.9) * 10
        : 1;
      points.push({
        x: cx + Math.sign(c) * Math.abs(c) ** power * rx * grow,
        y: cy + Math.sign(s) * Math.abs(s) ** power * ry * grow,
      });
    }
    if (!hand) points.pop();
    return { points, d: curve(points, !hand) };
  }

  // A curved arrow whose tip is exactly `tip`.
  function arrow(tail, tip, { bend = 0.18, width = 4 } = {}) {
    const dx = tip.x - tail.x,
      dy = tip.y - tail.y;
    const size = Math.hypot(dx, dy) || 1;
    const mid = {
      x: (tail.x + tip.x) / 2 - dy * bend * 0.5,
      y: (tail.y + tip.y) / 2 + dx * bend * 0.5,
    };
    const angle = Math.atan2(tip.y - mid.y, tip.x - mid.x);
    const head = Math.min(size * 0.45, 10 + width * 2.2);
    const wing = (turn) => ({
      x: tip.x - head * Math.cos(angle + turn),
      y: tip.y - head * Math.sin(angle + turn),
    });
    return {
      d: "M" + at(tail) + "Q" + at(mid) + " " + at(tip),
      head: line([wing(0.5), tip, wing(-0.5)]),
      length: size,
    };
  }

  const roundedRect = ({ x, y, width, height }, radius = 8) => {
    const r = Math.min(radius, width / 2, height / 2);
    return (
      `M${n(x + r)} ${n(y)}H${n(x + width - r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}` +
      `V${n(y + height - r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(r)}` +
      `H${n(x + r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}` +
      `V${n(y + r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}Z`
    );
  };

  // A sketch comes in its own 0 to 100 frame, y down. Keep its shape: fit
  // the frame inside the box and centre it. aspect is width over height.
  function fit(box, aspect = 1) {
    const height = Math.min(box.height, box.width / aspect),
      width = height * aspect;
    const x = box.x + (box.width - width) / 2,
      y = box.y + (box.height - height) / 2;
    return {
      scale: Math.min(width, height) / 100,
      across: width / 100,
      down: height / 100,
      point: (p) => ({
        x: x + (p.x * width) / 100,
        y: y + (p.y * height) / 100,
      }),
    };
  }
  function around(points) {
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  // The words in a rectangle, and the room they have.
  function inRect(s, { across, down, point }) {
    const { x, y, w, h } = s.rect;
    const a = point({ x, y }),
      b = point({ x: x + w, y: y + h });
    const box = { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
    const out = { d: roundedRect(box, Math.min(10, box.height * 0.2)), box };
    if (!s.text) return out;
    const left = s.align === "left";
    const pad = Math.min(12, box.width * 0.08);
    return {
      ...out,
      text: s.text,
      words: s.words,
      left,
      x: left ? a.x + pad : a.x + box.width / 2,
      y: a.y + box.height / 2,
      size: Math.min(
        (s.size ?? 5) * down,
        box.height * 0.62,
        wordy(s.text) ? WORDS.most : Infinity,
      ),
      room: w * across - 2 * pad,
    };
  }
  // Letters that say something, unlike an "X X" that stands for a thing.
  const wordy = (text) => /\p{L}{2}/u.test(text) && !/^(\p{L})\1*$/u.test(text);
  const WORDS = { least: 12, usual: 20, most: 32 }; // px
  // Models size words for a small picture. In a large one the biggest words
  // get `most` and the others keep their proportion, but stay readable.
  function sizes(strokes, down) {
    const big = Math.max(
      0,
      ...strokes.map((s) =>
        s.shape === "text" && s.size && wordy(s.text) ? s.size * down : 0,
      ),
    );
    const k = big > WORDS.most ? WORDS.most / big : 1;
    return (s) =>
      !wordy(s.text)
        ? (s.size ?? 10) * down
        : Math.max(
            WORDS.least,
            s.size ? s.size * down * k : Math.min(10 * down, WORDS.usual),
          );
  }
  // Outlines stay fine in a large picture. A wide stroke is a shape of its
  // own, such as an arm, and grows with the picture.
  function pen(width, scale) {
    const fine = Math.min(scale, 2.5);
    const part = Math.max(0, Math.min(1, (width - 3) / 3));
    return Math.max(1.5, width * (fine + (scale - fine) * part));
  }
  function sketch(strokes, box, aspect) {
    const sized = sizes(strokes, fit(box, aspect).down);
    const { scale, across, down, point } = fit(box, aspect);
    return strokes.map((s) => {
      const base = {
        color: s.color,
        fill: s.fill,
        // A mock-up has thin lines, a picture bold ones.
        width: pen(s.width ?? (aspect ? 0.6 : 2), scale),
        edge: s.edge,
        under: s.under,
      };
      if (s.shape === "text") {
        const left = s.align === "left";
        const from = s.within ? s.within.x + 1 : 0,
          to = s.within ? s.within.x + s.within.w - 1 : 100;
        return {
          ...base,
          text: s.text,
          words: s.words,
          left,
          align: s.align,
          within: !!s.within,
          ...point(s),
          size: sized(s),
          room: (left ? to - s.x : 2 * Math.min(s.x - from, to - s.x)) * across,
        };
      }
      const closed = s.shape === "polygon" || s.shape === "ellipse";
      const round = s.shape === "ellipse" || s.shape === "arc";
      let points = round
        ? arc({ ...s, ...(s.shape === "ellipse" ? { from: 0, to: 360 } : {}) })
        : s.points;
      if (s.shape === "ellipse") points = points.slice(0, -1);
      points = points.map(point);
      return {
        ...base,
        d: round || s.smooth ? curve(points, closed) : line(points, closed),
        ...(closed && { box: around(points) }),
        length: length(points),
        ...(s.rect && inRect(s, { across, down, point })),
      };
    });
  }

  const api = {
    line,
    curve,
    length,
    arc,
    ring,
    arrow,
    roundedRect,
    fit,
    sketch,
    wordy,
    WORDS,
  };
  if (typeof module !== "undefined") module.exports = api;
  else globalThis.shapes = api;
})();
