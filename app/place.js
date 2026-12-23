// Where on-screen text goes. Everything Scend writes or labels on a display
// is placed here, so two pieces of text never cover each other or the thing
// they are about. Plain geometry in the window's own pixels, used by the
// layer's page and by the tests.
(() => {
  const MARGIN = 8; // from the screen's edges
  const GAP = 8; // between two pieces of text
  const APART = 24; // px from which words get an arrow or a line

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
  const onScreen = (r, screen) =>
    r.x >= 0 &&
    r.y >= 0 &&
    r.x + r.width <= screen.width &&
    r.y + r.height <= screen.height;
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
    // A spot that touches an edge exactly is free, whatever the rounding.
    const meets = (r, o) => overlap(r, o, gap - 0.01);
    if (!near.some((o) => meets(want, o))) return want;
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
        if (!near.some((o) => meets(r, o))) {
          if (!best || cost < best.cost) best = { r, cost };
          continue;
        }
        const covered =
          near.reduce((sum, o) => sum + shared(r, o), 0) + cost / 1e4;
        if (!least || covered < least.covered) least = { r, covered };
      }
    return best?.r ?? least?.r ?? want;
  }

  // Room for a picture. Where it was asked for if nothing is there, else the
  // nearest free spot, a step smaller each time none is left, down to `least`
  // of its size. `free` is false when even that covers something.
  const AIR = 16; // between a picture and anything else
  function room(rect, obstacles, screen, least = 0.5) {
    const near = obstacles.filter(Boolean);
    const clear = (r, gap) => !near.some((o) => overlap(r, o, gap));
    if (clear(rect, 0) && onScreen(rect, screen))
      return { ...rect, k: 1, free: true };
    let r;
    for (const k of [1, 0.85, 0.7, 0.6, 0.5, least]) {
      if (k < least) continue;
      const width = rect.width * k,
        height = rect.height * k;
      const spot = nearestFree(
        {
          x: rect.x + (rect.width - width) / 2,
          y: rect.y + (rect.height - height) / 2,
          width,
          height,
        },
        near,
        screen,
        AIR,
      );
      r = { ...spot, k, free: inside(spot, screen) && clear(spot, AIR - 0.02) };
      if (r.free) break;
    }
    return r;
  }

  // The words inside one picture. Words that fit in a shape belong there.
  // Words that run over other words, or over a shape too small for them, go
  // beside it. Both lists are boxes. Returns a box for each text, the same
  // one when it stays.
  function apart(texts, shapes) {
    const size = (b) => b.width * b.height;
    const holds = (s, t) =>
      t.width <= s.width * 1.25 &&
      t.height <= s.height * 1.25 &&
      Math.abs(t.x + t.width / 2 - s.x - s.width / 2) <= s.width / 2 &&
      Math.abs(t.y + t.height / 2 - s.y - s.height / 2) <= s.height / 2;
    // Words across the edge of a shape about their size are hard to read. A
    // much larger one is what the picture stands on.
    const halfOn = (t, s) => {
      const part = shared(t, s) / (size(t) || 1);
      return size(s) < 12 * size(t) && part > 0.1 && part < 0.9;
    };
    // A thin shape is a line under the words, not something they hide.
    const hides = (t, s) =>
      !holds(s, t) &&
      s.height > t.height * 0.4 &&
      (shared(t, s) > size(s) * 0.25 || halfOn(t, s));
    const out = texts.slice();
    const settled = [];
    const order = texts.map((t, i) => ({ t, i, over: false }));
    for (const o of order) o.over = shapes.some((s) => hides(o.t, s));
    order.sort((a, b) => a.over - b.over);
    for (const { t, i, over } of order) {
      // The same words twice are a shadow.
      const others = settled.filter((s) => s.text !== t.text);
      const hit = others.some(
        (s) => shared(t, s) > Math.min(size(t), size(s)) * 0.15,
      );
      if (over || hit) {
        const small = shapes.filter(
          (s) => !holds(s, t) && (hides(t, s) || size(s) < 6 * size(t)),
        );
        const gap = t.height * 0.3;
        const near = [...others, ...small];
        // Level with where it was, if that is close: names of parts in a
        // column stay a column.
        const level = near
          .flatMap((o) => [o.x + o.width + gap, o.x - t.width - gap])
          .map((x) => ({ ...t, x }))
          .filter(
            (r) =>
              Math.abs(r.x - t.x) <= t.width * 1.5 &&
              !near.some((o) => overlap(r, o, gap - 0.01)),
          )
          .sort((a, b) => Math.abs(a.x - t.x) - Math.abs(b.x - t.x))[0];
        if (level) {
          settled.push((out[i] = level));
          continue;
        }
        // It may leave the picture's frame, so the space has no edges.
        const far = 1e5;
        const move = (b) => ({ ...b, x: b.x + far, y: b.y + far });
        const spot = nearestFree(
          move(t),
          near.map(move),
          { width: 2 * far, height: 2 * far },
          gap,
        );
        out[i] = { ...t, x: spot.x - far, y: spot.y - far };
      }
      settled.push(out[i]);
    }
    return out;
  }

  // Letters drawn as a part of a shape, such as an X in a cell, moved so that
  // they don't stick out of the smallest shape they are mostly on.
  function within(box, shapes) {
    const size = (b) => b.width * b.height;
    const home = shapes
      .filter(
        (s) =>
          shared(box, s) > size(box) / 2 &&
          box.width <= s.width * 0.76 &&
          box.height <= s.height * 0.9,
      )
      .sort((a, b) => size(a) - size(b))[0];
    if (!home) return box;
    // Round shapes are narrower than their box above and below the middle.
    const dx = home.width * 0.12,
      dy = home.height * 0.05;
    const hold = (v, from, to) => Math.max(from, Math.min(v, to));
    return {
      ...box,
      x: hold(box.x, home.x + dx, home.x + home.width - dx - box.width),
      y: hold(box.y, home.y + dy, home.y + home.height - dy - box.height),
    };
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
    ].map(([side, x, y], i) => ({
      side,
      x,
      y,
      ...size,
      rank: i,
      corner: i > 3,
    }));
  }
  // Under or over a wide target, in line with one of its ends.
  function ends(size, target, d) {
    if (target.width < size.width + 16) return [];
    const end = target.x + target.width - size.width;
    const below = target.y + target.height + d,
      above = target.y - size.height - d;
    return [
      ["below", end, below],
      ["below", target.x, below],
      ["above", end, above],
      ["above", target.x, above],
    ].map(([side, x, y]) => ({ side, x, y, ...size, rank: 4 }));
  }
  // How much of what is on the screen a box covers, 0 to 1, and how much of it
  // a line to the target crosses. map: see busy() in glyph.js.
  const at = (map, x, y) => {
    const c = Math.floor(x / map.cell),
      r = Math.floor(y / map.cell);
    return c >= 0 && r >= 0 && c < map.cols && r < map.rows
      ? map.cells[r * map.cols + c]
      : 0;
  };
  function covers(map, box) {
    let n = 0,
      hit = 0;
    const step = map.cell / 2;
    for (let y = box.y; y <= box.y + box.height; y += step)
      for (let x = box.x; x <= box.x + box.width; x += step) {
        n++;
        hit += at(map, x, y);
      }
    return hit / n;
  }
  function crosses(map, box, target) {
    const c = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const from = edgeToward(box, c(target)),
      to = edgeToward(target, c(box), map.cell);
    const n = 12;
    let hit = 0;
    for (let i = 0; i <= n; i++)
      hit += at(
        map,
        from.x + ((to.x - from.x) * i) / n,
        from.y + ((to.y - from.y) * i) / n,
      );
    return hit / (n + 1);
  }
  // Text beside a target: eight spots at up to three distances, the cheapest
  // that is on screen and covers no other text of Scend's. `light` and `map`
  // are what it may cover if it must: other controls, and whatever else is on
  // the screen. Falls back to the nearest free spot.
  function beside(
    size,
    target,
    {
      screen,
      obstacles = [],
      light = [],
      map = null,
      side = "auto",
      near = 12,
      far = 40,
    },
  ) {
    const solid = [...obstacles.filter(Boolean), target];
    let best = null;
    [near, far, ...(map ? [far + 60] : [])].forEach((d, ring) =>
      [
        ...spots(size, target, d),
        ...(map ? ends(size, target, d) : []),
      ].forEach((r) => {
        if (!inside(r, screen)) return;
        if (solid.some((o) => o !== target && overlap(r, o, GAP))) return;
        const cost =
          ring * 30 +
          r.rank * 4 +
          (SIDES.includes(side) && r.side !== side ? 200 : 0) +
          light.reduce((sum, o) => sum + shared(r, o) / 100, 0) +
          // Without an arrow, words off its corner could be about a neighbour.
          (map && ring === 0 && r.corner && near < APART ? 60 : 0) +
          (map ? 500 * covers(map, r) + 120 * crosses(map, r, target) : 0);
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
    shared,
    inside,
    onScreen,
    clamp,
    distance,
    nearestFree,
    room,
    apart,
    within,
    beside,
    edgeToward,
  };
  if (typeof module !== "undefined") module.exports = api;
  else globalThis.placement = api;
})();
