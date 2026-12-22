// Solve x for the shared
// cubic-bezier(.16, 1, .3, 1) curve, then evaluate y.
function ease(x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let low = 0,
    high = 1;
  for (let i = 0; i < 12; i++) {
    const t = (low + high) / 2;
    const at = t * (0.48 + t * (-0.06 + 0.58 * t));
    if (at < x) low = t;
    else high = t;
  }
  return 1 - (1 - (low + high) / 2) ** 3;
}

module.exports = { ease };
