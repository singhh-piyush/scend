// The Scend home page: the tasks on the stage, the drawings, and the feature
// panels. Everything here shows what the app does; the page reads the same
// without it.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const { Pill, cursor } = window.ScendPill;

  // Loops only run while their part of the page is on screen.
  const seen = new Set();
  const onScreen = new IntersectionObserver((entries) => {
    for (const e of entries)
      seen[e.isIntersecting ? "add" : "delete"](e.target);
  });
  let paused = false;
  const live = (host) => seen.has(host) && !paused && !document.hidden;

  // A script on the page: play() starts it, and starting again cancels it.
  const cancelled = Symbol("cancelled");
  class Script {
    run = 0;
    constructor(host) {
      this.host = host;
      onScreen.observe(host);
    }
    async wait(ms, my) {
      if (reduce) return;
      let left = ms;
      while (left > 0) {
        const step = Math.min(left, 100);
        await new Promise((r) => setTimeout(r, step));
        if (my !== this.run) throw cancelled;
        if (live(this.host)) left -= step;
      }
    }
    async play(what) {
      const my = ++this.run;
      try {
        await what(my);
      } catch (e) {
        if (e !== cancelled) throw e;
      }
    }
  }

  const pills = [];
  const makePill = (host, el) => {
    const pill = new Pill(el);
    pills.push([host, pill]);
    return pill;
  };
  let last = 0;
  const frame = (now) => {
    const ms = Math.min(64, now - last);
    last = now;
    for (const [host, pill] of pills) if (live(host)) pill.tick(ms, now);
    requestAnimationFrame(frame);
  };
  if (!reduce) requestAnimationFrame(frame);

  /* ── Drawings ── */
  const files = {};
  const drawing = (name) =>
    (files[name] ??= fetch("drawings/" + name + ".svg").then((r) => {
      if (!r.ok) throw Error(name + ": " + r.status);
      return r.text();
    }));
  // Puts a drawing in `host`, drawn from its first line. Labels follow the
  // picture one by one.
  async function draw(host, name) {
    const text = await drawing(name);
    const svg = new DOMParser().parseFromString(
      text,
      "image/svg+xml",
    ).documentElement;
    svg.classList.add("drawing");
    svg.setAttribute("aria-hidden", "true");
    host.replaceChildren(document.adoptNode(svg));
    return svg;
  }

  /* ── The stage ── */
  const stage = $("[data-stage]");
  const scene = $(".scene", stage);
  const wins = Object.fromEntries(
    $$(".win", scene).map((w) => [w.dataset.win, w]),
  );
  const agent = $("[data-agent]", scene);
  const pill = makePill(stage, $("[data-pill]", scene));
  const picture = $("[data-picture]", scene);
  const marks = $("[data-marks]", scene);
  const markLabel = $("[data-mark-label]", scene);
  const answer = scene.appendChild(document.createElement("div"));
  answer.className = "answer";
  $$("[data-agent]").forEach(cursor);

  const show = new Script(stage);
  const wait = (ms, my) => show.wait(ms, my);
  const field = (name) => $(`[data-type="${name}"]`, scene);
  const start = Object.fromEntries(
    ["to", "subject", "text"].map((k) => [k, field(k)]),
  );
  const at = (el) => {
    const a = el.getBoundingClientRect(),
      b = scene.getBoundingClientRect();
    return {
      x: a.left - b.left,
      y: a.top - b.top,
      w: a.width,
      h: a.height,
    };
  };
  const em = () => parseFloat(getComputedStyle(scene).fontSize);
  const put = (x, y) => {
    agent.style.setProperty("--x", (x / em()).toFixed(2) + "em");
    agent.style.setProperty("--y", (y / em()).toFixed(2) + "em");
  };
  async function moveTo(el, my, dx = 0.5, dy = 0.55) {
    const b = at(el);
    if (!agent.classList.contains("on")) {
      agent.style.transition = "none";
      put(scene.clientWidth * 0.62, scene.clientHeight * 0.86);
      void agent.offsetWidth;
      agent.style.transition = "";
      agent.classList.add("on");
    }
    put(b.x + b.w * dx, b.y + b.h * dy);
    await wait(800, my);
  }
  async function click(el, my) {
    agent.classList.remove("press");
    void agent.offsetWidth;
    agent.classList.add("press");
    el?.classList.add("hit");
    await wait(220, my);
    el?.classList.remove("hit");
  }
  async function write(el, text, my, pace = 42) {
    for (let n = 1; !reduce && n <= text.length; n++) {
      el.textContent = text.slice(0, n);
      await wait(pace, my);
    }
    el.textContent = text;
  }
  function open(name) {
    for (const [k, w] of Object.entries(wins))
      w.classList.toggle("on", k === name);
  }
  async function ask(text, my) {
    await wait(500, my);
    for (let n = 1; !reduce && n <= text.length; n++) {
      pill.type(text.slice(0, n));
      await wait(34, my);
    }
    await wait(450, my);
    pill.type("");
    pill.step("thinking", "Thinking");
    await wait(900, my);
  }
  async function done(text, my, low = false) {
    pill.step("tick", "Done");
    answer.textContent = text;
    answer.classList.toggle("low", low);
    answer.classList.add("on");
    await wait(3400, my);
  }
  function reset() {
    agent.classList.remove("on", "press");
    answer.classList.remove("on");
    picture.classList.remove("on");
    marks.replaceChildren();
    markLabel.classList.remove("on");
    $$(".picked, .gone", scene).forEach((el) => {
      el.classList.remove("picked", "gone");
      el.style.transform = "";
    });
    const folder = $("[data-folder]", scene);
    folder.classList.remove("on", "naming");
    $("[data-folder-name]", scene).textContent = "New folder";
    for (const el of Object.values(start)) el.textContent = "";
    $(".ledger", scene).classList.remove("filtered");
    $$(".tabs span", scene).forEach((s, i) => s.classList.toggle("on", !i));
    pill.type("");
  }

  const tasks = [
    // Photos into a folder
    async (my) => {
      open("photos");
      await ask("put my trip photos in a folder", my);
      const photos = $$("[data-photo]", scene);
      const folder = $("[data-folder]", scene);
      pill.step("point", "Clicking in File Explorer");
      for (const p of photos) {
        await moveTo(p.firstElementChild, my);
        await click(null, my);
        p.classList.add("picked");
      }
      folder.classList.add("on", "naming");
      await wait(500, my);
      pill.step("keys", "Typing in File Explorer");
      await write($("[data-folder-name]", folder), "Trip photos", my, 60);
      folder.classList.remove("naming");
      await wait(300, my);
      pill.step("point", "Dragging in File Explorer");
      const to = at(folder.firstElementChild);
      for (const p of photos) {
        const from = at(p.firstElementChild);
        p.style.transform = `translate(${to.x + to.w / 2 - from.x - from.w / 2}px, ${to.y - from.y}px) scale(0.35)`;
        p.classList.add("gone");
      }
      await moveTo(folder.firstElementChild, my);
      await done("Moved 4 photos to Trip photos.", my);
    },
    // A drawing on a blank page. The picture is one Scend made, so it is
    // uncovered from the top rather than drawn line by line
    async (my) => {
      open("page");
      await ask("draw a rocket flying past planets", my);
      pill.step("pen", "Drawing");
      picture.classList.add("on");
      await wait(3600, my);
      pill.step("tick", "Done");
      await wait(4200, my);
    },
    // By voice, on Autopilot
    async (my) => {
      open("");
      await wait(500, my);
      const words = "Tell Maya that Friday works for me".split(" ");
      for (let n = 1; n <= words.length; n++) {
        pill.say(words.slice(0, n));
        await wait(230, my);
      }
      pill.heard();
      await wait(900, my);
      pill.step("app", "Opening Outlook");
      await wait(500, my);
      open("mail");
      await wait(900, my);
      pill.step("keys", "Typing in Outlook");
      await write(field("to"), "Maya", my, 60);
      await write(field("subject"), "Friday", my, 50);
      await write(
        field("text"),
        "Hi Maya,\n\nFriday works for me. See you then.",
        my,
        30,
      );
      const send = $('[data-hit="send"]', scene);
      await moveTo(send, my);
      for (let s = 4; s; s--) {
        pill.step("wait", `Sending in ${s} · Esc pauses`);
        await wait(1000, my);
      }
      pill.step("point", "Clicking in Outlook");
      await click(send, my);
      await wait(250, my);
      open("");
      agent.classList.remove("on");
      await done("Sent to Maya.", my);
    },
    // Pointing at a setting
    async (my) => {
      open("settings");
      await ask("where do I turn on dark mode?", my);
      const mode = at($('[data-hit="mode"]', scene));
      const k = em();
      markLabel.textContent = "Choose Dark here";
      const label = at(markLabel);
      const tip = { x: mode.x + mode.w / 2, y: mode.y + mode.h + 0.4 * k };
      const x = Math.min(
        tip.x - label.w * 0.9,
        scene.clientWidth - label.w - k,
      );
      const y = tip.y + 5.5 * k;
      markLabel.style.left = x / (1.15 * k) + "em";
      markLabel.style.top = y / (1.15 * k) + "em";
      // The curve of app/annotate-shapes.js, tip on the edge of the control.
      const tail = { x: x + label.w / 2, y: y - 0.3 * k };
      const mid = {
        x: (tail.x + tip.x) / 2 - (tip.y - tail.y) * 0.09,
        y: (tail.y + tip.y) / 2 + (tip.x - tail.x) * 0.09,
      };
      const angle = Math.atan2(tip.y - mid.y, tip.x - mid.x);
      const wing = (t) =>
        `${tip.x - 1.5 * k * Math.cos(angle + t)} ${tip.y - 1.5 * k * Math.sin(angle + t)}`;
      const line = `M${tail.x} ${tail.y}Q${mid.x} ${mid.y} ${tip.x} ${tip.y}`;
      const head = `M${wing(0.5)}L${tip.x} ${tip.y}L${wing(-0.5)}`;
      marks.setAttribute("class", "marks drawing");
      marks.innerHTML = [
        [line, "#fff", 0.55, 0, 380],
        [head, "#fff", 0.55, 340, 160],
        [line, "#2f7ff0", 0.32, 0, 380],
        [head, "#2f7ff0", 0.32, 340, 160],
      ]
        .map(
          ([d, c, w, delay, ms]) =>
            `<path class="line" pathLength="1" d="${d}" fill="none" stroke="${c}" stroke-width="${w * k}" stroke-linecap="round" stroke-linejoin="round" style="--at:${delay}ms;--ms:${ms}ms"/>`,
        )
        .join("");
      markLabel.classList.add("on");
      await done("Under Personalization, Colors.", my);
      await wait(800, my);
    },
    // With an approval on the way
    async (my) => {
      open("ledger");
      await ask("export the overdue invoices", my);
      const tab = $('[data-hit="overdue"]', scene),
        button = $('[data-hit="export"]', scene);
      pill.step("point", "Clicking in Ledger");
      await moveTo(tab, my);
      await click(tab, my);
      $$(".tabs span", scene).forEach((s) =>
        s.classList.toggle("on", s === tab),
      );
      $(".ledger", scene).classList.add("filtered");
      await wait(700, my);
      await moveTo(button, my);
      pill.ask("Click “Export CSV”");
      await wait(2300, my);
      pill.el.classList.add("allowed");
      await wait(260, my);
      pill.step("point", "Clicking in Ledger");
      await wait(450, my);
      await click(button, my);
      await wait(600, my);
      await done("Saved 3 invoices, $2,450 in total.", my);
    },
  ];

  const buttons = $$("[data-play]");
  function play(i) {
    buttons.forEach((b, n) => b.setAttribute("aria-pressed", String(n === i)));
    const list = buttons[i].parentElement;
    if (list.scrollWidth > list.clientWidth)
      list.scrollTo({
        left: buttons[i].offsetLeft - list.offsetLeft,
        behavior: reduce ? "auto" : "smooth",
      });
    show.play(async (my) => {
      reset();
      await tasks[i](my);
      if (!reduce) setTimeout(() => my === show.run && play((i + 1) % 5));
    });
  }
  const pause = $("[data-pause]");
  const setPaused = (on) => {
    paused = on;
    pause.textContent = on ? "Play" : "Pause";
  };
  pause.hidden = reduce;
  pause.addEventListener("click", () => setPaused(!paused));
  buttons.forEach((b, i) =>
    b.addEventListener("click", () => {
      setPaused(false);
      play(i);
    }),
  );
  play(reduce ? 1 : 0);

  /* ── The gallery: each drawing starts when it comes into view ── */
  const begin = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          begin.unobserve(e.target);
          redraw(e.target);
        }
    },
    { threshold: 0.35 },
  );
  async function redraw(figure) {
    try {
      const holder = document.createElement("div");
      const svg = await draw(holder, figure.dataset.drawing);
      if (figure.classList.contains("wide"))
        svg.setAttribute("preserveAspectRatio", "xMaxYMid slice");
      const old = $("img, svg", figure);
      svg.setAttribute("role", "img");
      svg.removeAttribute("aria-hidden");
      svg.setAttribute("aria-label", old.alt ?? old.getAttribute("aria-label"));
      old.replaceWith(svg);
    } catch {
      // The finished picture is already there.
    }
  }
  for (const figure of $$("[data-drawing]")) {
    if (!reduce) begin.observe(figure);
    figure.addEventListener("click", () => redraw(figure));
  }

  /* ── Voice ── */
  const voice = $("[data-voice]");
  const talk = makePill(voice, $("[data-pill]", voice));
  const voiceShow = new Script(voice);
  voiceShow.play(async (my) => {
    const lines = [
      "Find the photo of the lighthouse and send it to Dad",
      "What does this error mean",
      "Turn the volume down and open my playlist",
    ].map((l) => l.split(" "));
    if (reduce) return talk.say(lines[0]);
    for (let i = 0; ; i = (i + 1) % lines.length) {
      talk.say([]);
      await voiceShow.wait(500, my);
      for (let n = 1; n <= lines[i].length; n++) {
        talk.say(lines[i].slice(0, n));
        await voiceShow.wait(210 + (n % 3) * 70, my);
      }
      talk.heard();
      await voiceShow.wait(1600, my);
    }
  });
  let sound = null;
  for (const b of $$("[data-audio]"))
    b.addEventListener("click", () => {
      const again = sound?.button === b;
      if (sound) {
        sound.audio.pause();
        sound.button.setAttribute("aria-pressed", "false");
        sound = null;
      }
      if (again) return;
      const audio = new Audio("audio/" + b.dataset.audio + ".mp3");
      const mine = (sound = { audio, button: b });
      const end = () => {
        b.setAttribute("aria-pressed", "false");
        if (sound === mine) sound = null;
      };
      b.setAttribute("aria-pressed", "true");
      audio.addEventListener("ended", end);
      audio.play().catch(end);
    });

  /* ── Approval levels ── */
  const control = $("[data-control]");
  const level = makePill(control, $("[data-pill]", control));
  const levelShow = new Script(control);
  const levelText = $("[data-level-text]");
  const levels = {
    all: "Scend asks before every step that changes something.",
    risky:
      "Scend asks before steps that could matter, such as sending a message. This is the default.",
    autopilot:
      "Scend does the whole task. It counts down before it pays, sends or deletes, and only asks before terminal commands.",
  };
  const asks = {
    all: ["Click “New folder”", "Type “Trip photos”"],
    risky: ["Click “Send”"],
  };
  function setLevel(name) {
    levelText.textContent = levels[name];
    for (const b of $$("[data-level]"))
      b.setAttribute("aria-pressed", String(b.dataset.level === name));
    levelShow.play(async (my) => {
      const pauseFor = (ms) => levelShow.wait(ms, my);
      if (reduce)
        return asks[name]
          ? level.ask(asks[name][0])
          : level.step("wait", "Sending in 4 · Esc pauses");
      for (;;) {
        for (const text of asks[name] || []) {
          level.ask(text);
          await pauseFor(2600);
          level.el.classList.add("allowed");
          await pauseFor(260);
          level.step("thinking", "Working");
          await pauseFor(1300);
        }
        if (!asks[name]) {
          level.step("keys", "Typing in Outlook");
          await pauseFor(1500);
          for (let s = 4; s; s--) {
            level.step("wait", `Sending in ${s} · Esc pauses`);
            await pauseFor(1000);
          }
        }
        level.step("tick", "Done");
        await pauseFor(1700);
      }
    });
  }
  for (const b of $$("[data-level]"))
    b.addEventListener("click", () => setLevel(b.dataset.level));
  setLevel("risky");

  /* ── Two screens ── */
  const screens = $("[data-screens]");
  const across = $("[data-agent]", screens);
  const screenShow = new Script(screens);
  const spot = (x, y) => {
    across.style.setProperty("--x", (screens.clientWidth * x) / 100 + "px");
    across.style.setProperty("--y", (screens.clientHeight * y) / 100 + "px");
  };
  spot(24, 52);
  screenShow.play(async (my) => {
    while (!reduce)
      for (const [x, y] of [
        [24, 52],
        [72, 46],
        [80, 58],
        [18, 44],
      ]) {
        spot(x, y);
        await screenShow.wait(1500, my);
        across.classList.remove("press");
        void across.offsetWidth;
        across.classList.add("press");
        await screenShow.wait(900, my);
      }
  });

  /* ── The cursor's colour ── */
  const colours = {
    Black: "#0a0a0a",
    Pink: "#ec4899",
    Red: "#ef4444",
    Orange: "#f97316",
    Yellow: "#eab308",
    Green: "#22c55e",
    Cyan: "#06b6d4",
    Blue: "#3b82f6",
    Violet: "#8b5cf6",
  };
  const row = $(".colours");
  const own = $("[data-cursor]");
  const big = $("[data-agent]", own);
  const centre = () => {
    big.style.setProperty("--x", own.clientWidth * 0.45 + "px");
    big.style.setProperty("--y", own.clientHeight * 0.34 + "px");
  };
  centre();
  addEventListener("resize", () => {
    centre();
    pills.forEach(([, p]) => p.fit());
  });
  own.addEventListener("pointermove", (e) => {
    const r = own.getBoundingClientRect();
    big.style.setProperty("--x", e.clientX - r.left + "px");
    big.style.setProperty("--y", e.clientY - r.top + "px");
  });
  own.addEventListener("pointerleave", centre);
  for (const [name, colour] of Object.entries(colours)) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-label", name);
    b.setAttribute("aria-pressed", String(name === "Black"));
    b.style.setProperty("--c", colour);
    b.addEventListener("click", () => {
      for (const o of row.children)
        o.setAttribute("aria-pressed", String(o === b));
      for (const a of $$("[data-agent]"))
        a.style.setProperty("--colour", colour);
      big.classList.remove("press");
      void big.offsetWidth;
      big.classList.add("press");
    });
    row.append(b);
  }

  document.fonts?.ready.then(() => pills.forEach(([, p]) => p.fit()));
})();
