// Where on-screen text goes. Everything Scend writes or labels on a display
// is placed here, so two pieces of text never cover each other or the thing
// they are about. Plain geometry in the window's own pixels, used by the
// layer's page and by the tests.
(() => {
  const MARGIN = 8; // from the screen's edges
  const GAP = 8; // between two pieces of text

  const overlap = (a, b, gap = 0) =>
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y;
  const shared = (a, b) =>
    Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const inside = (r, screen) =>
    r.x >= MARGIN &&
    r.y >= MARGIN &&
    r.x + r.width <= screen.width - MARGIN &&
    r.y + r.height <= screen.height - MARGIN;
  const clamp = (r, screen) => ({
    ...r,
    x: Math.max(MARGIN, Math.min(r.x, screen.width - r.width - MARGIN)),
    y: Math.max(MARGIN, Math.min(r.y, screen.height - r.height - MARGIN)),
  });
  // The shortest distance between two boxes, 0 when they touch.
  const distance = (a, b) =>
    Math.hypot(
      Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width),
      Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height),
    );

  // The free spot nearest to where a box wants to be. The best spots always
  // touch an edge of something in the way, so only those are tried. With no
  // free spot left it takes the one that covers the least.
  function nearestFree(rect, obstacles, screen, gap = GAP) {
    const want = clamp(rect, screen);
    const near = obstacles.filter(Boolean);
    if (!near.some((o) => overlap(want, o, gap))) return want;
    const xs = new Set([want.x, MARGIN, screen.width - rect.width - MARGIN]);
    const ys = new Set([want.y, MARGIN, screen.height - rect.height - MARGIN]);
    for (const o of near) {
      xs.add(o.x - rect.width - gap).add(o.x + o.width + gap);
      ys.add(o.y - rect.height - gap).add(o.y + o.height + gap);
    }
    let best = null,
      least = null;
    for (const x of xs)
      for (const y of ys) {
        const r = { ...rect, x, y };
        if (!inside(r, screen)) continue;
        const cost = Math.hypot(x - want.x, y - want.y);
        if (!near.some((o) => overlap(r, o, gap))) {
          if (!best || cost < best.cost) best = { r, cost };
          continue;
        }
        const covered =
          near.reduce((sum, o) => sum + shared(r, o), 0) + cost / 1e4;
        if (!least || covered < least.covered) least = { r, covered };
      }
    return best?.r ?? least?.r ?? want;
  }

  const SIDES = ["right", "left", "below", "above"];
  function spots(size, target, d) {
    const cx = target.x + target.width / 2 - size.width / 2,
      cy = target.y + target.height / 2 - size.height / 2;
    const left = target.x - size.width - d,
      right = target.x + target.width + d;
    const above = target.y - size.height - d,
      below = target.y + target.height + d;
    return [
      ["right", right, cy],
      ["left", left, cy],
      ["below", cx, below],
      ["above", cx, above],
      ["below", right, below],
      ["above", right, above],
      ["below", left, below],
      ["above", left, above],
    ].map(([side, x, y]) => ({ side, x, y, ...size }));
  }
  // Text beside a target: eight spots at two distances, the cheapest that is
  // on screen and covers nothing. `light` is what it may cover if it must
  // (other controls). Falls back to the nearest free spot.
  function beside(
    size,
    target,
    { screen, obstacles = [], light = [], side = "auto", near = 12, far = 40 },
  ) {
    const solid = [...obstacles.filter(Boolean), target];
    let best = null;
    [near, far].forEach((d, ring) =>
      spots(size, target, d).forEach((r, i) => {
        if (!inside(r, screen)) return;
        if (solid.some((o) => o !== target && overlap(r, o, GAP))) return;
        const cost =
          ring * 30 +
          i * 4 +
          (SIDES.includes(side) && r.side !== side ? 200 : 0) +
          light.reduce((sum, o) => sum + shared(r, o) / 100, 0);
        if (!best || cost < best.cost) best = { r, cost };
      }),
    );
    const { x, y } =
      best?.r ??
      nearestFree(
        { ...size, x: target.x + target.width + near, y: target.y },
        solid,
        screen,
      );
    return { x, y, ...size };
  }

  // Where the line from a box's centre to a point leaves the box.
  function edgeToward(box, point, gap = 0) {
    const cx = box.x + box.width / 2,
      cy = box.y + box.height / 2;
    const dx = point.x - cx,
      dy = point.y - cy;
    if (!dx && !dy) return { x: cx, y: cy };
    const w = box.width / 2 + gap,
      h = box.height / 2 + gap;
    const t = Math.min(
      dx ? w / Math.abs(dx) : Infinity,
      dy ? h / Math.abs(dy) : Infinity,
    );
    return { x: cx + dx * t, y: cy + dy * t };
  }

  const api = {
    MARGIN,
    GAP,
    overlap,
    inside,
    clamp,
    distance,
    nearestFree,
    beside,
    edgeToward,
  };
  if (typeof module !== "undefined") module.exports = api;
  else globalThis.placement = api;
})();
