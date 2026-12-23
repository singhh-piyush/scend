// The Scend website: the hero scene, the bar in it and the scroll reveals.
// Everything here is decoration; the page reads the same without JS.
// Sizes, times and curves of the bar, the reply, the approval card and the
// arrow are the app's own (app/bar-motion.js, app/drop.js, app/controls/
// review.css, app/cua.js). Keep them in step when the app's look changes.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const settle = "cubic-bezier(0.16, 1, 0.3, 1)";
  const popUp = "cubic-bezier(0.34, 1.56, 0.64, 1)";

  /* ── Scroll reveals ── */
  const items = $$(".reveal");
  if (reduce || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("in"));
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    items.forEach((el) => io.observe(el));
  }

  /* ── One moving thing at a time: the one nearest the middle ── */
  const movers = [];
  let active = null;
  function choose() {
    const middle = innerHeight / 2;
    let best = null,
      least = Infinity;
    for (const mover of movers) {
      const r = mover.el.getBoundingClientRect();
      if (r.bottom < 60 || r.top > innerHeight - 60) continue;
      const away = Math.max(0, r.top - middle, middle - r.bottom);
      if (away < least) [best, least] = [mover, away];
    }
    if (best === active) return;
    active = best;
    for (const mover of movers) {
      mover.el.classList.toggle("playing", mover === best);
      mover.change?.(mover === best);
    }
  }
  let queued = false;
  const chooseSoon = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      choose();
    });
  };
  addEventListener("scroll", chooseSoon, { passive: true });
  addEventListener("resize", chooseSoon);
  let last = 0;
  function frame(now) {
    const ms = last ? Math.min(64, now - last) : 16;
    last = now;
    active?.tick?.(ms, now);
    requestAnimationFrame(frame);
  }

  /* ── The lines of your voice (voiceLines in app/bar-motion.js) ── */
  function voice(box) {
    const count = 18;
    const lines = Array.from({ length: count }, () =>
      box.appendChild(document.createElement("i")),
    );
    const long = lines.map(() => 0.14);
    const half = (count - 1) / 2;
    const paint = () =>
      lines.forEach((el, i) => el.style.setProperty("--long", long[i]));
    paint();
    return (now, loud) => {
      const levels = [0, 1, 2, 3, 4].map(
        (n) =>
          loud *
          (0.5 + 0.5 * Math.sin(now / (110 + 37 * n) + n * 2)) *
          (1 - 0.1 * n),
      );
      for (let i = 0; i < count; i++) {
        const out = Math.abs(i - half) / half;
        const at = out * 4;
        const low = Math.floor(at);
        const level =
          levels[low] +
          ((levels[low + 1] ?? levels[low]) - levels[low]) * (at - low);
        const heard = Math.max(0, (level - 0.14) / 0.86);
        const wobble = 0.78 + 0.22 * Math.sin(now / 90 + i * 1.7);
        const ripple = 0.14 + 0.04 * Math.sin(now / 420 - i * 0.6);
        const want = Math.min(
          1,
          Math.max(ripple, heard * wobble * (1 - 0.3 * out)),
        );
        long[i] += (want - long[i]) * (want > long[i] ? 0.5 : 0.18);
      }
      paint();
    };
  }

  /* ── Hero stage ── */
  const stage = $("[data-stage]");
  if (stage) hero();
  function hero() {
    const scene = $(".scene", stage);
    const wins = Object.fromEntries(
      $$(".win", scene).map((w) => [w.dataset.win, w]),
    );
    const bar = $(".sbar", scene);
    const typed = $(".sbar-typed", bar);
    const middle = $(".sbar-middle", bar);
    const word = $(".sbar-state", bar);
    const said = $(".said", bar);
    const linesBox = $(".lines", bar);
    const agent = $(".agent", scene);
    const arrow = $("svg", agent);
    const reply = $(".reply", scene);
    const review = $(".review", scene);
    const drawing = $(".drawing", scene);

    // Window places. x, y: top left; z: depth; ry, rz: turn in degrees.
    const layouts = {
      wide: {
        w: 1160,
        h: 640,
        k: 1.5,
        front: { y: 194, z: 120, s: 1.12 },
        slots: {
          explorer: { x: 20, y: 150, z: -60, ry: 18, rz: 0 },
          ledger: { x: 740, y: 130, z: -60, ry: -18, rz: 0 },
          notepad: { x: 430, y: 330, z: -120, ry: 0, rz: 0 },
        },
      },
      narrow: {
        w: 420,
        h: 540,
        k: 1.12,
        front: { y: 158, z: 60 },
        // x is an offset from the centre on this layout.
        slots: {
          explorer: { x: -14, y: 150, z: -240, ry: 0, rz: -5 },
          ledger: { x: 14, y: 178, z: -180, ry: 0, rz: 4 },
          notepad: { x: -10, y: 262, z: -110, ry: 0, rz: -2 },
        },
      },
    };
    let layout = layouts.wide;
    let front = null;
    const u = (n) => n * layout.k;

    function place() {
      for (const [name, win] of Object.entries(wins)) {
        const ww = win.offsetWidth;
        let t;
        if (name === front) {
          const f = layout.front;
          t = `translate3d(${(layout.w - ww) / 2}px, ${f.y}px, ${f.z}px) scale(${f.s || 1})`;
        } else {
          const s = layout.slots[name];
          const x = layout === layouts.narrow ? s.x + (layout.w - ww) / 2 : s.x;
          t = `translate3d(${x}px, ${s.y}px, ${s.z}px) rotateY(${s.ry}deg) rotateZ(${s.rz}deg)`;
        }
        win.style.transform = t;
        win.classList.toggle("front", name === front);
      }
      scene.classList.toggle("focusing", !!front);
    }

    function fit() {
      const narrow = stage.clientWidth < 720;
      layout = narrow ? layouts.narrow : layouts.wide;
      scene.classList.toggle("m", narrow);
      stage.style.setProperty("--w", layout.w + "px");
      stage.style.setProperty("--h", layout.h + "px");
      scene.style.setProperty("--u", layout.k + "px");
      // Fit the width, and on wide screens most of the height too.
      let fitTo = Math.min(
        1,
        (stage.clientWidth - (narrow ? 24 : 0)) / layout.w,
      );
      if (!narrow) {
        const top = stage.getBoundingClientRect().top + scrollY;
        fitTo = Math.min(
          fitTo,
          Math.max(0.8, (innerHeight - top - 40) / layout.h),
        );
      }
      stage.style.setProperty("--fit", fitTo.toFixed(4));
      size = null;
      aim();
      place();
    }

    /* The bar's size follows its words like a weight on a spring. */
    let size = null,
      target = { width: 0, height: 0 },
      speed = { width: 0, height: 0 };
    let state = "input",
      changed = 0,
      loud = 0;
    function aim() {
      let width,
        height = u(34);
      if (state === "input")
        width = Math.max(u(190), Math.min(u(440), typed.offsetWidth + u(53)));
      else if (said.childElementCount) {
        width = said.offsetWidth + u(72);
        height = said.offsetHeight + u(34);
      } else {
        const row = state === "listening" ? linesBox : word;
        width = row.offsetWidth + u(state === "listening" ? 78 : 74);
      }
      target = { width: Math.ceil(width), height };
      if (!size || reduce) {
        size = { ...target };
        speed = { width: 0, height: 0 };
        show();
      }
    }
    function show() {
      bar.style.width = size.width + "px";
      bar.style.height = size.height + "px";
    }
    function grow(ms) {
      if (!size) return;
      if (
        ["width", "height"].every(
          (s) => size[s] === target[s] && Math.abs(speed[s]) < 0.01,
        )
      )
        return;
      let done = true;
      for (const side of ["width", "height"]) {
        for (let left = ms / 1000; left > 0; left -= 0.004) {
          const dt = Math.min(left, 0.004);
          const force = (target[side] - size[side]) * 340 - speed[side] * 31;
          speed[side] += force * dt;
          size[side] += speed[side] * dt;
        }
        if (
          Math.abs(target[side] - size[side]) > 0.1 ||
          Math.abs(speed[side]) > 4
        )
          done = false;
      }
      if (done) {
        size = { ...target };
        speed = { width: 0, height: 0 };
      }
      show();
    }

    // The old words leave upwards and the new ones come in from below.
    function label(text) {
      if (word.textContent === text) return;
      const old = word.textContent;
      const visible = !["input", "listening"].includes(state) && !reduce;
      $$(".previous", middle).forEach((el) => el.remove());
      if (visible && old) {
        const ghost = word.cloneNode(true);
        ghost.classList.add("previous");
        word.before(ghost);
        ghost.animate(
          [
            { opacity: 1 },
            {
              opacity: 0,
              filter: "blur(2px)",
              transform: `translateY(${u(-24)}px)`,
            },
          ],
          { duration: 260, easing: "ease-out", fill: "forwards" },
        ).onfinish = () => ghost.remove();
      }
      word.textContent = text;
      if (visible)
        word.animate(
          [
            { opacity: 0, filter: "blur(2px)", translate: `0 ${u(24)}px` },
            { opacity: 1, filter: "blur(0px)", translate: "0 0" },
          ],
          { duration: 420, delay: 40, fill: "backwards", easing: settle },
        );
    }
    // step: the sign beside the words (app, point or keys).
    function barState(next, text = "", step = "") {
      if (next !== state) changed = performance.now();
      state = next;
      bar.dataset.state = next;
      bar.dataset.step = step;
      if (text) label(text);
      aim();
      tide.set(next === "input" ? "thinking" : next);
    }
    function setTyped(text) {
      typed.textContent = text;
      bar.classList.toggle("has-text", text.length > 0);
      aim();
    }

    /* The pen writes, lifts and starts again (penAt in app/bar-motion.js). */
    const [ink, pen] = $(".pen", bar).children;
    const path = ink.getTotalLength();
    function write(ms) {
      const t = ms % 2100;
      const share = (from, long) => Math.min(1, Math.max(0, (t - from) / long));
      const smooth = (v) => v * v * (3 - 2 * v);
      const wrote = share(0, 1300);
      const drawn = (wrote + smooth(wrote)) / 2;
      const back = smooth(share(1560, 440));
      const at = ink.getPointAtLength(path * (back ? 1 - back : drawn));
      ink.style.strokeDasharray = `${path * drawn} ${path + 2}`;
      ink.style.opacity = drawn < 0.01 ? 0 : 1 - share(1500, 300);
      pen.setAttribute(
        "transform",
        `translate(${at.x} ${at.y - 2.5 * Math.sin(Math.PI * back)})`,
      );
    }
    write(1300);

    const tide = window.ScendTide.mountTide($(".tide", bar), 1);
    const speak = voice(linesBox);

    // Timers belong to one run; starting another run cancels the last. They
    // stand still while something else on the page has its turn.
    let run = 0,
      clock = 0;
    let waiting = [];
    const cancelled = {};
    const wait = (ms, my) =>
      new Promise((resolve, reject) => {
        if (my !== run) return reject(cancelled);
        if (reduce) return resolve();
        waiting.push({ at: clock + ms, my, resolve, reject });
      });
    function tick(ms, now) {
      clock += ms;
      const due = waiting.filter((w) => w.at <= clock || w.my !== run);
      if (due.length) {
        waiting = waiting.filter((w) => !due.includes(w));
        for (const w of due) w.my === run ? w.resolve() : w.reject(cancelled);
      }
      grow(ms);
      if (state === "listening") speak(now, loud);
      else if (state === "drawing") write(now - changed);
      else if (state !== "input") tide.step(ms, now);
    }

    /* The arrow: how long it travels depends on how far it goes. */
    let spot = { x: 0, y: 0 };
    function move(x, y) {
      const far = Math.hypot(x - spot.x, y - spot.y);
      const lands = Math.min(300, 60 + 0.18 * far * 3);
      agent.style.setProperty("--glide", Math.round(lands / 0.6) + "ms");
      agent.style.setProperty("--ax", x + "px");
      agent.style.setProperty("--ay", y + "px");
      if (!reduce && far > 20)
        arrow.animate(
          [{ rotate: "0deg" }, { rotate: x > spot.x ? "7deg" : "-7deg" }, {}],
          { duration: lands / 0.6, easing: "ease-out" },
        );
      spot = { x, y };
      return lands;
    }
    function middleOf(el, win) {
      let x = el.offsetWidth * 0.5,
        y = el.offsetHeight * 0.55;
      for (; el && el !== win; el = el.offsetParent) {
        x += el.offsetLeft;
        y += el.offsetTop;
      }
      return [x, y];
    }
    async function click(el, win, my) {
      await wait(move(...middleOf(el, win)), my);
      agent.classList.remove("press");
      void agent.offsetWidth;
      agent.classList.add("press");
      await wait(140, my);
    }
    function enterAgent(win, x, y) {
      win.append(agent);
      agent.style.setProperty("--glide", "0ms");
      agent.style.setProperty("--ax", x + "px");
      agent.style.setProperty("--ay", y + "px");
      spot = { x, y };
      void agent.offsetWidth;
      agent.classList.add("on");
    }

    /* The reply: a ball pops up under the bar, stretches into the box and the
       words rise out of it (app/drop.js). */
    async function say(text, my) {
      const back = document.createElement("i");
      const words = text.split(" ").map((w) => {
        const s = document.createElement("span");
        s.textContent = w + " ";
        return s;
      });
      reply.replaceChildren(back, ...words);
      reply.classList.add("on");
      if (reduce) return;
      const width = reply.offsetWidth,
        ball = reply.offsetHeight;
      const long = Math.max(300, width / (0.62 * layout.k));
      back.style.transformOrigin = ball / 2 + "px 50%";
      back.animate([{ transform: "scale(0)" }, { transform: "none" }], {
        duration: 300,
        easing: popUp,
      });
      back.animate(
        [
          { width: ball + "px", borderRadius: ball / 2 + "px" },
          {
            width: width + "px",
            borderRadius: getComputedStyle(reply).borderRadius,
          },
        ],
        {
          delay: 130,
          duration: long,
          easing: "cubic-bezier(0.42, 0, 0.58, 1)",
          fill: "backwards",
        },
      );
      for (const w of words) {
        const share = Math.min(
          1,
          Math.max(0, (w.offsetLeft + w.offsetWidth - ball) / (width - ball)),
        );
        // About when the box has stretched past the word.
        const at = Math.acos(1 - 2 * share) / Math.PI;
        w.animate(
          [
            { opacity: 0, transform: "translateY(0.3em)" },
            { opacity: 1, transform: "none" },
          ],
          {
            delay: 130 + long * at,
            duration: 150,
            easing: "ease-out",
            fill: "backwards",
          },
        );
      }
      await wait(130 + long, my);
    }

    function resetScene() {
      front = null;
      agent.classList.remove("on", "press");
      reply.classList.remove("on");
      review.className = "review";
      bar.classList.remove("handoff", "away");
      drawing.classList.remove("on");
      said.replaceChildren();
      loud = 0;
      scene.append(agent);
      const lg = $(".lg", wins.ledger);
      lg.classList.remove("overdue");
      $$(".lg-tabs span", lg).forEach((s, i) =>
        s.classList.toggle("on", i === 0),
      );
      $$("[data-line]", wins.notepad).forEach((p) => {
        p.textContent = "";
        p.classList.remove("typing");
      });
      setTyped("");
      barState("input");
      place();
    }

    async function type(text, my) {
      await wait(700, my);
      for (let n = 1; n <= text.length; n++) {
        setTyped(text.slice(0, n));
        await wait(48 + Math.random() * 40, my);
      }
      await wait(500, my);
      barState("thinking", "Thinking");
      setTyped("");
      aim();
      await wait(1500, my);
    }
    // Spoken: the words show as Scend hears them, over the voice's lines.
    async function hear(text, my) {
      await wait(500, my);
      barState("listening");
      await wait(900, my);
      loud = 1;
      for (const w of text.split(" ")) {
        said.lastElementChild?.classList.remove("guess");
        const el = document.createElement("i");
        el.className = "guess";
        el.textContent = w + " ";
        said.append(el);
        aim();
        await wait(150 + w.length * 34, my);
      }
      loud = 0;
      said.lastElementChild.classList.remove("guess");
      await wait(1100, my);
      if (!reduce) {
        const ghost = said.cloneNode(true);
        ghost.classList.add("gone");
        said.after(ghost);
        ghost.animate(
          [
            { opacity: 1 },
            { opacity: 0, transform: `translateY(${u(-24)}px)` },
          ],
          { duration: 170, easing: "ease-out", fill: "forwards" },
        ).onfinish = () => ghost.remove();
      }
      said.replaceChildren();
      barState("thinking", "Thinking");
      await wait(1500, my);
    }
    async function open(name, app, my) {
      barState("working", "Opening " + app, "app");
      await wait(350, my);
      front = name;
      place();
      await wait(1250, my);
    }
    async function finish(text, my) {
      if (text) await say(text, my);
      barState("done", "Done");
      await wait(4200, my);
    }
    /* The words go, then the bar widens into the card and unrolls. */
    async function ask(my) {
      bar.classList.add("handoff");
      review.style.setProperty("--from", size.width + "px");
      await wait(140, my);
      review.classList.add("on");
      bar.classList.add("away");
      void review.offsetWidth;
      review.classList.add("open", "words");
      await wait(2600, my);
      review.classList.add("allow");
      await wait(200, my);
      review.classList.remove("words", "open");
      await wait(560, my);
      review.classList.remove("on", "allow");
      bar.classList.remove("away", "handoff");
      await wait(350, my);
    }

    const scenarios = [
      async (my) => {
        await type("open downloads", my);
        await open("explorer", "File Explorer", my);
        await finish("Downloads is open.", my);
      },
      async (my) => {
        await hear("add milk, eggs and basil to my shopping list", my);
        await open("notepad", "Notepad", my);
        barState("working", "Typing in Notepad", "keys");
        await wait(500, my);
        const lines = $$("[data-line]", wins.notepad);
        const words = ["Milk", "Eggs", "Basil"];
        for (let i = 0; i < lines.length; i++) {
          lines[i].classList.add("typing");
          for (let n = 1; n <= words[i].length; n++) {
            lines[i].textContent = words[i].slice(0, n);
            await wait(70, my);
          }
          if (i < lines.length - 1) lines[i].classList.remove("typing");
          await wait(220, my);
        }
        await wait(400, my);
        await finish("Added three items.", my);
      },
      async (my) => {
        await type("export overdue invoices as CSV", my);
        await open("ledger", "Ledger", my);
        const win = wins.ledger;
        const overdue = $('[data-hit="overdue"]', win);
        barState("working", "Clicking in Ledger", "point");
        enterAgent(win, 250, 260);
        await wait(700, my);
        await click(overdue, win, my);
        $$(".lg-tabs span", win).forEach((s) =>
          s.classList.toggle("on", s === overdue),
        );
        $(".lg", win).classList.add("overdue");
        await wait(1300, my);
        await ask(my);
        await click($('[data-hit="export"]', win), win, my);
        await wait(900, my);
        await finish("3 overdue invoices total $2,450.", my);
      },
      async (my) => {
        await type("draw a rocket", my);
        scene.classList.add("focusing");
        barState("drawing", "Drawing");
        drawing.classList.add("on");
        await wait(4600, my);
        await finish("", my);
      },
    ];

    const tries = $$("[data-play]");
    async function play(i) {
      const my = ++run;
      tries.forEach((b, j) => b.setAttribute("aria-pressed", String(j === i)));
      resetScene();
      try {
        await scenarios[i](my);
        if (reduce) return;
        resetScene();
        await wait(1400, my);
        play((i + 1) % scenarios.length);
      } catch (e) {
        if (e !== cancelled) throw e;
      }
    }

    fit();
    addEventListener("resize", fit);
    document.fonts?.ready.then(aim);
    tries.forEach((b) =>
      b.addEventListener("click", () => play(Number(b.dataset.play))),
    );
    movers.push({ el: stage, tick });
    play(reduce ? 2 : 0);
    if (reduce) tide.settle();
  }

  /* ── The other moving parts ── */
  const talk = $(".t-voice .lines");
  if (talk) {
    const speak = voice(talk);
    for (let i = 0; i < 20; i++) speak(900 + i * 16, 1);
    movers.push({ el: $(".t-voice"), tick: (ms, now) => speak(now, 0.9) });
  }
  const mark = $(".tide-pill");
  if (mark) movers.push({ el: mark });
  if (!reduce) {
    choose();
    requestAnimationFrame(frame);
  }

  /* ── The voices ── */
  const voices = $$("[data-audio]");
  let playing = null;
  const quiet = () => {
    playing?.pause();
    playing = null;
    voices.forEach((b) => b.setAttribute("aria-pressed", "false"));
  };
  for (const b of voices) {
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") === "true";
      quiet();
      if (on) return;
      playing = new Audio(`audio/${b.dataset.audio}.mp3`);
      playing.addEventListener("ended", quiet);
      b.setAttribute("aria-pressed", "true");
      playing.play().catch(quiet);
    });
  }
})();
