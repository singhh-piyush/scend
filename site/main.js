// The Scend website: the hero scene, Tide, scroll and pointer depth.
// Everything here is decoration; the page reads the same without JS.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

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

  /* ── Video ── */
  const video = $(".demo video");
  if (reduce && video) {
    video.removeAttribute("autoplay");
    video.pause();
    video.controls = true;
  }

  // Keep a set of things that are on screen, so loops only run when seen.
  const seen = new Set();
  const watch = (el, onChange) => {
    if (!el) return;
    if (!("IntersectionObserver" in window)) {
      seen.add(el);
      return;
    }
    new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) seen.add(el);
        else seen.delete(el);
        onChange?.(e.isIntersecting);
      }
    }).observe(el);
  };

  /* ── Tide loops (bar mark and the big orb) ── */
  const tides = [];
  let lastFrame = 0;
  function frame(now) {
    const ms = lastFrame ? Math.min(64, now - lastFrame) : 16;
    lastFrame = now;
    for (const t of tides) if (seen.has(t.host)) t.tick(ms, now);
    requestAnimationFrame(frame);
  }

  /* ── Hero stage ── */
  const stage = $("[data-stage]");
  const scene = stage && $(".scene", stage);
  const wins = scene
    ? Object.fromEntries($$(".win", scene).map((w) => [w.dataset.win, w]))
    : {};
  const bar = scene && $(".sbar", scene);
  const typed = bar && $(".sbar-typed", bar);
  const word = bar && $("[data-state-word]", bar);
  const agent = scene && $(".agent", scene);
  const agentText = agent && $("[data-agent-text]", agent);
  const narr = scene && $(".narr", scene);
  const narrText = narr && $("[data-narr]", narr);
  const review = scene && $(".review", scene);

  // Window places. x, y: top left; z: depth; ry, rz: turn in degrees.
  const layouts = {
    wide: {
      w: 1160,
      h: 640,
      k: 1.5,
      front: { y: 124, z: 150, s: 1.12 },
      slots: {
        web: { x: 410, y: 76, z: -340, ry: 0, rz: 0 },
        explorer: { x: 20, y: 112, z: -60, ry: 18, rz: 0 },
        ledger: { x: 740, y: 92, z: -60, ry: -18, rz: 0 },
        notepad: { x: 120, y: 384, z: 10, ry: 12, rz: 0 },
        calc: { x: 850, y: 398, z: 10, ry: -14, rz: 0 },
      },
    },
    narrow: {
      w: 420,
      h: 540,
      k: 1.12,
      front: { y: 92, z: 90 },
      // x is an offset from the centre on this layout.
      slots: {
        web: { x: 0, y: 96, z: -320, ry: 0, rz: -3 },
        explorer: { x: -18, y: 132, z: -240, ry: 0, rz: -6 },
        ledger: { x: 12, y: 172, z: -180, ry: 0, rz: 4 },
        notepad: { x: -36, y: 236, z: -110, ry: 0, rz: 3 },
        calc: { x: 72, y: 232, z: -60, ry: 0, rz: -5 },
      },
    },
  };
  let layout = layouts.wide;
  let front = null;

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
    bar.style.setProperty("--k", layout.k);
    // Fit the width, and on wide screens most of the height too.
    let fitTo = Math.min(1, (stage.clientWidth - (narrow ? 24 : 0)) / layout.w);
    if (!narrow) {
      const top = stage.getBoundingClientRect().top + scrollY;
      fitTo = Math.min(
        fitTo,
        Math.max(0.8, (innerHeight - top - 40) / layout.h),
      );
    }
    stage.style.setProperty("--fit", fitTo.toFixed(4));
    setBarWidth();
    place();
  }

  // The bar's width follows its content, as in app/bar-motion.js.
  function setBarWidth() {
    if (!bar) return;
    if (bar.dataset.state === "input") bar.style.width = "";
    else bar.style.width = Math.ceil(word.offsetWidth) + "px";
  }
  function barState(state, text) {
    bar.dataset.state = state;
    if (text !== undefined && word.textContent !== text) {
      word.textContent = text;
      word.classList.remove("swap");
      void word.offsetWidth;
      word.classList.add("swap");
    }
    setBarWidth();
    barTide?.set(state === "input" ? "thinking" : state);
  }
  function setTyped(text) {
    typed.textContent = text;
    bar.classList.toggle("has-text", text.length > 0);
  }

  // Timers belong to one run; starting another run cancels the last.
  let run = 0;
  const cancelled = {};
  const wait = (ms, my) =>
    new Promise((resolve, reject) => {
      if (my !== run) return reject(cancelled);
      if (reduce) return resolve();
      setTimeout(() => (my === run ? resolve() : reject(cancelled)), ms);
    });

  function offsetIn(el, root) {
    let x = 0,
      y = 0;
    while (el && el !== root) {
      x += el.offsetLeft;
      y += el.offsetTop;
      el = el.offsetParent;
    }
    return { x, y };
  }
  function pointTo(el, win, dx = 0.5, dy = 0.55) {
    const { x, y } = offsetIn(el, win);
    agent.style.setProperty("--ax", x + el.offsetWidth * dx + "px");
    agent.style.setProperty("--ay", y + el.offsetHeight * dy + "px");
  }
  async function click(my) {
    agent.classList.remove("press");
    void agent.offsetWidth;
    agent.classList.add("press");
    await wait(260, my);
  }
  function enterAgent(win, x, y) {
    win.append(agent);
    agent.style.transition = "none";
    agent.style.setProperty("--ax", x + "px");
    agent.style.setProperty("--ay", y + "px");
    void agent.offsetWidth;
    agent.style.transition = "";
    agent.classList.add("on");
  }
  function tag(text) {
    if (text) agentText.textContent = text;
    agent.classList.toggle("tagged", !!text);
  }
  async function say(win, text, my) {
    win.append(narr);
    narrText.textContent = "";
    const dot = document.createElement("span");
    dot.className = "narr-dot";
    const words = text.split(" ").map((w) => {
      const s = document.createElement("span");
      s.className = "w";
      s.textContent = w;
      return s;
    });
    narrText.append(dot);
    narr.classList.add("on");
    // The dot leads the words, then leaves (app/narrate-view.js).
    for (const s of words) {
      await wait(80, my);
      dot.before(s, " ");
      void s.offsetWidth;
      s.classList.add("in");
    }
    await wait(250, my);
    dot.classList.add("gone");
  }

  function resetScene() {
    front = null;
    agent.classList.remove("on", "tagged", "press");
    narr.classList.remove("on");
    review.classList.remove("on", "allow");
    bar.classList.remove("away");
    scene.append(agent, narr);
    const lg = $(".lg", wins.ledger);
    lg.classList.remove("overdue");
    $$(".lg-tabs span", lg).forEach((s, i) =>
      s.classList.toggle("on", i === 0),
    );
    $$("[data-line]", wins.notepad).forEach((p) => {
      p.textContent = "";
      p.classList.remove("typing");
    });
    $("[data-calc-out]", wins.calc).textContent = "0";
    $("[data-calc-expr]", wins.calc).innerHTML = "&nbsp;";
    setTyped("");
    barState("input");
    place();
  }

  async function command(text, my) {
    await wait(500, my);
    for (let n = 1; n <= text.length; n++) {
      setTyped(text.slice(0, n));
      await wait(38 + Math.random() * 40, my);
    }
    if (reduce) setTyped(text);
    await wait(420, my);
    setTyped("");
    barState("thinking", "Thinking");
    await wait(1000, my);
  }
  async function focus(name, my) {
    front = name;
    place();
    barState("working", "Working");
    await wait(900, my);
  }
  async function finish(my) {
    barState("done", "Done");
    await wait(2600, my);
  }

  const scenarios = [
    async (my) => {
      await command("open downloads", my);
      await focus("explorer", my);
      await say(wins.explorer, "Downloads is open.", my);
      await finish(my);
    },
    async (my) => {
      await command("add milk, eggs and basil to my list", my);
      await focus("notepad", my);
      const lines = $$("[data-line]", wins.notepad);
      const items = ["Milk", "Eggs", "Basil"];
      for (let i = 0; i < lines.length; i++) {
        lines[i].classList.add("typing");
        for (let n = 1; n <= items[i].length; n++) {
          lines[i].textContent = items[i].slice(0, n);
          await wait(70, my);
        }
        lines[i].textContent = items[i];
        if (i < lines.length - 1 && !reduce)
          lines[i].classList.remove("typing");
        await wait(220, my);
      }
      await say(wins.notepad, "Added three items.", my);
      await finish(my);
    },
    async (my) => {
      await command("export overdue invoices as CSV", my);
      await focus("ledger", my);
      const win = wins.ledger;
      const lg = $(".lg", win);
      const overdue = $('[data-hit="overdue"]', win);
      const exp = $('[data-hit="export"]', win);
      enterAgent(win, 250, 260);
      await wait(120, my);
      pointTo(overdue, win);
      tag("Click Overdue");
      await wait(900, my);
      await click(my);
      $$(".lg-tabs span", lg).forEach((s) =>
        s.classList.toggle("on", s === overdue),
      );
      lg.classList.add("overdue");
      tag("");
      await wait(700, my);
      pointTo(exp, win);
      await wait(900, my);
      bar.classList.add("away");
      review.classList.add("on");
      await wait(1700, my);
      review.classList.add("allow");
      await wait(260, my);
      review.classList.remove("on", "allow");
      bar.classList.remove("away");
      await wait(300, my);
      await click(my);
      await wait(300, my);
      await say(win, "3 overdue invoices total $2,450.", my);
      await finish(my);
    },
    async (my) => {
      await command("what’s 18% of 2,450?", my);
      await focus("calc", my);
      const win = wins.calc;
      const expr = $("[data-calc-expr]", win);
      const out = $("[data-calc-out]", win);
      enterAgent(win, 60, 200);
      const keys = "2450×18%";
      for (let n = 1; n <= keys.length; n++) {
        out.textContent = keys.slice(0, n);
        await wait(110, my);
      }
      pointTo($('[data-hit="equals"]', win), win);
      await wait(800, my);
      await click(my);
      expr.textContent = "2450 × 18% =";
      const start = performance.now();
      if (!reduce) {
        await new Promise((resolve) => {
          const count = (now) => {
            const t = Math.min(1, (now - start) / 600);
            out.textContent = Math.round(441 * (1 - (1 - t) ** 3));
            if (t < 1 && my === run) requestAnimationFrame(count);
            else resolve();
          };
          requestAnimationFrame(count);
        });
      }
      out.textContent = "441";
      await wait(200, my);
      await say(win, "18% of 2,450 is 441.", my);
      await finish(my);
    },
  ];

  const tries = $$("[data-play]");
  let next = 0;
  let stageSeen = false;
  async function play(i) {
    const my = ++run;
    tries.forEach((b, j) => b.setAttribute("aria-pressed", String(j === i)));
    resetScene();
    try {
      await scenarios[i](my);
      if (reduce) return;
      front = null;
      place();
      narr.classList.remove("on");
      agent.classList.remove("on", "tagged");
      barState("input");
      await wait(900, my);
      // Wait for the stage to be on screen before the next one.
      while (!stageSeen) await wait(400, my);
      next = (i + 1) % scenarios.length;
      play(next);
    } catch (e) {
      if (e !== cancelled) throw e;
    }
  }

  let barTide = null;
  if (stage) {
    barTide = window.ScendTide.mountTide($(".tide", bar), 1);
    tides.push({ host: stage, tick: (ms, now) => barTide.step(ms, now) });
    fit();
    addEventListener("resize", fit);
    document.fonts?.ready.then(setBarWidth);
    tries.forEach((b) =>
      b.addEventListener("click", () => play(Number(b.dataset.play))),
    );
    watch(stage, (on) => (stageSeen = on));
    if (reduce) {
      play(2);
      barTide.settle();
    } else {
      setTimeout(() => play(0), 900);
    }

    // Pointer depth: the scene turns a little toward the pointer.
    const hero = stage.closest(".hero");
    if (finePointer && !reduce) {
      hero.addEventListener("pointermove", (e) => {
        const r = hero.getBoundingClientRect();
        const dx = (e.clientX - r.left) / r.width - 0.5;
        const dy = (e.clientY - r.top) / r.height - 0.5;
        scene.style.setProperty("--ty", (dx * 7).toFixed(2) + "deg");
        scene.style.setProperty("--tx", (6 - dy * 5).toFixed(2) + "deg");
      });
      hero.addEventListener("pointerleave", () => {
        scene.style.setProperty("--ty", "0deg");
        scene.style.setProperty("--tx", "6deg");
      });
    }
  }

  /* ── Moods: the big Tide ── */
  const orb = $("[data-orb]");
  const moodButtons = $$("[data-mood]");
  if (orb) {
    const big = window.ScendTide.mountTide($("svg", orb), 0.6);
    const moods = moodButtons.map((b) => b.dataset.mood);
    let mood = 0,
      held = 0,
      since = performance.now();
    const show = (i) => {
      mood = i;
      since = performance.now();
      big.set(moods[i]);
      moodButtons.forEach((b, j) =>
        b.setAttribute("aria-pressed", String(j === i)),
      );
    };
    show(1);
    tides.push({
      host: orb,
      tick(ms, now) {
        if (moods[mood] === "listening")
          big.volume(0.35 + 0.35 * Math.sin(now / 260) * Math.sin(now / 710));
        if (now > held && now - since > 3400) show((mood + 1) % moods.length);
        big.step(ms, now);
      },
    });
    watch(orb);
    moodButtons.forEach((b, i) =>
      b.addEventListener("click", () => {
        held = performance.now() + 9000;
        show(i);
        if (reduce) big.settle();
      }),
    );
    if (reduce) big.settle();

    if (finePointer && !reduce) {
      const sec = orb.closest("section");
      sec.addEventListener("pointermove", (e) => {
        const r = orb.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / innerWidth;
        const dy = (e.clientY - (r.top + r.height / 2)) / innerHeight;
        orb.style.setProperty("--ry", (dx * 24).toFixed(2) + "deg");
        orb.style.setProperty("--rx", (-dy * 24).toFixed(2) + "deg");
      });
    }
  }

  if (!reduce) requestAnimationFrame(frame);

  /* ── Video: tips back flat as it scrolls in ── */
  const tilt = $(".tilt-in");
  if (tilt && !reduce) {
    let queued = false;
    const update = () => {
      queued = false;
      const r = tilt.getBoundingClientRect();
      const p = Math.min(
        1,
        Math.max(0, (innerHeight - r.top) / (innerHeight * 0.75)),
      );
      tilt.style.setProperty("--tilt", (26 * (1 - p)).toFixed(2) + "deg");
      tilt.style.setProperty("--shrink", (0.9 + 0.1 * p).toFixed(3));
    };
    addEventListener(
      "scroll",
      () => {
        if (!queued) {
          queued = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true },
    );
    update();
  }

  /* ── Tiles lean toward the pointer ── */
  if (finePointer && !reduce) {
    for (const tile of $$(".tile")) {
      tile.addEventListener("pointermove", (e) => {
        const r = tile.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        tile.style.setProperty("--rx", ((0.5 - y) * 6).toFixed(2) + "deg");
        tile.style.setProperty("--ry", ((x - 0.5) * 8).toFixed(2) + "deg");
        tile.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
        tile.style.setProperty("--my", (y * 100).toFixed(1) + "%");
      });
      tile.addEventListener("pointerleave", () => {
        tile.style.setProperty("--rx", "0deg");
        tile.style.setProperty("--ry", "0deg");
      });
    }
  }
})();
