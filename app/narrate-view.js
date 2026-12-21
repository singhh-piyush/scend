// Narration blocks (DESIGN.md, board 2). One dot leads each block: the words
// come out from behind it, it glides to the start of each next line and
// closes after the last one. Blocks arrive with a small grow and leave
// with a short fade. While no task runs, hovering a block shows a close
// button (main lets the window take the mouse only then). Main (app/narrate.js) decides what may be shown; this only
// draws it, as plain text.
const SPEED = 640; // px of text written per second
const GLIDE = 170; // ms from the end of a line to the start of the next
const POP = 120; // ms for the dot to open
const WRITE = "cubic-bezier(0.33, 0, 0.2, 1)";
const MOVE = "cubic-bezier(0.16, 1, 0.3, 1)";
const BASE = 17; // px, the normal text size; padding and dot scale with it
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

  let pointerOver = false;
  scend.on("narrate", (m) => {
    if (m.zone !== undefined) {
      const moved = JSON.stringify(m.zone) !== JSON.stringify(zone);
      zone = m.zone;
      if (moved) for (const b of blocks.values()) position(b, false);
    }
    if (m.op === "input") document.body.classList.toggle("input", m.allowed);
    else if (m.op === "clear") {
      for (const b of blocks.values()) leave(b);
      blocks.clear();
    } else if (m.op === "tone") {
      const b = blocks.get(m.id);
      if (b) b.el.dataset.tone = m.tone === "light" ? "light" : "dark";
    } else if (m.op === "pointer") {
      // Where the mouse is, from main (forwarded moves are unreliable on
      // Windows): over a block, it shows its close and takes the mouse.
      let hot = null;
      for (const [id, b] of blocks) {
        const r = b.el.getBoundingClientRect();
        const over =
          !b.el.classList.contains("leaving") &&
          m.x >= r.left - 10 &&
          m.x <= r.right + 10 &&
          m.y >= r.top - 10 &&
          m.y <= r.bottom + 10;
        b.el.classList.toggle("hot", over);
        if (over) hot = id;
      }
      if ((hot !== null) !== pointerOver) {
        pointerOver = hot !== null;
        scend.send("narrate:hover", pointerOver);
      }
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

  // Fade, sink and shrink a little, then go.
  function leave(b) {
    for (const a of b.anims) a.cancel();
    b.el.classList.add("leaving");
    if (reduced.matches) return b.el.remove();
    b.el
      .animate(
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "translateY(4px) scale(0.95)" },
        ],
        {
          duration: 260,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "forwards",
        },
      )
      .finished.then(
        () => b.el.remove(),
        () => b.el.remove(),
      );
  }

  function set(m) {
    let b = blocks.get(m.id);
    const fresh = !b;
    if (fresh) {
      const el = document.createElement("div");
      el.className = "block";
      el.dir = "auto";
      const lines = document.createElement("div");
      const dot = document.createElement("i");
      dot.className = "dot";
      const close = document.createElement("button");
      close.className = "close";
      close.setAttribute("aria-label", "Close");
      close.innerHTML =
        '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg>';
      const id = m.id;
      close.onclick = (event) => {
        if (event.isTrusted) scend.send("narrate:close", id);
      };
      el.onmouseenter = () => scend.send("narrate:hover", true);
      el.onmouseleave = () => scend.send("narrate:hover", false);
      el.append(lines, dot, close);
      document.body.append(el);
      b = { el, box: lines, dot, close, lines: [], text: "", anims: [] };
      blocks.set(m.id, b);
    }
    b.el.dataset.tone = m.tone === "light" ? "light" : "dark";
    b.el.style.color = m.color || "";
    const changed = m.text !== b.text;
    b.text = m.text;
    b.el.textContent = "";
    b.el.append(b.box, b.dot, b.close);
    // Direction of the text decides which way it is written.
    b.box.textContent = m.text;
    const rtl = getComputedStyle(b.el).direction === "rtl";
    b.el.classList.toggle("rtl", rtl);
    const scale = (m.size || BASE) / BASE;
    b.el.style.fontSize = m.size ? m.size + "px" : "";
    b.gap = 10 * scale;
    const style = getComputedStyle(b.el);
    canvas.font = style.font;
    const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const max = m.w
      ? Math.max(40, (m.w / 1000) * innerWidth - pad)
      : Math.min(AUTO_WIDTH * scale, innerWidth * 0.6) - pad;
    const lines = wrap(m.text, max, (t) => canvas.measureText(t).width);
    b.el.style.width = m.w ? (m.w / 1000) * innerWidth + "px" : "";
    let from = changed ? lines.findIndex((l, i) => l !== b.lines[i]) : -1;
    if (changed && from < 0) from = lines.length;
    b.lines = lines;
    b.box.replaceChildren(
      ...lines.map((line) => {
        const ln = document.createElement("span");
        ln.className = "ln";
        const txt = document.createElement("span");
        txt.textContent = line || " ";
        ln.append(txt);
        return ln;
      }),
    );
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
    if (fresh)
      b.anims.push(
        b.el.animate(
          [
            { opacity: 0, transform: "scale(0.96)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 300, easing: MOVE },
        ),
      );
    if (changed && from < lines.length) write(b, from, rtl);
  }

  // Place the block, gliding there if it was already showing.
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
        ...[...blocks.values()].filter((o) => o !== b).map(boxOf),
        ...(globalThis.layerMarks?.() ?? []),
      ],
    );
    b.el.style.left = p.x + "px";
    b.el.style.top = p.y + "px";
    const dx = before.left - p.x,
      dy = before.top - p.y;
    if (glide && !reduced.matches && (dx || dy))
      b.el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: 360, easing: MOVE },
      );
  }

  // Write lines `from` onward, the dot just ahead of the words.
  function write(b, from, rtl) {
    const spans = [...b.box.children].map((ln) => ln.firstChild);
    const frames = [];
    let t = POP;
    const at = (span, end) => {
      const left = span.offsetLeft,
        width = span.offsetWidth;
      const g = b.gap;
      const x = rtl
        ? end
          ? left - g
          : left + width - g
        : end
          ? left + width + g
          : left + g;
      return { x, y: span.offsetTop + span.offsetHeight / 2 };
    };
    const start = at(spans[from], false);
    frames.push(
      { t: 0, ...start, s: 0, e: MOVE },
      { t: POP, ...start, s: 1, e: WRITE },
    );
    for (let i = from; i < spans.length; i++) {
      const span = spans[i];
      const duration = Math.max(220, (span.offsetWidth / SPEED) * 1000);
      if (i > from) {
        t += GLIDE;
        frames.push({ t, ...at(span, false), s: 1, e: WRITE });
      }
      const hidden = rtl
        ? "inset(-4px -4px -4px 100%)"
        : "inset(-4px 100% -4px -4px)";
      b.anims.push(
        span.animate(
          [{ clipPath: hidden }, { clipPath: "inset(-4px -4px -4px -4px)" }],
          { delay: t, duration, easing: WRITE, fill: "backwards" },
        ),
      );
      t += duration;
      frames.push({ t, ...at(span, true), s: 1, e: "ease-in-out" });
    }
    t += 160;
    const last = frames[frames.length - 1];
    frames.push({ t, x: last.x, y: last.y, s: 0 });
    b.anims.push(
      b.dot.animate(
        frames.map((f) => ({
          offset: f.t / t,
          transform: `translate(${f.x}px, ${f.y}px) scale(${f.s})`,
          easing: f.e || "ease-in",
        })),
        { duration: t },
      ),
    );
  }
}
