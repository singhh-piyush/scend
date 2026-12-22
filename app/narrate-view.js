// Narration blocks (DESIGN.md, board 2). Each block arrives as a ball that
// stretches into the background while its words rise (app/drop.js), and
// leaves the same way. The background is as wide as the longest line. While
// no task runs, hovering a block shows a close button (main lets the window
// take the mouse only then). Main (app/narrate.js) decides what may be
// shown; this only draws it, as plain text.
const MOVE = "cubic-bezier(0.16, 1, 0.3, 1)";
const BASE = 17; // px, the normal text size; the padding scales with it
const AUTO_WIDTH = 420; // the widest block at the normal size, when the model gives no width
const MARGIN = 8; // from the screen's edges
const CLEAR = 24; // from the cards' area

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

if (typeof module !== "undefined") module.exports = { wrap, place };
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
        scend.send("layer:placed", m.seq, [{ id: m.id, box: boxOf(b) }]);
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
    b.el.textContent = m.text;
    const rtl = (b.rtl = getComputedStyle(b.el).direction === "rtl");
    b.el.classList.toggle("rtl", rtl);
    const scale = (m.size || BASE) / BASE;
    b.el.style.fontSize = m.size ? m.size + "px" : "";
    const style = getComputedStyle(b.el);
    canvas.font = style.font;
    const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    // The model's width is the most a block may take, not what it fills.
    const max = m.w
      ? Math.max(40, (m.w / 1000) * innerWidth - pad)
      : Math.min(AUTO_WIDTH * scale, innerWidth * 0.6) - pad;
    const measure = (t) => canvas.measureText(t).width;
    const lines = balance(m.text, max, measure, wrap);
    let from = changed ? lines.findIndex((l, i) => l !== b.lines[i]) : -1;
    if (from < 0) from = lines.length;
    b.lines = lines;
    const parts = layLines(b.el, lines);
    b.el.append(b.close);
    // Scend's answer hangs from a point under the bar (`at`, in pixels),
    // centred on it; the model's blocks go where it put them.
    b.at = m.at;
    b.want = m.at || {
      x: (m.x / 1000) * innerWidth,
      y: (m.y / 1000) * innerHeight,
    };
    position(b, !fresh);
    for (const a of b.anims) a.cancel();
    b.anims = [];
    if (reduced.matches) return;
    const same =
      was && was.width === b.el.offsetWidth && was.height === b.el.offsetHeight;
    if (fresh) b.anims = drop(b.el, parts, { rtl });
    else if (!same || from < lines.length)
      b.anims = drop(b.el, parts, { rtl, was, from });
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
    // The answer sits by the bar, in the cards' area: no card is open
    // while it shows (a new task clears it).
    const p = place(
      { ...want, ...size },
      { width: innerWidth, height: innerHeight },
      b.at ? null : zone,
      [
        // Making room for a drawing must not push it under the pill, also
        // not once the pill widens to type in.
        b.at && zone?.pill && { ...zone.pill, x: zone.x, width: zone.width },
        ...[...blocks.values()].filter((o) => o !== b).map(boxOf),
        ...(globalThis.layerMarks?.() ?? []),
      ],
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
