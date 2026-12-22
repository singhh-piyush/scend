// Finds an empty part of the screen for a long answer (app/narrate-view.js).
// Works on the brightness of a small picture of the screen: words, icons and
// photos have many edges, empty parts have none. Plain arithmetic, used by
// the layer's page, by main and by the tests.
(() => {
  const STEP = 9; // brightness steps up to this are gradients, not content
  const FREE = 0.03; // mean ink that still counts as empty: a few thin lines
  const WORD = 0.16; // ink of a cell with part of a word; a thin line has less
  const CELL = 20; // px
  const AIR = 20; // px kept free around the text
  const MARGIN = 12; // px from the edges of the room
  const STRIDE = 10; // px between the spots that are tried
  const FEWER = 0.7; // moving to a spot that isn't empty must pay off this much

  // NativeImage bytes (BGRA or RGBA) to brightness.
  function luma(bytes) {
    const out = new Uint8Array(bytes.length >> 2);
    for (let i = 0; i < out.length; i++)
      out[i] =
        (bytes[i * 4 + 1] * 183 + (bytes[i * 4] + bytes[i * 4 + 2]) * 36) >> 8;
    return out;
  }

  // `picture` is { luma, width, height }; `width` is the screen's in px.
  // Boxes are in the screen's px.
  function look(picture, width) {
    const { luma: v, width: w, height: h } = picture;
    const scale = w / width;
    // Sums of everything above and left of each point: any box is 4 reads.
    const row = w + 1;
    const inks = new Float64Array(row * (h + 1)),
      lights = new Float64Array(row * (h + 1));
    for (let y = 0; y < h; y++) {
      let ink = 0,
        light = 0;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const edge =
          Math.abs(v[i] - (x + 1 < w ? v[i + 1] : v[i])) +
          Math.abs(v[i] - (y + 1 < h ? v[i + w] : v[i]));
        ink += Math.min(1, Math.max(0, edge - STEP) / 40);
        light += v[i];
        const at = (y + 1) * row + x + 1;
        inks[at] = inks[at - row] + ink;
        lights[at] = lights[at - row] + light;
      }
    }
    const mean = (sums, r) => {
      const at = (n, most) => Math.max(0, Math.min(most, Math.round(n)));
      const x0 = at(r.x * scale, w),
        x1 = at((r.x + r.width) * scale, w),
        y0 = at(r.y * scale, h),
        y1 = at((r.y + r.height) * scale, h);
      const all =
        sums[y1 * row + x1] -
        sums[y0 * row + x1] -
        sums[y1 * row + x0] +
        sums[y0 * row + x0];
      return all / Math.max(1, (x1 - x0) * (y1 - y0));
    };
    const ink = (r) => mean(inks, r);
    // Nothing in the box, not even one word at its edge.
    const empty = (r) => {
      if (ink(r) >= FREE) return false;
      const right = r.x + r.width,
        bottom = r.y + r.height;
      for (let y = r.y; y < bottom; y += CELL)
        for (let x = r.x; x < right; x += CELL) {
          const cell = {
            x: Math.min(x, right - CELL),
            y: Math.min(y, bottom - CELL),
            width: CELL,
            height: CELL,
          };
          if (ink(cell) > WORD) return false;
        }
      return true;
    };
    return { ink, empty, light: (r) => mean(lights, r) };
  }

  const grow = (r, by) => ({
    x: r.x - by,
    y: r.y - by,
    width: r.width + 2 * by,
    height: r.height + 2 * by,
  });
  const meets = (a, b) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;

  // Where an answer goes. `sizes` are the same text at several widths, the
  // usual one first. `home` is where it hangs from the bar: the middle of its
  // top edge, or of its bottom edge with `above`. `room` is the part of the
  // screen to use, `avoid` what it must never cover, `focus` what the person
  // is busy with, kept clear when it moves. Returns { x, y, size }, or null to stay at the bar: nothing
  // is there, or no other spot is much better.
  function find(map, sizes, home, room, { avoid = [], focus = [] } = {}) {
    const hung = (s) => ({
      ...s,
      x: home.x - s.width / 2,
      y: home.above ? home.y - s.height : home.y,
    });
    const usual = hung(sizes[0]);
    // Not looking on the bar's side, where the bar itself is.
    const below = {
      x: usual.x - 10,
      y: home.above ? usual.y - 10 : usual.y,
      width: usual.width + 20,
      height: usual.height + 10,
    };
    if (map.empty(below) && !avoid.some((o) => meets(usual, o))) return null;
    const weigh = (r) => map.ink(grow(r, 10)) * r.width * r.height;
    const taken = [...avoid, ...focus];
    let free = null,
      least = null;
    sizes.forEach((s, size) => {
      const start = hung(s);
      const left = room.x + MARGIN,
        top = room.y + MARGIN,
        right = room.x + room.width - s.width - MARGIN,
        bottom = room.y + room.height - s.height - MARGIN;
      const xs = [start.x],
        ys = [start.y];
      for (let x = left; x <= right; x += STRIDE) xs.push(x);
      for (let y = top; y <= bottom; y += STRIDE) ys.push(y);
      for (const y of ys)
        for (const x of xs) {
          if (x < left || x > right || y < top || y > bottom) continue;
          // A width other than the usual one counts as a small detour.
          const far = Math.hypot(x - start.x, y - start.y) + size * 40;
          if (free && far >= free.far) continue;
          const r = { x, y, width: s.width, height: s.height };
          if (taken.some((o) => meets(r, o))) continue;
          if (map.empty(grow(r, AIR))) free = { x, y, size, far };
          else if (!free) {
            const cost = weigh(r) + far * 0.5;
            if (!least || cost < least.cost) least = { x, y, size, cost };
          }
        }
    });
    if (free) return { x: free.x, y: free.y, size: free.size };
    if (!least || least.cost > weigh(usual) * FEWER) return null;
    return { x: least.x, y: least.y, size: least.size };
  }

  const quiet = { luma, look, find };
  if (typeof module !== "undefined") module.exports = quiet;
  else globalThis.quiet = quiet;
})();
