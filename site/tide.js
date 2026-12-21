// Tide, the Scend mark, for the website. The wave paths and the motion are
// copied from the app (app/tide.js: smoothWave and barWaves; app/bar-motion.js:
// TideMotion) so the site shows the same water as the real bar. Keep them in
// step when the app's Tide changes.
(() => {
  const VIEW = { left: 96, right: 224, bottom: 200 };
  function smoothWave({ base, period, harmonics }, steps = 16) {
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
    const from = VIEW.left - period,
      to = VIEW.right + period;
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
    return d + " V" + VIEW.bottom + " H" + r(from) + " Z";
  }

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

  class TideMotion {
    time = 0;
    level = 0;
    rate = 1;
    sweep = 1;
    constructor(tide = barTide()) {
      this.tide = tide;
      this.phase = tide.layers.map(() => Math.random());
    }
    static target(state, age = 0, volume = 0) {
      let speed = 1,
        lift = 0,
        front = 1;
      switch (state) {
        case "listening":
          speed = 0.84;
          lift = 2 + volume * 17;
          break;
        case "working":
          speed = 1.56;
          lift = 10;
          break;
        case "drawing":
          speed = 1.22;
          lift = 8;
          front = 1.8;
          break;
        case "paused":
          speed = 0;
          lift = -17;
          break;
        case "done":
          speed = 0.72;
          lift = 11 + 16 * Math.sin(Math.PI * Math.min(1, age / 780));
          break;
        case "result":
        case "notice":
          speed = 0.42;
          lift = -6;
          break;
      }
      return { speed, lift, front };
    }
    advance(ms, state, age, volume) {
      const { speed, lift, front } = TideMotion.target(state, age, volume);
      const mix = 1 - Math.exp(-ms / 105);
      this.rate += (speed - this.rate) * mix;
      this.sweep += (front - this.sweep) * mix;
      this.level += (lift - this.level) * mix;
      if (state === "paused" && this.rate < 0.001) {
        this.rate = 0;
        this.level = lift;
      }
      const step = ms * this.rate;
      this.time += step;
      const { layers } = this.tide;
      layers.forEach((layer, i) => {
        const period =
          i === layers.length - 1 ? layer.ms / this.sweep : layer.ms;
        this.phase[i] = (this.phase[i] + step / period) % 1;
      });
    }
    get y() {
      return (
        -this.level -
        this.tide.swell * (1 - Math.cos((Math.PI * this.time) / 3000))
      );
    }
  }

  // Bind a Tide to the three paths in an SVG. `speed` scales time, so a big
  // mark can move at a calmer pace than the 22 px one in the bar.
  function mountTide(svg, speed = 1) {
    const motion = new TideMotion();
    const paths = [".back", ".mid", ".front"].map((s) => svg.querySelector(s));
    motion.tide.layers.forEach((layer, i) => {
      paths[i].setAttribute("d", layer.d);
      paths[i].setAttribute("opacity", layer.opacity);
    });
    let state = "thinking",
      changed = performance.now(),
      volume = 0;
    const paint = () =>
      paths.forEach((p, i) =>
        p.setAttribute(
          "transform",
          "translate(" +
            motion.tide.layers[i].shift * motion.phase[i] +
            " " +
            motion.y +
            ")",
        ),
      );
    paint();
    return {
      set(next) {
        if (next !== state) changed = performance.now();
        state = next;
      },
      get state() {
        return state;
      },
      volume(v) {
        volume = v;
      },
      // Settle on the state's level at once, for reduced motion.
      settle() {
        for (let i = 0; i < 40; i++) motion.advance(64, state, 2000, volume);
        paint();
      },
      step(ms, now) {
        motion.advance(ms * speed, state, now - changed, volume);
        paint();
      },
    };
  }

  window.ScendTide = { mountTide };
})();
