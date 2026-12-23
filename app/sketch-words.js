// Where the words of a picture go, and how large they are. The model gives a
// text, a place and maybe a size; it can't measure words, so they often don't
// fit between their neighbours. All of them get smaller together until they
// do. Plain geometry in pixels, used by the layer's page and by the tests.
(() => {
  const node = typeof module !== "undefined";
  const { WORDS, wordy } = node ? require("./annotate-shapes") : shapes;
  const { apart, within, shared } = node ? require("./place") : placement;

  // Text on lines of at most `room`, broken between words. Text without
  // spaces, such as Chinese, breaks between characters.
  function wrap(text, size, room, measure) {
    const lines = [""];
    const breaks = /[\u2e80-\ud7ff\uf900-\ufaff]/;
    for (const word of text
      .split(/(?<=\s)/)
      .flatMap((w) => (breaks.test(w) ? [...w] : [w]))) {
      if (lines.at(-1) && measure((lines.at(-1) + word).trim(), size) > room)
        lines.push("");
      lines[lines.length - 1] += word;
    }
    return lines.map((l) => l.trim()).filter(Boolean);
  }
  const block = (lines, size, measure) => ({
    lines,
    size,
    width: Math.max(...lines.map((l) => measure(l, size))),
    height: lines.length === 1 ? size : lines.length * size * 1.2,
  });
  // Words inside a field or a button: a little smaller, then on more lines,
  // then as small as it takes.
  function fitWords(text, size, room, tall, measure) {
    const one = block([text], size, measure);
    const k = Math.min(1, room / one.width);
    if (k >= 0.8) return block([text], size * k, measure);
    let last;
    for (let at = size; at >= WORDS.least; at--) {
      last = block(wrap(text, at, room, measure), at, measure);
      if (last.width <= room && last.height <= tall) return last;
    }
    last ??= one;
    const fit = Math.min(1, room / last.width, tall / last.height);
    return block(last.lines, last.size * fit, measure);
  }

  const area = (b) => b.width * b.height || 1;
  const holds = (b, p) =>
    p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
  // Words partly on a shape. One that fills the picture is its background.
  const crosses = (t, s, frame) => {
    const part = shared(t, s) / area(t);
    return (
      part > 0.08 &&
      part < 0.95 &&
      s.height > t.height * 0.4 &&
      area(s) < area(frame) / 2
    );
  };

  // texts: {text, x, y, size, align}, x their middle, or their start with
  // align "left". A model may mean the start and not say so; `left` reads
  // those that say nothing that way.
  const starts = (t, left) =>
    t.align === "left" || (left && t.align !== "center");

  // Letters that stand for a part of a shape, such as an X in a cell: small
  // enough for the shape and inside it. null for letters on no shape.
  // One alone in a shape about its size belongs in the middle.
  function letters(t, shapes, left, measure, all) {
    const home = shapes
      .filter((s) => holds(s, t))
      .sort((a, b) => area(a) - area(b))[0];
    if (!home) return null;
    const size = Math.min(
      t.size,
      (t.size * home.width * 0.7) / measure(t.text, t.size),
      home.height * 0.8,
    );
    const b = block([t.text], size, measure);
    const box = {
      ...b,
      text: t.text,
      x: starts(t, left) ? t.x : t.x - b.width / 2,
      y: t.y - b.height / 2,
    };
    const alone = !all.some((o) => o !== t && holds(home, o));
    if (alone && home.width < 5 * b.width && home.height < 5 * b.height)
      return {
        ...box,
        x: home.x + (home.width - b.width) / 2,
        y: home.y + (home.height - b.height) / 2,
        cost: 0,
      };
    const inside = within(box, [home]);
    return { ...inside, cost: Math.abs(box.x - inside.x) };
  }

  // Every word at one scale, and how many of them are in the way of something.
  function layout(words, k, left, solid, shapes, frame, measure) {
    const boxes = words.map((t) => {
      const size = Math.max(Math.min(t.size, WORDS.least), t.size * k);
      const start = starts(t, left);
      // As wide as the next words on the same line leave room for.
      let room = Math.max(
        frame.width * 0.4,
        start
          ? frame.x + frame.width - t.x
          : 2 * Math.min(t.x - frame.x, frame.x + frame.width - t.x),
      );
      for (const o of words) {
        const gap = start ? o.x - t.x : Math.abs(o.x - t.x);
        if (o !== t && gap > 0 && Math.abs(o.y - t.y) < size)
          room = Math.min(room, gap - size * 0.4);
      }
      const b = block(wrap(t.text, size, room, measure), size, measure);
      const x = start ? t.x : t.x - b.width / 2;
      const inFrame = Math.max(
        frame.x,
        Math.min(x, frame.x + frame.width - b.width),
      );
      return {
        ...b,
        text: t.text,
        start,
        x: inFrame,
        y: t.y - b.height / 2,
        off: Math.abs(inFrame - x) > b.width * 0.2,
      };
    });
    let bad = 0;
    boxes.forEach((b, i) => {
      const wide = {
        ...b,
        x: b.x - b.size * 0.3,
        width: b.width + b.size * 0.6,
      };
      if (b.off) bad++;
      for (const o of [...boxes.slice(i + 1), ...solid])
        if (o.text !== b.text && shared(wide, o) > 0) bad++;
      const tall = {
        ...b,
        y: b.y - b.size * 0.3,
        height: b.height + b.size * 0.6,
      };
      if (
        shapes.some(
          (s) =>
            crosses(b, s, frame) ||
            // Large words also keep a little away.
            (b.size > 16 && !shared(b, s) && shared(tall, s) > 0),
        )
      )
        bad++;
    });
    return { boxes, bad, k };
  }
  function largest(words, left, ...rest) {
    let best, first;
    const top = Math.max(WORDS.least, ...words.map((t) => t.size));
    for (let k = 1; ; k *= 0.94) {
      const next = layout(words, k, left, ...rest);
      first ??= next;
      if (!best || next.bad < best.bad) best = next;
      if (!best.bad) return best;
      // Small words that are still in the way are no gain: those get moved.
      if (top * k <= WORDS.least)
        return best.bad <= first.bad / 3 ? best : first;
    }
  }

  // The place and size of every loose text of a picture: {x, y, width,
  // height, size, lines, start, moved} with x and y the corner of its box. `fixed`
  // are words that already have their place, such as those on a button.
  function arrange(texts, shapes, frame, measure, fixed = []) {
    const out = new Map();
    const signs = texts.filter(
      (t) => !wordy(t.text) && shapes.some((s) => holds(s, t)),
    );
    const read = (left) =>
      signs.map((t) => letters(t, shapes, left, measure, texts));
    const sum = (list) => list.reduce((n, b) => n + b.cost, 0);
    const [mid, start] = [read(false), read(true)];
    (sum(start) < sum(mid) / 2 ? start : mid).forEach((b, i) =>
      out.set(signs[i], b),
    );
    const words = texts
      .filter((t) => !out.has(t))
      .map((t) =>
        wordy(t.text) ? t : { ...t, of: t, size: Math.min(t.size, WORDS.most) },
      );
    if (words.length) {
      const solid = [...out.values(), ...fixed];
      const [m, s] = [false, true].map((left) =>
        largest(words, left, solid, shapes, frame, measure),
      );
      const { boxes } =
        s.bad < m.bad || (s.bad === m.bad && s.k > m.k * 1.25) ? s : m;
      apart(boxes, [...shapes, ...solid]).forEach((b, i) =>
        out.set(words[i].of || words[i], { ...b, moved: b !== boxes[i] }),
      );
    }
    return texts.map((t) => out.get(t));
  }

  const api = { wrap, fitWords, arrange };
  if (node) module.exports = api;
  else globalThis.sketchWords = api;
})();
