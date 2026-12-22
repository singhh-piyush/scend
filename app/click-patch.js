// Did a click change anything? The agent cursor is in Scend's screenshots:
// the driver leaves it out of its own captures only. Its arrow lands on the
// target just after the click, so a click that did nothing looked like one
// that worked. Before and after each click, this looks at the small area
// around the target with the arrow left out (clean-shot.js, Windows only).

// Ignore small compression noise and a blinking caret, not a new button.
const noise = (pixels) => Math.min(320, Math.ceil(pixels * 0.003));
function differs(first, second, limit) {
  if (!first.length || first.length !== second.length) return true;
  let different = 0;
  for (let i = 0; i < first.length; i += 4)
    if (
      Math.abs(first[i] - second[i]) +
        Math.abs(first[i + 1] - second[i + 1]) +
        Math.abs(first[i + 2] - second[i + 2]) >
        84 &&
      ++different > limit
    )
      return true;
  return false;
}

// The area around a click in physical pixels: the same share of the screen
// that the screenshot check compares (region in controls/review.js).
function clickRect(step, display) {
  const { width, height } = display;
  const shrink = Math.max(1, Math.max(width, height) / 1440);
  const wide = Math.max(0.5, Math.min(1, (height * 16) / (width * 9)));
  const w = Math.min(width, Math.round(240 * wide * shrink)),
    h = Math.min(height, Math.round(108 * wide * shrink));
  const place = (at, size, whole) =>
    Math.min(
      whole - size,
      Math.max(0, Math.round((at * whole) / 1000 - size / 2)),
    );
  return {
    x: display.x + place(step.x, w, width),
    y: display.y + place(step.y, h, height),
    width: w,
    height: h,
  };
}

// Two pictures of that area, { width, height, data } in BGRA.
const samePatch = (a, b) =>
  a.width === b.width &&
  a.height === b.height &&
  !differs(a.data, b.data, noise(a.width * a.height));

// More of a whole screenshot changed than the arrow, its glow and its click
// ring can cover where they were and where they are now: a menu or a dialog
// away from the target, so the click did something.
const ARROW = 6000;
const changedElsewhere = (first, second) => differs(first, second, ARROW);

module.exports = {
  noise,
  differs,
  clickRect,
  samePatch,
  changedElsewhere,
  ARROW,
};
