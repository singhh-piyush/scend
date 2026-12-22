// The icon at a bare point on the screen, found by its own pixels: what
// stands out from the colour behind it, near the point. An arrow can then
// stop at its edge, and a frame can fit it. Returns null when there is no
// small thing of its own there, such as inside a photo or a block of text.
const NEAR = 10; // px from the point to the nearest pixel of the icon
const JOIN = 3; // px between parts of one icon
const LARGE = 60;
const SMALL = 5;

// data: BGRA. at: the point in the image. unit: image pixels per px.
function glyph({ data, width, height }, at, unit = 1) {
  if (data.length < width * height * 4) return null;
  // The commonest colour right around the point is what is behind the icon.
  const counts = new Map();
  const reach = Math.round(24 * unit);
  const x0 = Math.max(0, Math.round(at.x) - reach),
    x1 = Math.min(width, Math.round(at.x) + reach),
    y0 = Math.max(0, Math.round(at.y) - reach),
    y1 = Math.min(height, Math.round(at.y) + reach);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      const key =
        ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      const seen = counts.get(key);
      if (seen) seen.n++;
      else counts.set(key, { n: 1, i });
    }
  let back = null;
  for (const c of counts.values()) if (!back || c.n > back.n) back = c;
  if (!back) return null;
  const stands = (x, y) => {
    const i = (y * width + x) * 4;
    let far = 0;
    for (let k = 0; k < 3; k++)
      far = Math.max(far, Math.abs(data[i + k] - data[back.i + k]));
    return far > 36;
  };
  // The pixel that stands out nearest to the point.
  let start = null;
  const near = NEAR * unit;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const d = Math.hypot(x - at.x, y - at.y);
      if (d <= near && (!start || d < start.d) && stands(x, y))
        start = { x, y, d };
    }
  if (!start) return null;
  // Everything that hangs together with it, over small gaps.
  const join = Math.max(1, Math.round(JOIN * unit));
  const seen = new Uint8Array(width * height);
  const queue = [start];
  seen[start.y * width + start.x] = 1;
  let left = start.x,
    right = start.x,
    top = start.y,
    bottom = start.y;
  while (queue.length) {
    const p = queue.pop();
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
    if (Math.max(right - left, bottom - top) > LARGE * unit) return null;
    for (let y = Math.max(0, p.y - join); y <= p.y + join && y < height; y++)
      for (let x = Math.max(0, p.x - join); x <= p.x + join && x < width; x++) {
        const n = y * width + x;
        if (seen[n] || !stands(x, y)) continue;
        seen[n] = 1;
        queue.push({ x, y });
      }
  }
  // Cut off by the edge of the image: its real size is unknown.
  if (!left || !top || right === width - 1 || bottom === height - 1)
    return null;
  const box = {
    x: left,
    y: top,
    width: right - left + 1,
    height: bottom - top + 1,
  };
  return Math.max(box.width, box.height) < SMALL * unit ? null : box;
}

// Where something is drawn or written on the screen, as a coarse grid of 0 and
// 1, so a label can go where nothing is. step: image pixels per cell.
function busy({ data, width, height }, step) {
  const cols = Math.floor(width / step),
    rows = Math.floor(height / step);
  const cells = new Array(cols * rows).fill(0);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      let low = 255,
        high = 0;
      const x0 = Math.round(c * step),
        y0 = Math.round(r * step);
      for (let y = y0; y < Math.min(height, y0 + step); y++)
        for (let x = x0; x < Math.min(width, x0 + step); x++) {
          const v = data[(y * width + x) * 4 + 1];
          if (v < low) low = v;
          if (v > high) high = v;
        }
      if (high - low > 36) cells[r * cols + c] = 1;
    }
  return { cols, rows, cells };
}

// How many sides of a box have a line or an edge running along them, as a
// field or a button does. `reach`: how far off the box may be, in pixels.
function framed({ width, height, data }, box, reach) {
  const light = (x, y) => {
    const i = (y * width + x) * 4;
    return (data[i] + data[i + 1] * 2 + data[i + 2]) / 4;
  };
  const x0 = Math.round(box.x),
    y0 = Math.round(box.y),
    x1 = Math.round(box.x + box.width),
    y1 = Math.round(box.y + box.height);
  const side = (at, from, to, flat) => {
    // Corners may be round.
    const trim = (to - from) * 0.1;
    for (let p = at - reach; p <= at + reach; p++) {
      if (p < 1 || p + 1 >= (flat ? height : width)) continue;
      let n = 0,
        edge = 0;
      for (let q = Math.round(from + trim); q <= to - trim; q += 2) {
        if (q < 0 || q >= (flat ? width : height)) continue;
        n++;
        const [a, b] = flat
          ? [light(q, p - 1), light(q, p + 1)]
          : [light(p - 1, q), light(p + 1, q)];
        const c = flat ? light(q, p) : light(p, q);
        if (Math.max(Math.abs(c - a), Math.abs(c - b)) > 10) edge++;
      }
      if (n > 3 && edge >= n * 0.85) return 1;
    }
    return 0;
  };
  return (
    side(y0, x0, x1, true) +
    side(y1, x0, x1, true) +
    side(x0, y0, y1, false) +
    side(x1, y0, y1, false)
  );
}
module.exports = { busy, framed, glyph };
