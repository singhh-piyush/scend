// Draws the marks (app/annotate.js) in the layer window, under the narration
// blocks. Main has already checked them and turned every position into this
// window's pixels. Text is always set as text, never as markup. After each
// change it tells main where everything landed.
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const { beside, distance, edgeToward, nearestFree } = placement;
  const LEADER = 24; // px from the target before a label gets a line to it
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const marks = new Map();

  const svg = document.createElementNS(NS, "svg");
  svg.id = "marks";
  document.body.prepend(svg);
  const screenSize = () => ({ width: innerWidth, height: innerHeight });

  function element(name, attributes, parent) {
    const el = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes))
      el.setAttribute(key, value);
    parent?.append(el);
    return el;
  }
  // One stroke: its edge in the opposite tone, then the colour. It is drawn
  // from start to end over `ms`.
  function stroke(group, d, { color, edge, width, fill, delay = 0, ms = 400 }) {
    const anims = [];
    if (fill) {
      const el = element("path", { d, fill, stroke: "none" }, group);
      if (!reduced.matches)
        anims.push(
          el.animate([{ opacity: 0 }, { opacity: 1 }], {
            delay: delay + ms * 0.4,
            duration: 260,
            fill: "backwards",
          }),
        );
    }
    for (const [paint, extra] of [
      [edge, 3],
      [color, 0],
    ]) {
      if (!paint) continue;
      const el = element(
        "path",
        {
          d,
          fill: "none",
          stroke: paint,
          "stroke-width": width + extra,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          ...(extra && { "stroke-opacity": 0.55 }),
        },
        group,
      );
      if (reduced.matches) continue;
      el.setAttribute("pathLength", 1);
      const drawn = el.animate(
        [
          { strokeDasharray: "1 2", strokeDashoffset: 1, opacity: 0 },
          { opacity: 1, offset: 0.02 },
          { strokeDasharray: "1 2", strokeDashoffset: 0, opacity: 1 },
        ],
        {
          delay,
          duration: ms,
          easing: "cubic-bezier(0.45, 0, 0.3, 1)",
          fill: "backwards",
        },
      );
      anims.push(drawn);
    }
    return anims;
  }

  const boxOf = (el) => ({
    x: el.offsetLeft,
    y: el.offsetTop,
    width: el.offsetWidth,
    height: el.offsetHeight,
  });
  // What new text must keep clear of: other text, what the marks are about,
  // the bar with its cards, and the agent's cursor.
  function taken(self) {
    const out = [];
    for (const m of marks.values()) {
      if (m === self) continue;
      if (m.text) out.push(m.text.box);
      if (m.area && m.solid) out.push(m.area);
    }
    for (const b of globalThis.layerBlocks?.() ?? []) out.push(b);
    if (state.zone) out.push(state.zone);
    if (state.cursor)
      out.push({
        x: state.cursor.x - 6,
        y: state.cursor.y - 6,
        width: 36,
        height: 36,
      });
    return out;
  }
  const state = { zone: null, cursor: null };

  const canvas = document.createElement("canvas").getContext("2d");
  const arrivals = new WeakMap();
  function words(m, className) {
    const el = document.createElement("div");
    el.className = "mark-text " + className;
    el.dir = "auto";
    const text = m.text || m.label;
    el.textContent = text;
    document.body.append(el);
    let ink;
    if (className === "written") {
      el.dataset.tone = m.paint.tone;
      el.style.color = m.paint.ink;
      if (m.size) el.style.fontSize = m.size + "px";
    } else {
      ink = m.paint.ink;
      el.style.color = m.paint.on;
    }
    const style = getComputedStyle(el);
    const rtl = style.direction === "rtl";
    el.classList.toggle("rtl", rtl);
    canvas.font = style.font;
    const lines = balance(
      text,
      (className === "written" ? 420 : 320) - 2 * parseFloat(style.paddingLeft),
      (t) => canvas.measureText(t).width,
      wrap,
    );
    const parts = layLines(el, lines);
    if (ink) parts.ink.style.background = ink;
    arrivals.set(el, { parts, rtl });
    return el;
  }
  function put(el, spot) {
    el.style.left = spot.x + "px";
    el.style.top = spot.y + "px";
    return boxOf(el);
  }
  function appear(el, delay = 0) {
    if (reduced.matches) return [];
    const { parts, rtl } = arrivals.get(el);
    return drop(el, parts, { rtl, delay });
  }

  function draw(m) {
    const old = marks.get(m.id);
    if (old) remove(m.id, true);
    const group = element("g", {}, svg);
    const own = {
      ...m,
      group,
      anims: [],
      text: null,
      area: null,
      solid: false,
    };
    const { ink, edge } = m.paint;
    const width = m.width || 4;
    const screen = screenSize();
    const target = m.box;
    const line = (d, extra) =>
      own.anims.push(
        ...stroke(group, d, { color: ink, edge, width, ...extra }),
      );
    // Places the label first: an arrow starts from it.
    const label = (around, options = {}) => {
      if (!m.label) return null;
      const el = words(m, "label");
      const spot = beside(
        { width: el.offsetWidth, height: el.offsetHeight },
        around,
        {
          screen,
          obstacles: taken(own),
          light: m.near || [],
          side: m.side,
          ...options,
        },
      );
      const box = put(el, spot);
      own.anims.push(...appear(el, 160));
      own.text = { el, box };
      return box;
    };
    const leader = (box, around) => {
      if (!box || distance(box, around) <= LEADER) return;
      const middle = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      };
      const end = edgeToward(around, middle);
      own.anims.push(
        ...stroke(group, shapes.line([edgeToward(box, end), end]), {
          color: ink,
          edge,
          width: 2,
          delay: 160,
          ms: 220,
        }),
      );
    };

    if (m.kind === "circle") {
      const { points, d } = shapes.ring(target, { style: m.style });
      own.area = bounds(points);
      own.solid = true;
      line(d, { ms: 620 });
      leader(label(own.area), own.area);
    } else if (m.kind === "highlight") {
      const pad = 4;
      own.area = grow(target, pad);
      own.solid = true;
      if (m.mode === "spotlight") {
        element(
          "path",
          {
            d:
              shapes.roundedRect({ x: 0, y: 0, ...screen }, 0) +
              shapes.roundedRect(own.area, 10),
            "fill-rule": "evenodd",
            class: "dim",
          },
          group,
        );
        line(shapes.roundedRect(own.area, 10), { ms: 420, width: 2 });
      } else {
        element(
          "path",
          {
            d: shapes.roundedRect(own.area, 8),
            fill: ink,
            "fill-opacity": m.mode === "wash" ? 0.24 : 0.1,
          },
          group,
        );
        if (m.mode === "outline")
          line(shapes.roundedRect(own.area, 8), { ms: 480, width: width - 1 });
      }
      leader(label(own.area), own.area);
    } else if (m.kind === "point") {
      // On the edge of a control, so its own text stays readable.
      const box = m.exact ? null : label(target, { near: 22 });
      const p = m.exact
        ? centre(target)
        : edgeToward(
            target,
            box ? centre(box) : { x: innerWidth * 2, y: centre(target).y },
          );
      own.area = grow({ ...p, width: 0, height: 0 }, 14);
      own.solid = true;
      line(
        shapes.curve(shapes.arc({ ...p, rx: 13, ry: 13 }).slice(0, -1), true),
        { ms: 360, width: 3 },
      );
      element("circle", { cx: p.x, cy: p.y, r: 4, fill: ink }, group);
      if (m.exact) leader(label(own.area), own.area);
      else {
        leader(box, own.area);
        own.area = union(own.area, target);
      }
    } else if (m.kind === "arrow") {
      own.area = target;
      own.solid = true;
      let tail = m.from;
      const box = label(target, tail ? {} : { near: 84, far: 130 });
      const aim = tail || (box ? centre(box) : openSide(target, screen));
      // A place is touched exactly; a control is touched at its edge.
      const tip = m.exact ? centre(target) : edgeToward(target, aim, 5);
      tail ||= box ? edgeToward(box, tip, 4) : aim;
      const a = shapes.arrow(tail, tip, { bend: m.bend, width });
      line(a.d, { ms: 380 });
      line(a.head, { ms: 160, delay: 340 });
      own.tip = tip;
    } else if (m.kind === "path") {
      own.area = bounds(m.points);
      line((m.smooth ? shapes.curve : shapes.line)(m.points, m.closed), {
        ms: Math.min(2400, Math.max(300, shapes.length(m.points) / 0.9)),
        fill: m.paint.fill,
      });
    } else if (m.kind === "sketch") {
      own.area = target;
      own.solid = true;
      const list = shapes.sketch(m.paint.strokes, target);
      const total = list.reduce((sum, s) => sum + (s.length || 60), 0);
      const pace = Math.min(1.1, 2600 / total); // the whole picture in 2.6 s
      let delay = 0;
      for (const s of list) {
        if (s.text) {
          const el = element(
            "text",
            {
              x: s.x,
              y: s.y,
              fill: s.color,
              "font-size": s.size,
              "text-anchor": "middle",
              "dominant-baseline": "central",
            },
            group,
          );
          el.textContent = s.text;
          continue;
        }
        const ms = Math.max(90, s.length * pace);
        own.anims.push(
          ...stroke(group, s.d, {
            color: s.color,
            edge: s.fill ? null : edge,
            width: s.width,
            fill: s.fill,
            delay,
            ms,
          }),
        );
        delay += ms;
      }
      leader(label(target), target);
    } else if (m.kind === "text") {
      const el = words(m, "written");
      const size = { width: el.offsetWidth, height: el.offsetHeight };
      const spot = m.exact
        ? nearestFree(
            { ...centreAt(target, size), ...size },
            taken(own),
            screen,
          )
        : beside(size, target, {
            screen,
            obstacles: taken(own),
            light: m.near || [],
            side: m.side,
          });
      const box = put(el, spot);
      own.anims.push(...appear(el));
      own.text = { el, box };
      if (!m.exact) {
        own.area = target;
        own.solid = true;
        leader(box, target);
      }
    }
    marks.set(m.id, own);
    return landed(own);
  }

  const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const centreAt = (b, size) => ({
    x: b.x + b.width / 2 - size.width / 2,
    y: b.y + b.height / 2 - size.height / 2,
  });
  const grow = (b, by) => ({
    x: b.x - by,
    y: b.y - by,
    width: b.width + 2 * by,
    height: b.height + 2 * by,
  });
  function bounds(points) {
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  function union(a, b) {
    return bounds([
      a,
      b,
      { x: a.x + a.width, y: a.y + a.height },
      { x: b.x + b.width, y: b.y + b.height },
    ]);
  }
  // An arrow with no label comes from the middle of the screen.
  function openSide(target, screen) {
    const c = centre(target);
    const dx = screen.width / 2 - c.x,
      dy = screen.height / 2 - c.y;
    const size = Math.hypot(dx, dy);
    const reach = 110 + Math.max(target.width, target.height) / 2;
    if (size < 40) return { x: c.x + reach * 0.8, y: c.y + reach * 0.6 };
    return { x: c.x + (dx / size) * reach, y: c.y + (dy / size) * reach };
  }
  function landed(m) {
    const box = m.area && m.text ? union(m.area, m.text.box) : m.area;
    return {
      id: m.id,
      box: box || m.text.box,
      text: m.text?.box ?? null,
      tip: m.tip ?? null,
    };
  }

  function remove(id, now = false) {
    const m = marks.get(id);
    if (!m) return;
    marks.delete(id);
    const parts = [m.group, m.text?.el].filter(Boolean);
    if (now || reduced.matches) return parts.forEach((el) => el.remove());
    if (m.text) undrop(m.text.el, arrivals.get(m.text.el).rtl);
    const done = () => m.group.remove();
    m.group
      .animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 260,
        fill: "forwards",
      })
      .finished.then(done, done);
  }
  // Its window moved: the whole mark goes along.
  function shift({ ids, dx, dy }) {
    for (const id of ids) {
      const m = marks.get(id);
      if (!m) continue;
      m.moved = { x: (m.moved?.x || 0) + dx, y: (m.moved?.y || 0) + dy };
      m.group.setAttribute("transform", `translate(${m.moved.x} ${m.moved.y})`);
      const slide = (b) => b && Object.assign(b, { x: b.x + dx, y: b.y + dy });
      if (m.area) m.area = { ...m.area, x: m.area.x + dx, y: m.area.y + dy };
      if (m.text) {
        slide(m.text.box);
        m.text.el.style.left = m.text.box.x + "px";
        m.text.el.style.top = m.text.box.y + "px";
      }
    }
  }

  // Text already on screen, for the narration blocks to keep clear of.
  globalThis.layerMarks = () => {
    const out = [];
    for (const m of marks.values()) {
      if (m.text) out.push(m.text.box);
      if (m.solid) out.push(m.area);
    }
    return out;
  };

  scend.on("annotate", (m) => {
    if (m.zone !== undefined) state.zone = m.zone;
    if (m.cursor !== undefined) state.cursor = m.cursor;
    if (m.op === "draw") {
      const placed = m.marks.map(draw);
      scend.send("layer:placed", m.seq, placed);
    } else if (m.op === "remove") m.ids.forEach((id) => remove(id));
    else if (m.op === "shift") shift(m);
    else if (m.op === "veil") {
      // Kept out of a screenshot where the system can't do it (Linux).
      document.documentElement.classList.toggle("veiled", m.on);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => scend.send("layer:placed", m.seq, [])),
      );
    }
  });
})();
