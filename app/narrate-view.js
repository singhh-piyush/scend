// Narration blocks (DESIGN.md, board 2). Each block arrives as a ball that
// stretches into the background while its words rise (app/drop.js), and
// leaves the same way. The background is as wide as the longest line. While
// no task runs, hovering a block shows a close button (main lets the window
// take the mouse only then). Main (app/narrate.js) decides what may be
// shown; this only draws it. Simple Markdown (app/markdown.js) shows as bold,
// italic and code words and as list items, always set as text.
const MOVE = "cubic-bezier(0.16, 1, 0.3, 1)";
const BASE = 17; // px, the normal text size; the padding scales with it
const AUTO_WIDTH = 420; // the widest block at the normal size, when the model gives no width
const WIDE = 560; // the same for an answer of more than TALL lines
const TALL = 9;
const MOST = 16; // lines an answer may have
const MARGIN = 8; // from the screen's edges
const CLEAR = 24; // from the cards' area
const FLIGHT = 420; // ms for an answer to get from the bar to its spot

// Greedy line breaking for a width, using the block's own font. Words wider
// than a line break between characters. Text without spaces (as in Chinese)
// counts as one long word, so it breaks between characters too.
function wrap(text, max, measure) {
  const lines = [];
  for (const para of String(text).split("\n")) {
    const pieces = [];
    for (const word of para.split(/(?<=\s)/)) {
      if (measure(word.trimEnd()) <= max) {
        pieces.push(word);
        continue;
      }
      let part = "";
      for (const ch of word) {
        if (part && measure(part + ch) > max) {
          pieces.push(part);
          part = "";
        }
        part += ch;
      }
      if (part) pieces.push(part);
    }
    let line = "";
    for (const piece of pieces) {
      if (line && measure((line + piece).trimEnd()) > max) {
        lines.push(line.trimEnd());
        line = piece;
      } else line += piece;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

// The same for Markdown (app/markdown.js): `paras` from markdown.parse, and
// `width` measures a line's segments, [{ text, style }]. A list item's
// marker hangs: its later lines start under its words. Each line is
// { segs, indent }, with the indent in px. Plain text breaks exactly where
// wrap() breaks it.
const MARK = 8; // a list item's marker
const GAP = 20; // px between a table's columns
// The class of a segment's span (app/narrate.css).
function classOf(style) {
  return [
    [1, "b"],
    [2, "i"],
    [4, "c"],
    [MARK, "mk"],
  ]
    .filter(([flag]) => style & flag)
    .map(([, name]) => name)
    .join(" ");
}
// A table's row is one line with its cells in columns: the first segment of
// a cell has the space `before` it, in px. A table wider than `max` shows
// each row as a normal paragraph.
function wrapRich(paras, max, width) {
  const lines = [];
  let grid = null;
  for (const p of paras) {
    if (p.table) {
      if (grid?.table !== p.table) grid = columns(p.table, width);
      if (grid.width <= max) {
        lines.push({ segs: rowSegs(p, grid, width), indent: 0 });
        continue;
      }
    }
    const mark = p.marker ? [{ text: p.marker + " ", style: MARK }] : [];
    const nest = p.depth ? width([{ text: "• ", style: MARK }]) : 0;
    const hang = nest + (mark.length ? width(mark) : 0);
    const room = Math.max(1, max - hang);
    const pieces = [];
    for (const word of segWords(p.runs)) {
      if (width(segTrim(word)) <= room) {
        pieces.push(word);
        continue;
      }
      let part = [];
      for (const seg of word)
        for (const ch of seg.text) {
          const next = segJoin(part, [{ text: ch, style: seg.style }]);
          if (part.length && width(next) > room) {
            pieces.push(part);
            part = [{ text: ch, style: seg.style }];
          } else part = next;
        }
      if (part.length) pieces.push(part);
    }
    let line = [],
      first = true;
    const push = () => {
      lines.push({
        segs: first ? segJoin(mark, segTrim(line)) : segTrim(line),
        indent: first ? nest : hang,
      });
      first = false;
    };
    for (const piece of pieces) {
      if (line.length && width(segTrim(segJoin(line, piece))) > room) {
        push();
        line = piece;
      } else line = segJoin(line, piece);
    }
    push();
  }
  return lines;
}
function columns(table, width) {
  const wide = table.right.map((_, c) =>
    Math.max(...table.rows.map((cells) => width(cells[c]))),
  );
  const total = wide.reduce((sum, w) => sum + w, 0);
  return { table, wide, width: total + GAP * (wide.length - 1) };
}
function rowSegs(p, grid, width) {
  const segs = [];
  let at = 0, // where the words so far end
    left = 0; // where the column starts
  p.cells.forEach((cell, c) => {
    const own = width(cell);
    if (cell.length) {
      const start = left + (p.table.right[c] ? grid.wide[c] - own : 0);
      segs.push({ ...cell[0], before: start - at }, ...cell.slice(1));
      at = start + own;
    }
    left += grid.wide[c] + GAP;
  });
  return segs;
}
// Words with the space after them, as segments: a word can change style
// in the middle ("**Pro**phase").
function segWords(runs) {
  const out = [];
  let word = [];
  for (const r of runs)
    for (const part of r.text.split(/(?<=\s)/)) {
      if (!part) continue;
      word = segJoin(word, [{ text: part, style: r.style }]);
      if (/\s$/.test(part)) {
        out.push(word);
        word = [];
      }
    }
  if (word.length) out.push(word);
  return out;
}
// Segments one after the other; touching ones of one style merge.
function segJoin(a, b) {
  const out = a.map((s) => ({ ...s }));
  for (const s of b) {
    const last = out[out.length - 1];
    if (last && last.style === s.style) last.text += s.text;
    else if (s.text) out.push({ ...s });
  }
  return out;
}
function segTrim(segs) {
  const out = segs.map((s) => ({ ...s }));
  while (out.length) {
    const last = out[out.length - 1];
    last.text = last.text.trimEnd();
    if (last.text) break;
    out.pop();
  }
  return out;
}
const lineWidth = (line, width) =>
  line.segs.reduce((sum, s) => sum + (s.before || 0), line.indent) +
  width(line.segs);
// The first lines, when there are more than fit. The last one says so, and
// `more` tells where the rest is.
function cutLines(lines, most, more) {
  if (lines.length <= most) return lines;
  const kept = lines.slice(0, Math.max(1, most - (more ? 1 : 0)));
  const last = kept.pop();
  kept.push({ ...last, segs: [...last.segs, { text: " …", style: 0 }] });
  if (more) kept.push({ segs: [{ text: more, style: 2 }], indent: 0 });
  return kept;
}
// The narrowest width that keeps the text on as few lines, as balance()
// in app/drop.js does for plain text.
function balanceRich(paras, max, width) {
  const lines = wrapRich(paras, max, width);
  if (lines.length < 2) return lines;
  let low = 0,
    high = 0;
  for (const p of paras) {
    if (p.table) {
      const grid = columns(p.table, width);
      if (grid.width <= max) {
        low = Math.max(low, grid.width);
        continue;
      }
    }
    const hang = wrapRich([{ ...p, runs: [] }], max, width)[0];
    const lead = hang.indent + width(hang.segs);
    for (const word of segWords(p.runs)) {
      const w = lead + width(segTrim(word));
      if (w <= max) low = Math.max(low, w);
    }
  }
  for (const line of lines) high = Math.max(high, lineWidth(line, width));
  high = Math.min(max, Math.ceil(high));
  while (high - low > 1) {
    const middle = (low + high) / 2;
    if (wrapRich(paras, middle, width).length > lines.length) low = middle;
    else high = middle;
  }
  return wrapRich(paras, high, width);
}

// Keep a block on screen and clear of the cards' area: if it overlaps, the
// nearest spot above, below or beside that area that fits on screen. Then,
// if that covers other text or something a drawing points at, the nearest
// free spot (app/place.js).
function place(rect, screen, zone, others = []) {
  const p = clearOfCards(rect, screen, zone);
  const taken = others.filter(Boolean);
  if (!taken.length) return p;
  const { nearestFree } =
    typeof module === "undefined" ? placement : require("./place");
  const { x, y } = nearestFree({ ...rect, ...p }, [zone, ...taken], screen);
  return { x, y };
}
function clearOfCards(rect, screen, zone) {
  const clamp = (v, size, max) =>
    Math.max(MARGIN, Math.min(v, max - size - MARGIN));
  let x = clamp(rect.x, rect.width, screen.width),
    y = clamp(rect.y, rect.height, screen.height);
  if (!zone) return { x, y };
  const z = {
    left: zone.x - CLEAR,
    top: zone.y - CLEAR,
    right: zone.x + zone.width + CLEAR,
    bottom: zone.y + zone.height + CLEAR,
  };
  const overlaps = (px, py) =>
    px < z.right &&
    px + rect.width > z.left &&
    py < z.bottom &&
    py + rect.height > z.top;
  if (!overlaps(x, y)) return { x, y };
  const fits = (p) =>
    p.x >= MARGIN &&
    p.y >= MARGIN &&
    p.x + rect.width <= screen.width - MARGIN &&
    p.y + rect.height <= screen.height - MARGIN;
  const options = [
    { x, y: z.bottom },
    { x, y: z.top - rect.height },
    { x: z.left - rect.width, y },
    { x: z.right, y },
  ].filter(fits);
  if (!options.length) return { x, y: screen.height - rect.height - MARGIN };
  const cost = (p) => Math.abs(p.x - x) + Math.abs(p.y - y);
  return options.sort((a, b) => cost(a) - cost(b))[0];
}

if (typeof module !== "undefined")
  module.exports = { wrap, wrapRich, balanceRich, cutLines, lineWidth, place };
else start();

function start() {
  const blocks = new Map();
  let zone = null;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = document.createElement("canvas").getContext("2d");

  scend.on("narrate", (m) => {
    if (m.zone !== undefined) {
      const moved = JSON.stringify(m.zone) !== JSON.stringify(zone);
      zone = m.zone;
      if (moved) for (const b of blocks.values()) position(b, "far");
    }
    if (m.op === "anchor") {
      // The bar grew or moved: the answer keeps hanging from its edge.
      for (const b of blocks.values())
        if (b.at) {
          b.at = m.at;
          position(b, "far");
        }
    } else if (m.op === "input")
      document.body.classList.toggle("input", m.allowed);
    else if (m.op === "clear") {
      for (const b of blocks.values()) leave(b);
      blocks.clear();
    } else if (m.op === "tone") {
      const b = blocks.get(m.id);
      if (b) b.el.dataset.tone = m.tone === "light" ? "light" : "dark";
    } else if (m.op === "pointer") {
      // Where the mouse is, from main (forwarded moves are unreliable on
      // Windows): over a block, it shows its close and takes the mouse. Main
      // may have let go of the mouse meanwhile, so every look is answered.
      let hot = false;
      for (const b of blocks.values()) {
        const r = b.el.getBoundingClientRect();
        const over =
          !b.el.classList.contains("leaving") &&
          m.x >= r.left - 10 &&
          m.x <= r.right + 10 &&
          m.y >= r.top - 10 &&
          m.y <= r.bottom + 10;
        b.el.classList.toggle("hot", over);
        hot ||= over;
      }
      scend.send("narrate:hover", hot);
    } else if (m.op === "remove") {
      const b = blocks.get(m.id);
      blocks.delete(m.id);
      if (b) leave(b);
    } else if (m.op === "set") {
      set(m);
      if (m.seq) {
        const b = blocks.get(m.id);
        scend.send("layer:placed", m.seq, [
          {
            id: m.id,
            box: boxOf(b),
            ...(b.loose && { moved: true, tone: b.el.dataset.tone }),
          },
        ]);
      }
    }
  });
  const boxOf = (b) => ({
    x: b.el.offsetLeft,
    y: b.el.offsetTop,
    width: b.el.offsetWidth,
    height: b.el.offsetHeight,
  });
  globalThis.layerBlocks = () => [...blocks.values()].map(boxOf);

  function leave(b) {
    b.el.classList.add("leaving");
    if (reduced.matches) return b.el.remove();
    undrop(b.el, b.rtl);
    for (const a of b.anims) a.cancel();
  }

  function set(m) {
    let b = blocks.get(m.id);
    const fresh = !b;
    if (fresh) {
      const el = document.createElement("div");
      el.className = "block";
      el.dir = "auto";
      const close = document.createElement("button");
      close.className = "close";
      close.setAttribute("aria-label", "Close");
      close.innerHTML =
        '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg>';
      const id = m.id;
      // Not onclick: while the bar has the keyboard, Windows gives this
      // window only the release of a click.
      close.onpointerup = (event) => {
        if (event.isTrusted) scend.send("narrate:close", id);
      };
      document.body.append(el);
      b = { el, close, lines: [], text: "", anims: [] };
      blocks.set(m.id, b);
    }
    b.el.dataset.tone = m.tone === "light" ? "light" : "dark";
    b.el.style.color = m.color || "";
    const changed = m.text !== b.text;
    b.text = m.text;
    // Where the background is now, also halfway through a move.
    const ink = b.el.querySelector(".ink");
    const was = ink && { width: ink.offsetWidth, height: ink.offsetHeight };
    // Direction of the text decides which way it is written.
    const paras = markdown.parse(m.text);
    b.el.textContent = markdown.plain(m.text);
    const rtl = (b.rtl = getComputedStyle(b.el).direction === "rtl");
    b.el.classList.toggle("rtl", rtl);
    const scale = (m.size || BASE) / BASE;
    b.el.style.fontSize = m.size ? m.size + "px" : "";
    const style = getComputedStyle(b.el);
    const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    // The model's width is the most a block may take, not what it fills.
    const auto = (wide) => Math.min(wide * scale, innerWidth * 0.6) - pad;
    let max = m.w
      ? Math.max(40, (m.w / 1000) * innerWidth - pad)
      : auto(AUTO_WIDTH);
    const width = measurer(b.el);
    // Scend's answer shows whole up to MOST lines, or what fits on screen.
    let usual = AUTO_WIDTH,
      most = Infinity;
    if (m.at) {
      const room = m.at.above ? m.at.y : innerHeight - m.at.y;
      const spare =
        parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + 60;
      const line = parseFloat(style.lineHeight);
      most = Math.max(2, Math.min(MOST, Math.floor((room - spare) / line)));
      // A table that needs the wider box to keep its columns gets it.
      const table = paras.some((p) => {
        const wide = p.table && columns(p.table, width).width;
        return wide > max && wide <= auto(WIDE);
      });
      if (!m.w && (table || wrapRich(paras, max, width).length > TALL)) {
        usual = WIDE;
        max = auto(WIDE);
      }
    }
    const linesAt = (wide) => {
      const all = balanceRich(paras, wide, width);
      const lines = cutLines(all, most, m.more).map((line) => ({
        indent: line.indent,
        segs: line.segs.map((s) => ({
          text: s.text,
          cls: classOf(s.style),
          whole: Boolean(s.style & (markdown.CODE | MARK)),
          ...(s.before && { before: s.before }),
        })),
      }));
      return Object.assign(lines, { cut: all.length > most });
    };
    let lines = linesAt(max);
    // A long answer comes with a picture of the screen: it may leave the bar
    // for an empty spot, before its first word shows.
    b.loose = null;
    if (m.at && m.picture) {
      const found = spotFor(m, b, (wide) => linesAt(auto(wide)), usual);
      if (found) {
        lines = found.lines;
        b.loose = { x: found.x, y: found.y };
        b.el.dataset.tone = found.tone;
      }
    }
    // Only lines that changed are written again.
    const keys = lines.map((line) =>
      JSON.stringify([
        line.indent,
        ...line.segs.map((s) => [s.cls, s.text, s.before]),
      ]),
    );
    let from = changed ? keys.findIndex((l, i) => l !== b.lines[i]) : -1;
    if (from < 0) from = lines.length;
    b.lines = keys;
    const parts = layLines(b.el, lines);
    b.el.append(b.close);
    // Scend's answer hangs from a point under the bar (`at`, in pixels),
    // centred on it; the model's blocks go where it put them.
    b.at = b.loose ? null : m.at;
    b.want = b.loose || {
      x: (m.x / 1000) * innerWidth,
      y: (m.y / 1000) * innerHeight,
    };
    position(b, !fresh);
    for (const a of b.anims) a.cancel();
    b.anims = [];
    if (reduced.matches) return;
    const same =
      was && was.width === b.el.offsetWidth && was.height === b.el.offsetHeight;
    if (fresh) {
      const delay = b.loose ? flight(b, m.at) : 0;
      b.anims = drop(b.el, parts, { rtl, delay });
    } else if (!same || from < lines.length)
      b.anims = drop(b.el, parts, { rtl, was, from });
  }

  // Widths to try after the usual one: narrower, wider, narrowest. One that
  // would hide a part of the answer is no option.
  const WIDTHS = [AUTO_WIDTH, 320, WIDE, 250];
  function spotFor(m, b, linesAt, usual) {
    const css = getComputedStyle(b.el);
    const tall = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
    const side = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight);
    const widths = [usual, ...WIDTHS.filter((w) => w !== usual)];
    const all = widths.map(linesAt);
    const options = all
      .filter((lines, i) => !i || !lines.cut)
      .map((lines) => {
        // Measured in place, as it will be drawn.
        layLines(b.el, lines);
        const box = b.el.querySelector(".lines");
        return {
          lines,
          width: Math.ceil(box.offsetWidth + side),
          height: Math.ceil(box.offsetHeight + tall),
        };
      });
    const map = quiet.look(m.picture, innerWidth);
    const spot = quiet.find(
      map,
      options,
      m.at,
      m.room || { x: 0, y: 0, width: innerWidth, height: innerHeight },
      { avoid: inTheWay(b, true) },
    );
    if (!spot) return null;
    const { lines, width, height } = options[spot.size];
    const light = map.light({ x: spot.x, y: spot.y, width, height });
    return { ...spot, lines, tone: light >= 128 ? "dark" : "light" };
  }
  // The ball travels from the bar to the spot, so the eye can follow it.
  // Returns how long that takes.
  function flight(b, from) {
    const size = b.el.querySelector(".ink").offsetHeight / b.lines.length;
    const ball = document.createElement("i");
    ball.className = "ball";
    ball.style.background = getComputedStyle(
      b.el.querySelector(".ink"),
    ).backgroundColor;
    const x = b.rtl ? b.el.offsetWidth - size / 2 : size / 2;
    const to = { x: b.el.offsetLeft + x, y: b.el.offsetTop + size / 2 };
    ball.style.left = to.x + "px";
    ball.style.top = to.y + "px";
    document.body.append(ball);
    const way = `translate(${from.x - to.x}px, ${from.y - to.y}px)`;
    const done = () => ball.remove();
    ball
      .animate(
        [
          { transform: way + " scale(0)" },
          { offset: 0.2, transform: way + " scale(1)" },
          { transform: "none" },
        ],
        { duration: FLIGHT, easing: "cubic-bezier(0.45, 0, 0.3, 1)" },
      )
      .finished.then(done, done);
    return FLIGHT - 40;
  }

  // Each style's own font, read from the stylesheet, so the lines break
  // where the words end. Code also takes its padding.
  function measurer(el) {
    const row = document.createElement("span");
    row.className = "ln";
    const styles = [0, 1, 2, 3, 4, 5, 6, 7, MARK];
    const probes = styles.map((style) => {
      const probe = document.createElement("span");
      probe.className = classOf(style);
      row.append(probe);
      return probe;
    });
    el.append(row);
    const fonts = new Map(),
      pads = new Map();
    styles.forEach((style, i) => {
      const css = getComputedStyle(probes[i]);
      fonts.set(style, css.font);
      pads.set(
        style,
        parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) || 0,
      );
    });
    row.remove();
    return (segs) => {
      let total = 0;
      for (const s of segs) {
        if (!s.text) continue;
        canvas.font = fonts.get(s.style) ?? fonts.get(0);
        total += canvas.measureText(s.text).width + (pads.get(s.style) || 0);
      }
      return total;
    };
  }

  // What a block must not cover.
  function inTheWay(b, answer) {
    return [
      // Making room for a drawing must not push the answer under the pill,
      // also not once the pill widens to type in.
      answer && zone?.pill && { ...zone.pill, x: zone.x, width: zone.width },
      ...[...blocks.values()].filter((o) => o !== b).map(boxOf),
      ...(globalThis.layerMarks?.() ?? []),
    ].filter(Boolean);
  }

  // Place the block, gliding there if it was already showing. "far" glides
  // only a longer way: text that follows the bar frame by frame just moves.
  function position(b, glide) {
    const before = b.el.getBoundingClientRect();
    const size = { width: b.el.offsetWidth, height: b.el.offsetHeight };
    const want = b.at
      ? {
          x: b.at.x - size.width / 2,
          y: b.at.above ? b.at.y - size.height : b.at.y,
        }
      : b.want;
    // The answer sits by the bar, in the cards' area: it goes when a card
    // opens.
    const p = place(
      { ...want, ...size },
      { width: innerWidth, height: innerHeight },
      b.at || b.loose ? null : zone,
      inTheWay(b, b.at || b.loose),
    );
    if (b.spot?.x === p.x && b.spot.y === p.y) return;
    b.spot = p;
    b.el.style.left = p.x + "px";
    b.el.style.top = p.y + "px";
    const dx = before.left - p.x,
      dy = before.top - p.y;
    const gliding = b.glide?.playState === "running";
    b.glide?.cancel();
    if (glide === "far") glide = gliding || Math.hypot(dx, dy) > 24;
    if (glide && !reduced.matches && (dx || dy))
      b.glide = b.el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: 360, easing: MOVE },
      );
  }
}
