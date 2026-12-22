// Tide, the Scend mark: the bar's pill partly filled with water. Each wave
// layer repeats every `amps.length` half-waves, so scrolling it by exactly
// that distance loops without a seam (docs/design Tide.dc.html).
function wave(x0, y, half, amps, count, bottom) {
  let d = "M" + x0 + " " + y;
  for (let i = 0; i < count; i++) {
    const a = amps[i % amps.length] * (i % 2 ? 1 : -1);
    d += " q" + half / 2 + " " + a + " " + half + " 0";
  }
  return d + " V" + bottom + " H" + x0 + " Z";
}

// The small mark, drawn in a 120 × 56 box: two layers scrolling in
// opposite directions. `shift` is one repeat of each layer.
const smallTide = {
  back: { d: wave(-120, 27, 30, [10, 6, 12, 8], 12, 60), shift: -120 },
  front: { d: wave(-96, 31, 24, [8, 12, 6, 10], 14, 60), shift: 96 },
};

// The bar's round mark looks through x 96–224 of a 320 × 128 box (the
// circle is 128 units across). Each water layer is a sum of sines that
// repeats every `period` units, drawn as cubic Béziers from the exact
// slope, so no joint has a corner. Uneven harmonics make crests differ.
const VIEW = { left: 96, right: 224, bottom: 200 };
function smoothWave({ base, period, harmonics }, steps = 16, view = VIEW) {
  const turn = (2 * Math.PI) / period;
  const y = (x) =>
    base -
    harmonics.reduce((s, [n, a, p]) => s + a * Math.sin(turn * n * x + p), 0);
  const slope = (x) =>
    -harmonics.reduce(
      (s, [n, a, p]) => s + a * turn * n * Math.cos(turn * n * x + p),
      0,
    );
  const r = (v) => Math.round(v * 100) / 100;
  const h = period / steps;
  // One repeat beyond each side, so a scroll either way never shows an end.
  const from = view.left - period,
    to = view.right + period;
  let d = "M" + r(from) + " " + r(y(from));
  for (let i = 0; from + i * h < to - 1e-6; i++) {
    const x = from + i * h,
      x1 = x + h;
    d +=
      " C" +
      [
        x + h / 3,
        y(x) + (slope(x) * h) / 3,
        x1 - h / 3,
        y(x1) - (slope(x1) * h) / 3,
        x1,
        y(x1),
      ]
        .map(r)
        .join(" ");
  }
  return d + " V" + view.bottom + " H" + r(from) + " Z";
}

// The bar mark: wide uneven crests, layers crossing in opposite directions.
// Layers run back, middle, front. `ms` is one repeat at rest speed, `dir` the
// scroll direction, `swell` the shared rise and fall. At 22 px one unit is
// 0.17 px, so the front layer moves 2–3 px a second.
const barWaves = {
  swell: 3,
  layers: [
    {
      base: 46,
      period: 256,
      harmonics: [
        [1, 3.5, 0.4],
        [2, 7, 0],
      ],
      ms: 49000,
      dir: -1,
      opacity: 0.24,
    },
    {
      base: 56,
      period: 224,
      harmonics: [
        [1, 3, 1.3],
        [2, 6.5, 0.7],
      ],
      ms: 25700,
      dir: 1,
      opacity: 0.5,
    },
    {
      base: 66,
      period: 192,
      harmonics: [
        [1, 3.5, 2.1],
        [2, 8, 0.2],
      ],
      ms: 14300,
      dir: -1,
      opacity: 1,
    },
  ],
};

function barTide() {
  return {
    swell: barWaves.swell,
    layers: barWaves.layers.map((layer) => ({
      ...layer,
      d: smoothWave(layer),
      shift: layer.dir * layer.period,
    })),
  };
}

// Home's water, back to front: long swells that drift a few pixels a second.
// Drawn wide enough for the display, plus the period it slides by.
function homeSwells(room = Math.max(1000, screen.width)) {
  return [
    {
      base: 70,
      period: 760,
      ms: 95000,
      harmonics: [
        [1, 26, 0.4],
        [2, 9, 0],
      ],
    },
    {
      base: 100,
      period: 620,
      ms: 70000,
      back: true,
      harmonics: [
        [1, 22, 1.9],
        [2, 8, 0.7],
      ],
    },
    {
      base: 132,
      period: 540,
      ms: 52000,
      harmonics: [
        [1, 20, 3.4],
        [2, 7, 0.2],
      ],
    },
  ].map((swell) => ({
    ...swell,
    d: smoothWave(swell, 16, { left: 0, right: room, bottom: 300 }),
    width: room + swell.period,
    height: 300,
  }));
}

if (typeof module !== "undefined")
  module.exports = { wave, smallTide, smoothWave, barTide, homeSwells };
