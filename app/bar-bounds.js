// The bar is one fixed, mostly transparent window. Only the pill and any
// open card take the mouse; the pill morphs in CSS inside the window, so the
// window itself never animates.
const frame = { width: 560, height: 720 };
// Room between the pill and the window edge: a little above a pill that
// grows down, more below one that grows up so its shadow still shows.
const gap = { down: 12, up: 40 };
// The widest and tallest states (approval) must fit beside a display edge.
const widest = 460;
const tallest = 184;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

// `pill` is where the pill sits on screen: the centre of its top edge for a
// pill that grows down, of its bottom edge for one that grows up (a bar the
// user dragged into the lower half of a display). Returns the window bounds
// and the same point relative to the window.
function barFrame(area, pill) {
  const width = Math.min(frame.width, area.width);
  const height = Math.min(frame.height, area.height);
  const up = pill?.up === true;
  const half = Math.min(widest / 2 + 12, area.width / 2);
  const x = Math.round(
    clamp(
      pill ? pill.x : area.x + area.width / 2,
      area.x + half,
      area.x + area.width - half,
    ),
  );
  const bottom = area.y + area.height;
  const y = Math.round(
    up
      ? clamp(pill.y, area.y + Math.min(tallest, area.height), bottom - 4)
      : clamp(
          pill ? pill.y : area.y + gap.down,
          area.y + 4,
          bottom - Math.min(tallest, area.height),
        ),
  );
  const bounds = {
    x: clamp(x - Math.round(width / 2), area.x, area.x + area.width - width),
    y: clamp(up ? y + gap.up - height : y - gap.down, area.y, bottom - height),
    width,
    height,
  };
  return {
    bounds,
    pill: { x, y, up },
    inside: { x: x - bounds.x, y: y - bounds.y, up },
  };
}

// After a drag, read the pill's new place from the window and the pill's
// rectangle inside it. The lower half of a display flips the bar to grow up.
function draggedPill(area, bounds, rect) {
  const top = bounds.y + rect.y;
  const up = top + rect.height / 2 > area.y + area.height / 2;
  return {
    x: bounds.x + rect.x + rect.width / 2,
    y: up ? top + rect.height : top,
    up,
  };
}

// The approval card is the pill, reshaped. Its window is exactly the card's
// final rectangle, laid over the pill: the same top edge (the bottom edge
// for a pill that grows up), centred on it. The pill always fits inside,
// so the card can start as the pill and grow, and at rest it fills the
// whole window (the exposure check in native.js samples the window).
// `from` is the pill's rectangle inside the window, where the morph starts.
const review = { width: 340, min: 170, max: 480, fallback: 220, radius: 20 };
// Without a visible pill, the card starts from an idle-sized pill.
const restingPill = { width: 320, height: 34 };
function reviewHeight(measured) {
  return Number.isFinite(measured)
    ? Math.round(Math.min(review.max, Math.max(review.min, measured)))
    : review.fallback;
}
function reviewBounds(area, pill, height = review.fallback, up = false) {
  const width = Math.min(review.width, area.width);
  // A tall pill (one holding a reply) still fits inside the card.
  if (pill) height = Math.max(height, Math.min(pill.height, review.max));
  height = Math.min(height, area.height);
  const right = area.x + area.width - width;
  const bottom = area.y + area.height - height;
  const center = pill ? pill.x + pill.width / 2 : area.x + area.width / 2;
  const x = Math.round(clamp(center - width / 2, area.x, right));
  const y = Math.round(
    clamp(
      pill
        ? up
          ? pill.y + pill.height - height
          : pill.y
        : area.y + (area.height - height) / 2,
      area.y,
      bottom,
    ),
  );
  const start = pill
    ? { x: pill.x - x, y: pill.y - y, width: pill.width, height: pill.height }
    : {
        x: (width - Math.min(restingPill.width, width)) / 2,
        y: up ? height - restingPill.height : 0,
        width: Math.min(restingPill.width, width),
        height: restingPill.height,
      };
  return { x, y, width, height, up, from: inside(start, width, height) };
}
// Keep a rectangle inside a width × height box.
function inside(r, width, height) {
  const w = Math.min(Math.round(r.width), width);
  const h = Math.min(Math.round(r.height), height);
  return {
    x: Math.round(clamp(r.x, 0, width - w)),
    y: Math.round(clamp(r.y, 0, height - h)),
    width: w,
    height: h,
  };
}
module.exports = {
  frame,
  inside,
  barFrame,
  draggedPill,
  review,
  reviewHeight,
  reviewBounds,
};
