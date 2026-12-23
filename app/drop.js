// How text arrives on screen: a small ball of the background colour pops up,
// stretches into the box behind the words, and the words rise out of it.
// Shared by the narration blocks (narrate-view.js) and the drawings' text
// (annotate-view.js). Every move is one browser animation, so nothing runs
// per frame in script.
const BALL = 130; // ms before the ball starts to stretch
const PACE = 0.62; // px of text per ms at the normal size
const LONGEST = 2200; // ms for all of a long text
const FADE = 150; // ms for a word to rise
const POP_UP = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const STRETCH = "cubic-bezier(0.42, 0, 0.58, 1)";
const SETTLE = "cubic-bezier(0.16, 1, 0.3, 1)";

// The narrowest width that keeps the text on as few lines, so the box ends
// where the words end. `wrap` breaks text at a width; no word that fits is
// broken to get there.
function balance(text, max, measure, wrap) {
  const lines = wrap(text, max, measure);
  let low = 0,
    high = 0;
  for (const word of String(text).split(/\s+/)) {
    const width = measure(word);
    if (width <= max) low = Math.max(low, width);
  }
  for (const line of lines) high = Math.max(high, measure(line));
  high = Math.min(max, Math.ceil(high));
  if (lines.length < 2) return lines;
  while (high - low > 1) {
    const middle = (low + high) / 2;
    if (wrap(text, middle, measure).length > lines.length) low = middle;
    else high = middle;
  }
  return wrap(text, high, measure);
}

// When each line starts and how long its words take.
function timing(widths, scale = 1, first = BALL) {
  const times = [];
  let at = first;
  for (const width of widths) {
    const ms = Math.max(300, width / (PACE * scale));
    times.push({ at, ms });
    at += ms - 30;
  }
  const last = times[times.length - 1];
  const over = (last.at + last.ms - first) / LONGEST;
  if (over > 1)
    for (const t of times) {
      t.at = first + (t.at - first) / over;
      t.ms /= over;
    }
  return times;
}

// When the STRETCH curve reaches a share of the way (0 to 1).
function reaches(share) {
  let low = 0,
    high = 1;
  for (let i = 0; i < 14; i++) {
    const t = (low + high) / 2;
    if (t * t * (3 - 2 * t) < share) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  return t * (1.26 * (1 - t) ** 2 + 1.74 * t * (1 - t) + t * t);
}

// The box's height over time: one line, then a line more as each is written.
function heights(times, line, pad) {
  const last = times[times.length - 1];
  const total = last.at + last.ms;
  const frames = [{ offset: 0, height: line + 2 * pad + "px" }];
  let end = 0;
  times.forEach(({ at }, i) => {
    if (!i) return;
    const start = Math.max(end, at - BALL);
    end = Math.min(total, start + Math.min(260, times[i - 1].ms));
    const height = (n) => line * n + 2 * pad + "px";
    frames.push(
      { offset: start / total, height: height(i), easing: SETTLE },
      { offset: end / total, height: height(i + 1) },
    );
  });
  frames.push({ offset: 1, height: line * times.length + 2 * pad + "px" });
  return { frames, total };
}

// Pieces that appear one after the other: words, or a couple of characters
// where the script has no spaces. Joined, they are the line again.
function pieces(line) {
  const wide = "\\u3000-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef";
  return (
    line.match(new RegExp(`[${wide}]{1,2}|[^\\s${wide}]+\\s*|\\s+`, "gu")) || [
      line,
    ]
  );
}

// Fill `el` with its background and lines. Text is always set as text.
// A line is a string, or styled segments from narrate-view.js:
// { indent, segs: [{ text, cls, whole }] }. A segment's words rise one by
// one, unless it is `whole` (a list marker, a piece of code). `before` is
// the space in front of a table's cell, in px.
function layLines(el, lines) {
  const ink = document.createElement("i");
  ink.className = "ink";
  const box = document.createElement("div");
  box.className = "lines";
  const textOf = (line) =>
    typeof line === "string" ? line : line.segs.map((s) => s.text).join("");
  // Moving a word needs a box of its own, which would reorder text that
  // runs right to left. That text only fades.
  const moves = !/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(
    lines.map(textOf).join(),
  );
  box.classList.toggle("moves", moves);
  for (const line of lines) {
    const row = document.createElement("span");
    row.className = "ln";
    const segs =
      typeof line === "string"
        ? [{ text: line }]
        : line.segs.length
          ? line.segs
          : [{ text: "" }];
    if (line.indent) row.style.paddingInlineStart = line.indent + "px";
    for (const seg of segs)
      for (const [i, piece] of (seg.whole
        ? [seg.text]
        : pieces(seg.text || " ")
      ).entries()) {
        const word = document.createElement("span");
        word.textContent = piece;
        if (seg.cls) word.className = seg.cls;
        if (seg.before && !i) word.style.marginInlineStart = seg.before + "px";
        row.append(word);
      }
    box.append(row);
  }
  el.replaceChildren(ink, box);
  return { ink, box };
}

const middleOf = (ball, rtl) =>
  (rtl ? `calc(100% - ${ball / 2}px)` : ball / 2 + "px") + ` ${ball / 2}px`;

// Animate the text in. `was` is the box's size before a change of text: the
// box then moves from there, and only the lines from `from` are written.
function drop(
  el,
  { ink, box },
  { rtl = false, delay = 0, was, from = 0 } = {},
) {
  const style = getComputedStyle(el);
  const pad = parseFloat(style.paddingTop);
  const side = parseFloat(style.paddingLeft);
  const rows = [...box.children].slice(from);
  const scale = parseFloat(style.fontSize) / 17;
  const anims = [];
  const run = (target, frames, options) =>
    anims.push(
      target.animate(frames, {
        fill: "backwards",
        ...options,
        delay: delay + (options.delay || 0),
      }),
    );
  // Everything is measured before the first animation starts.
  const full = box.offsetWidth;
  const line = box.offsetHeight / box.children.length;
  const words = rows.map((row) =>
    [...row.children].map((el) => ({
      el,
      at: rtl ? full - el.offsetLeft - el.offsetWidth : el.offsetLeft,
      width: el.offsetWidth,
    })),
  );
  const widths = words.map((list) =>
    list.reduce((most, w) => Math.max(most, w.at + w.width), 1),
  );
  const outer = el.offsetWidth;
  const times = rows.length ? timing(widths, scale, was ? 60 : BALL) : [];
  const ball = Math.min(line + 2 * pad, outer);
  if (was)
    run(
      ink,
      [
        { width: was.width + "px", height: was.height + "px" },
        { width: outer + "px", height: el.offsetHeight + "px" },
      ],
      { duration: 360, easing: SETTLE },
    );
  else {
    const tall = heights(times, line, pad);
    ink.style.transformOrigin = middleOf(ball, rtl);
    run(ink, [{ transform: "scale(0)" }, { transform: "none" }], {
      duration: 300,
      easing: POP_UP,
    });
    run(
      ink,
      [
        { width: ball + "px", borderRadius: ball / 2 + "px" },
        { width: outer + "px", borderRadius: style.borderRadius },
      ],
      { delay: BALL, duration: times[0].ms, easing: STRETCH },
    );
    run(ink, tall.frames, { duration: tall.total });
  }
  // On the first line a word waits until the box has stretched past it, so no
  // word shows outside the background. Below that the box is already there.
  const when = (w, i) => {
    const share =
      i || was
        ? w.at / widths[i]
        : (side + w.at + w.width - ball) / Math.max(1, outer - ball);
    return times[i].at + times[i].ms * reaches(Math.min(1, Math.max(0, share)));
  };
  const rise = box.classList.contains("moves");
  words.forEach((list, i) => {
    for (const w of list)
      run(
        w.el,
        [
          { opacity: 0, ...(rise && { transform: "translateY(0.3em)" }) },
          { opacity: 1, ...(rise && { transform: "none" }) },
        ],
        {
          delay: when(w, i),
          duration: FADE,
          easing: "ease-out",
        },
      );
  });
  return anims;
}

// The words fade, the box shrinks back to the ball, and the ball goes.
function undrop(el, rtl = false) {
  const ink = el.querySelector(".ink"),
    box = el.querySelector(".lines");
  const { offsetWidth: width, offsetHeight: height } = ink;
  const ball = Math.min(
    width,
    height,
    box.offsetHeight / box.children.length +
      2 * parseFloat(getComputedStyle(el).paddingTop),
  );
  ink.style.transformOrigin = middleOf(ball, rtl);
  box.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 110,
    fill: "forwards",
  });
  const done = () => el.remove();
  ink
    .animate(
      [
        {
          width: width + "px",
          height: height + "px",
          transform: "none",
          easing: STRETCH,
        },
        {
          offset: 0.62,
          width: ball + "px",
          height: ball + "px",
          borderRadius: ball / 2 + "px",
          transform: "none",
          easing: "ease-in",
        },
        {
          width: ball + "px",
          height: ball + "px",
          borderRadius: ball / 2 + "px",
          transform: "scale(0)",
        },
      ],
      { delay: 60, duration: 300, fill: "forwards" },
    )
    .finished.then(done, done);
}

if (typeof module !== "undefined")
  module.exports = { balance, timing, reaches, heights, pieces, layLines };
