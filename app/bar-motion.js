// The bar's size follows its target like a weight on a spring. It keeps its
// speed when the target moves again, so typing fast never makes it jerk.
class Spring {
  static pull = 340;
  static drag = 31;
  speed = { width: 0, height: 0 };
  stop() {
    this.speed = { width: 0, height: 0 };
  }
  // Moves `size` toward `target`; returns whether it has arrived.
  step(size, target, ms) {
    let left = Math.min(64, Math.max(0, ms)) / 1000;
    while (left > 0) {
      const dt = Math.min(left, 0.004);
      left -= dt;
      for (const side of ["width", "height"]) {
        const force =
          (target[side] - size[side]) * Spring.pull -
          this.speed[side] * Spring.drag;
        this.speed[side] += force * dt;
        size[side] += this.speed[side] * dt;
      }
    }
    for (const side of ["width", "height"])
      if (
        Math.abs(target[side] - size[side]) > 0.1 ||
        Math.abs(this.speed[side]) > 4
      )
        return false;
    Object.assign(size, target);
    this.stop();
    return true;
  }
}

// Integrate velocity, never restart a loop. SVG units match the bar crop.
// The repeating crest pattern is exactly one shift wide on each layer.
// Nothing moves while the task waits for the person.
const still = (state) => state === "paused" || state === "asking";
class TideMotion {
  time = 0;
  level = 0;
  rate = 1;
  sweep = 1;
  constructor(tide = barTide()) {
    this.use(tide);
  }
  use(tide) {
    this.tide = tide;
    this.phase = tide.layers.map((_, i) => this.phase?.[i] ?? 0);
  }
  // Each state's speed, level and front-layer sweep.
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
      case "asking":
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
    if (still(state) && this.rate < 0.001) {
      this.rate = 0;
      this.level = lift;
    }
    const step = ms * this.rate;
    this.time += step;
    const { layers } = this.tide;
    layers.forEach((layer, i) => {
      const period = i === layers.length - 1 ? layer.ms / this.sweep : layer.ms;
      this.phase[i] = (this.phase[i] + step / period) % 1;
    });
  }
  // The shared level: state lift plus a slow 6 s swell.
  get y() {
    return (
      -this.level -
      this.tide.swell * (1 - Math.cos((Math.PI * this.time) / 3000))
    );
  }
}

// How long each of the bar's lines is, 0 to 1, for what the microphone hears
// in five bands. Low voices move the middle, high ones the ends. In silence a
// small ripple says that it still listens.
function voiceLines(levels, now, count = 18) {
  const half = (count - 1) / 2;
  return Array.from({ length: count }, (_, i) => {
    const out = Math.abs(i - half) / half;
    const at = out * (levels.length - 1);
    const low = Math.floor(at);
    const level =
      levels[low] +
      ((levels[low + 1] ?? levels[low]) - levels[low]) * (at - low);
    const heard = Math.max(0, (level - 0.14) / 0.86);
    const wobble = 0.78 + 0.22 * Math.sin(now / 90 + i * 1.7);
    const ripple = 0.14 + 0.04 * Math.sin(now / 420 - i * 0.6);
    return Math.min(1, Math.max(ripple, heard * wobble * (1 - 0.3 * out)));
  });
}
// The pen's round: it writes its line, holds, and goes back as the line
// fades. How much is written, how far back it is, and how clear the line is.
const penRound = 2100;
function penAt(ms) {
  const t = ms % penRound;
  const share = (from, long) => Math.min(1, Math.max(0, (t - from) / long));
  const smooth = (v) => v * v * (3 - 2 * v);
  const wrote = share(0, 1300);
  return {
    drawn: (wrote + smooth(wrote)) / 2,
    back: smooth(share(1560, 440)),
    ink: 1 - share(1500, 300),
  };
}

function barMotion(bar, send) {
  const stage = bar.parentElement,
    form = bar.querySelector("#command"),
    details = bar.querySelector("#details"),
    go = bar.querySelector("#go"),
    activity = bar.querySelector("#activity"),
    edge = stage.querySelector("#edge"),
    close = stage.querySelector("#close");
  const lines = voiceLines(Array(5).fill(0), 0).map(() =>
    stage.querySelector("#lines").appendChild(document.createElement("i")),
  );
  const long = lines.map(() => 0.14);
  const [line, pen] = bar.querySelector(".pen").children;
  const path = line.getTotalLength();
  function write({ drawn, back, ink }) {
    const at = line.getPointAtLength(path * (back ? 1 - back : drawn));
    const lift = 2.5 * Math.sin(Math.PI * back);
    line.style.strokeDasharray = `${path * drawn} ${path + 2}`;
    line.style.opacity = drawn < 0.01 ? 0 : ink;
    pen.setAttribute("transform", `translate(${at.x} ${at.y - lift})`);
  }
  write({ drawn: 1, back: 0, ink: 1 });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const tide = new TideMotion();
  const paths = [".back", ".mid", ".front"].map((name) =>
    bar.querySelector(".water " + name),
  );
  let waves;
  function look() {
    waves = tide.tide.layers.map((layer, i) => {
      paths[i].setAttribute("d", layer.d);
      paths[i].setAttribute("opacity", layer.opacity);
      return { el: paths[i], shift: layer.shift };
    });
    queue();
  }
  // A thin ring on whole device pixels: 1 px at 100 %, 2 px at 150–200 %.
  const water = bar.querySelector(".water");
  function ring() {
    const dpr = devicePixelRatio || 1;
    const width = Math.max(1, Math.round(1.1 * dpr)) / dpr;
    water.style.setProperty("--ring", width + "px");
    // Clip the water just inside the ring's outer edge so no gap shows.
    const unit = 128 / 22;
    water.querySelector(".ring").setAttribute("r", 64 - (width * unit) / 2);
    water
      .querySelector("#tideClip circle")
      .setAttribute("r", 64 - width * unit * 0.6);
  }
  let anchor,
    state = "input",
    changed = 0,
    last = 0,
    level = 0,
    heard = Array(5).fill(0);
  let frame,
    target,
    size,
    spring = new Spring(),
    moved = 0,
    area,
    closable = false,
    hot = false,
    away,
    visible = false,
    covered = false,
    steady = 0; // until then it takes a new size at once
  function queue() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function fit() {
    if (!anchor) return;
    // Natural size, independent of the animated clip. Never scale glyphs.
    const row = (state === "input" ? form : details).getBoundingClientRect();
    // Measured as it is at rest: while it pops up, the pill is drawn smaller.
    const scale = Number(getComputedStyle(bar).scale) || 1;
    const width = Math.ceil((row.width / scale).toFixed(2)),
      height = Math.ceil((row.height / scale).toFixed(2));
    if (target?.width === width && target.height === height) return;
    target = { width, height };
    queue();
  }
  function position() {
    if (!anchor) return;
    anchor.zoom = scend.zoom();
    const x = anchor.x / anchor.zoom,
      y = anchor.y / anchor.zoom;
    stage.style.setProperty("--x", x + "px");
    stage.style.setProperty("--y", y + "px");
    stage.style.setProperty(
      "--room",
      Math.max(1, Math.floor(2 * Math.min(x, innerWidth - x) - 16)) + "px",
    );
    stage.classList.toggle("up", anchor.up);
    ring();
    area = null;
    fit();
    queue();
  }
  function draw(now) {
    frame = null;
    if (!anchor || !target) return;
    const jump = !size || reduced.matches || !visible || now < steady;
    if (jump) {
      size = { ...target };
      spring.stop();
    }
    const settled = jump || spring.step(size, target, moved ? now - moved : 16);
    moved = settled ? 0 : now;
    if (
      !settled ||
      bar.style.width !== size.width + "px" ||
      bar.style.height !== size.height + "px"
    ) {
      bar.style.width = size.width + "px";
      bar.style.height = size.height + "px";
    }
    edge.style.width = size.width + "px";
    edge.style.height = size.height + "px";
    // The submit circle keeps to the right edge, and moves with it into Stop.
    go.style.setProperty("--edge", size.width - form.offsetWidth + "px");
    // Use the same frame for input and the review anchor. Native window
    // coordinates are DIPs. OS scale is already accounted for by Electron.
    const r = bar.getBoundingClientRect(),
      z = anchor.zoom;
    const rect = {
      x: r.x * z,
      y: r.y * z,
      width: r.width * z,
      height: r.height * z,
    };
    // The close button sits on the top right corner, inside the window.
    const corner = { x: r.right - 13, y: Math.max(0, r.top - 9) };
    close.style.translate = `${corner.x}px ${corner.y}px`;
    const rects = [rect];
    if (close.classList.contains("shown"))
      rects.push({
        x: corner.x * z,
        y: corner.y * z,
        width: 22 * z,
        height: 22 * z,
      });
    const key =
      visible && !covered
        ? JSON.stringify(
            rects.flatMap(Object.values).map((v) => Math.round(v * 10)),
          )
        : "";
    if (key !== area) {
      area = key;
      send("resize", key ? rects : [], 17 * z);
    }
    const moving = visible && state !== "input" && !reduced.matches;
    if (moving)
      tide.advance(
        last ? Math.min(64, Math.max(0, now - last)) : 0,
        state,
        Math.max(0, now - changed),
        level,
      );
    last = moving ? now : 0;
    // The lines follow the microphone: up at once, down more slowly.
    if (state === "listening")
      voiceLines(heard, moving ? now : 0).forEach((want, i) => {
        long[i] += (want - long[i]) * (want > long[i] ? 0.5 : 0.18);
        const inset = (10 * (1 - long[i])).toFixed(2);
        lines[i].style.clipPath = `inset(${inset}px 0 round 1.2px)`;
      });
    if (moving && state === "drawing") write(penAt(now - changed));
    if (state !== "input") {
      waves.forEach(({ el, shift }, i) =>
        el.setAttribute(
          "transform",
          "translate(" + shift * tide.phase[i] + " " + tide.y + ")",
        ),
      );
    }
    if (
      !settled ||
      bar.getAnimations().length ||
      (moving && (!still(state) || tide.rate))
    )
      queue();
  }
  function update(next, show, review, canClose = false) {
    const input = next === "input";
    if (next !== state) changed = performance.now();
    if (!visible && show) size = null;
    state = bar.dataset.state = next;
    visible = show;
    covered = review;
    closable = canClose && show && !review;
    showClose();
    form.inert = !input || !show || review;
    activity.inert = input || !show || review;
    bar.classList.toggle("visible", show);
    fit();
    queue();
  }
  // Hold each item at its previous centre as the row reflows. Animate
  // the translation alone so Stop, labels and Tide are never stretched.
  let previous = new Map();
  // Your words. Only what changed is written again, so the rest stays still.
  const spoken = details.querySelector("#words");
  function words(list) {
    const text = spoken.firstElementChild;
    if (!list.length) {
      if (spoken.hidden) return;
      if (visible && !covered && !reduced.matches) {
        // They leave upwards, as a step does.
        const ghost = spoken.cloneNode(true);
        ghost.removeAttribute("id");
        ghost.classList.add("gone");
        ghost.style.width = spoken.offsetWidth + "px";
        details.after(ghost);
        const fade = ghost.animate(
          [{ opacity: 1 }, { opacity: 0, transform: "translateY(-24px)" }],
          { duration: 170, easing: "ease-out", fill: "forwards" },
        );
        fade.onfinish = fade.oncancel = () => ghost.remove();
      }
      text.replaceChildren();
    }
    list.forEach(({ word, sure }, i) => {
      let el = text.children[i];
      if (el?.textContent !== word) {
        const next = document.createElement("i");
        next.textContent = word;
        if (el) el.replaceWith(next);
        else text.append(next);
        el = next;
      }
      el.classList.toggle("guess", !sure);
    });
    while (text.children.length > list.length) text.lastChild.remove();
    spoken.hidden = !list.length;
    details.classList.toggle("words", !!list.length);
  }
  // roll: the old words leave upwards and the new ones come in from below.
  let shown = false; // the word is on screen, not only read out
  function label(el, text, roll = false) {
    const old = shown ? el.textContent : "";
    const same = el.textContent === text;
    shown = !el.classList.contains("unseen");
    if (!same) el.textContent = text;
    const row = new Map();
    for (const item of details.children) {
      if (item.hidden || !item.id || item === spoken) continue;
      row.set(
        item,
        item.offsetLeft +
          item.offsetWidth / 2 -
          (item.offsetParent || details).offsetWidth / 2,
      );
    }
    const animate =
      visible && !covered && !reduced.matches && state !== "input" && !!text;
    const curve = "cubic-bezier(.16,1,.3,1)";
    if (animate) {
      for (const [item, x] of row) {
        const before = previous.get(item);
        if (before === undefined) {
          item.animate(
            [
              { opacity: 0, filter: "blur(2px)" },
              { opacity: 1, filter: "blur(0px)" },
            ],
            { duration: 145, delay: 45, fill: "backwards" },
          );
        } else if (Math.abs(x - before) > 1) {
          item.animate(
            [
              { transform: "translateX(" + (before - x) + "px)" },
              { transform: "none" },
            ],
            { duration: 360, easing: curve },
          );
        }
      }
    }
    const x = previous.get(el);
    previous = row;
    if (same) return;
    details.querySelector(".previous")?.remove();
    if (!animate || !shown || x === undefined || !(old || roll)) return;
    if (old) {
      const ghost = document.createElement("span");
      ghost.className = "previous";
      ghost.setAttribute("aria-hidden", "true");
      ghost.textContent = old;
      ghost.style.left = "calc(50% + " + x + "px)";
      el.before(ghost);
      const fade = ghost.animate(
        [
          { opacity: 1 },
          {
            opacity: 0,
            filter: "blur(2px)",
            transform: `translateY(${roll ? -24 : -3}px)`,
          },
        ],
        { duration: roll ? 260 : 95, easing: "ease-out", fill: "forwards" },
      );
      fade.onfinish = fade.oncancel = () => ghost.remove();
    }
    el.animate(
      [
        { opacity: 0, filter: "blur(2px)", translate: `0 ${roll ? 24 : 3}px` },
        { opacity: 1, filter: "blur(0px)", translate: "0 0" },
      ],
      {
        duration: roll ? 420 : 190,
        delay: 40,
        fill: "backwards",
        easing: curve,
      },
    );
  }
  const observer = new ResizeObserver(fit);
  observer.observe(form);
  observer.observe(details);
  document.fonts.ready.then(fit);
  look();
  ring();
  // Moving to a display with another scale changes the device pixel.
  (function watchScale() {
    matchMedia("(resolution: " + devicePixelRatio + "dppx)").addEventListener(
      "change",
      () => {
        ring();
        watchScale();
      },
      { once: true },
    );
  })();
  window.addEventListener("resize", position);
  reduced.addEventListener("change", () => {
    if (reduced.matches)
      bar.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    queue();
  });
  // The pointer over the bar or its close button. Leaving waits a moment,
  // so crossing from one to the other keeps the button.
  function hover(on, wait = 0) {
    clearTimeout(away);
    if (!on && wait) {
      away = setTimeout(hover, wait, false);
      return;
    }
    hot = on;
    showClose();
    queue();
  }
  function showClose() {
    close.classList.toggle(
      "shown",
      closable && (hot || close.matches(":focus-visible")),
    );
    close.inert = !closable;
  }
  for (const el of [bar, close]) {
    el.addEventListener("pointerenter", () => hover(true));
    el.addEventListener("pointerleave", () => hover(false, 160));
  }
  for (const event of ["focus", "blur"])
    close.addEventListener(event, () => {
      showClose();
      queue();
    });
  // Held clear until the task can show. Then the bar pops up in place and a
  // light runs once round its edge.
  // A task sent from the app. The pill stays clear until it shows that task:
  // the box it starts from is wider, and would be seen shrinking.
  let arriving = false;
  // Launched from the app: clear until its window has closed.
  function arrive(wait) {
    if (wait) {
      arriving = true;
      bar.classList.add("arriving");
      return;
    }
    if (!arriving) return;
    arriving = false;
    bar.classList.remove("arriving");
    if (!visible || covered) return;
    steady = performance.now() + 450;
    size = null;
    fit();
    if (!reduced.matches) {
      bar.animate([{ scale: 0.85 }, { scale: 1 }], {
        duration: 320,
        easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
      });
      bar.animate([{ opacity: 0 }, { opacity: 1 }], 110);
      edge.firstElementChild.animate(
        [
          { opacity: 1, strokeDasharray: "0 200", strokeDashoffset: 0 },
          { opacity: 1, strokeDasharray: "26 200", strokeDashoffset: -37 },
          { opacity: 1, strokeDasharray: "0 200", strokeDashoffset: -100 },
        ],
        { duration: 1000, delay: 120, easing: "ease-in-out" },
      );
    }
    queue();
  }
  return {
    update,
    hover,
    arrive,
    label,
    anchor(data) {
      anchor = data;
      position();
    },
    words,
    wrote: () => !spoken.hidden,
    volume(v, levels) {
      level = v;
      heard = levels ?? heard.map(() => 0);
      if (reduced.matches) queue();
    },
  };
}
if (typeof module !== "undefined")
  module.exports = { Spring, TideMotion, voiceLines, penAt, penRound };
