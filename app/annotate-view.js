// Draws the marks (app/annotate.js) in the layer window, under the narration
// blocks. Main has already checked them and turned every position into this
// window's pixels. Text is always set as text, never as markup. After each
// change it tells main where everything landed.
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const { beside, distance, edgeToward, nearestFree } = placement;
  const CLEAR = 16; // px an arrow stays from the middle of a bare point
  const LEADER = 24; // px from the target before a label gets a line to it
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const marks = new Map();
  // A drawing that only moved doesn't draw itself again.
  let still = false;
  const calm = () => still || reduced.matches;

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
  // One stroke: its edge if it needs one (app/ink.js), then the colour. It is
  // drawn from start to end over `ms`.
  function stroke(group, d, { color, edge, width, fill, delay = 0, ms = 400 }) {
    const anims = [];
    if (fill) {
      const el = element("path", { d, fill, stroke: "none" }, group);
      if (!calm())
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
        },
        group,
      );
      if (calm()) continue;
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

  // The font of #marks text (narrate.css). The page itself has another one.
  const fontFamily = () =>
    getComputedStyle(document.documentElement).getPropertyValue("--font-sans");
  const pencil = document.createElement("canvas").getContext("2d");
  function measure(text, size) {
    pencil.font = `600 100px ${fontFamily()}`;
    return (pencil.measureText(text).width * size) / 100;
  }
  // Words in a picture. s.x is their middle, or their start with s.left.
  function lettering(group, s, delay) {
    const lines = s.lines || [s.text];
    const el = element(
      "text",
      {
        fill: s.words || s.color,
        "font-size": s.size,
        "text-anchor": s.left ? "start" : "middle",
        "dominant-baseline": "central",
        // On the bare screen words may need an edge, like lines.
        ...(!s.under &&
          s.edge && {
            stroke: s.edge,
            "stroke-width": 3,
            "stroke-linejoin": "round",
            "paint-order": "stroke",
          }),
      },
      group,
    );
    lines.forEach((line, i) => {
      const span = element(
        "tspan",
        { x: s.x, y: s.y + (i - (lines.length - 1) / 2) * s.size * 1.2 },
        el,
      );
      span.textContent = line;
    });
    return fade(el, delay);
  }
  // The strokes of a picture, with its loose words clear of each other and of
  // the shapes, and the area all of it takes.
  function tidy(group, m, frame) {
    const list = shapes.sketch(m.paint.strokes, frame, m.aspect);
    const drawn = list.map((s) => s.box).filter(Boolean);
    const fixed = [];
    for (const s of list) {
      if (!s.d || !s.text) continue;
      const tall = s.box.height * 0.9;
      const fit = sketchWords.fitWords(s.text, s.size, s.room, tall, measure);
      Object.assign(s, { lines: fit.lines, size: fit.size });
      fixed.push({
        text: s.text,
        x: s.left ? s.x : s.x - fit.width / 2,
        y: s.y - fit.height / 2,
        width: fit.width,
        height: fit.height,
      });
    }
    const loose = list.filter((s) => !s.d);
    let area = frame;
    sketchWords
      .arrange(loose, drawn, frame, measure, fixed)
      .forEach((box, i) => {
        const s = loose[i];
        area = union(area, box);
        const left = box.start || box.lines.length === 1;
        Object.assign(s, {
          left,
          x: left ? box.x : box.x + box.width / 2,
          y: box.y + box.height / 2,
          size: box.size,
          lines: box.lines,
        });
        // Off the shape, so in its own colour.
        if (box.moved) Object.assign(s, { words: s.color, under: false });
      });
    return { list, area };
  }
  function fade(el, delay, duration = 220) {
    if (calm()) return [];
    return [
      el.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay,
        duration,
        fill: "backwards",
      }),
    ];
  }

  // --- Flowcharts (app/diagram.js places the parts) ---
  const FONT = 15,
    LINE = 20,
    WRAP = 160;
  const pen = document.createElement("canvas").getContext("2d");
  // Text in lines of at most `room` px, and the room it takes.
  function wrapStep(text, size, weight, room = WRAP) {
    pen.font = `${weight} ${size}px ${fontFamily()}`;
    const wide = (t) => pen.measureText(t).width;
    const out = text.split("\n").flatMap((part) => {
      const lines = [""];
      // Text without spaces, such as Chinese, breaks between characters.
      for (const word of part
        .split(/(?<=\s)/)
        .flatMap((w) => (wide(w) > room ? [...w] : [w]))) {
        if (lines.at(-1) && wide((lines.at(-1) + word).trimEnd()) > room)
          lines.push("");
        lines[lines.length - 1] += word;
      }
      return lines.map((l) => l.trim());
    });
    return {
      lines: out,
      width: Math.max(...out.map(wide)),
      height: out.length * LINE,
    };
  }
  function shapeOf(kind, text) {
    const w = text.width,
      h = text.height;
    if (kind === "diamond") {
      const width = Math.max(110, w * 1.55 + 36);
      return { width, height: Math.max(64, (h + 6) / (1 - w / width)) };
    }
    if (kind === "circle") {
      const side = Math.max(64, Math.hypot(w, h) + 18);
      return { width: side, height: side };
    }
    // Round ends take room from the first and the last line.
    const ends = kind === "round" && text.lines.length > 1 ? 14 : 0;
    return { width: Math.max(84, w + 24 + ends), height: h + 22 };
  }
  function outline(kind, b) {
    if (kind === "diamond") {
      const c = centre(b);
      return shapes.line(
        [
          { x: c.x, y: b.y },
          { x: b.x + b.width, y: c.y },
          { x: c.x, y: b.y + b.height },
          { x: b.x, y: c.y },
        ],
        true,
      );
    }
    if (kind === "circle") return shapes.roundedRect(b, b.height / 2);
    if (kind === "round") return shapes.roundedRect(b, 24);
    return shapes.roundedRect(b, 8);
  }
  function flow(group, m, screen) {
    const words = m.links.map((l) => l.text && wrapStep(l.text, FONT - 2, 500));
    const links = m.links.map((l, i) => ({
      ...l,
      label: words[i] && {
        width: words[i].width + 14,
        height: words[i].height + 2,
      },
    }));
    // Long steps may need wider boxes. No direction asked for: both. The one
    // that can be drawn largest wins.
    const [{ plan, at, texts }] = (
      m.direction ? [m.direction] : ["down", "right"]
    )
      .flatMap((direction) =>
        [WRAP, 240, 320].map((room) => {
          const texts = m.nodes.map((node) =>
            wrapStep(node.text, FONT, 550, room),
          );
          const boxes = m.nodes.map((node, i) => ({
            id: node.id,
            shape: node.shape,
            ...shapeOf(node.shape, texts[i]),
          }));
          const plan = diagram.layout(boxes, links, direction);
          const head = headroom(m);
          const at = diagram.fit(
            plan,
            { ...m.box, y: m.box.y - head },
            { ...screen, height: screen.height - head },
            { font: FONT },
          );
          at.y += head;
          return {
            plan,
            texts,
            at: settle(m, at, screen, 12 / FONT / at.scale),
          };
        }),
      )
      .sort((a, b) => b.at.free - a.at.free || b.at.scale - a.at.scale);
    Object.assign(m, at.found);
    const k = at.scale;
    const real = (p) => ({ x: at.x + p.x * k, y: at.y + p.y * k });
    const say = (text, c, fill, size) => {
      const el = element(
        "text",
        {
          fill,
          "font-size": size * k,
          "text-anchor": "middle",
          "dominant-baseline": "central",
        },
        group,
      );
      text.lines.forEach((line, i) => {
        const span = element(
          "tspan",
          { x: c.x, y: c.y + (i - (text.lines.length - 1) / 2) * LINE * k },
          el,
        );
        span.textContent = line;
      });
      return el;
    };
    const { ink, edge, chip: tag } = m.paint;
    const pace = Math.min(90, 900 / m.nodes.length);
    // Lines first, so the boxes sit on top of their ends.
    plan.lines.forEach((l, i) => {
      const points = l.points.map(real);
      const end = points.at(-1),
        before = points.at(-2);
      const back = plan.side
        ? { x: Math.sign(before.x - end.x) || -1, y: 0 }
        : { x: 0, y: Math.sign(before.y - end.y) || -1 };
      const head = 7 * k;
      const wing = (s) => ({
        x: end.x + back.x * head * 1.3 + back.y * s * head,
        y: end.y + back.y * head * 1.3 + back.x * s * head,
      });
      const from = m.nodes.findIndex((node) => node.id === m.links[i].from);
      const delay = (from + 1) * pace;
      const tip = shapes.line([wing(1), end, wing(-1)]);
      // Both edges first, so the head's doesn't cut through the line.
      for (const look of [{ edge }, { color: ink }])
        m.anims.push(
          ...stroke(group, diagram.route(points, plan.side), {
            ...look,
            width: 2.5,
            delay,
            ms: 320,
          }),
          ...stroke(group, tip, {
            ...look,
            width: 2.5,
            delay: delay + 280,
            ms: 100,
          }),
        );
      if (!words[i]) return;
      const c = real(l.words);
      const size = {
        width: links[i].label.width * k,
        height: links[i].label.height * k,
      };
      const chip = element(
        "path",
        {
          d: shapes.roundedRect(
            { x: c.x - size.width / 2, y: c.y - size.height / 2, ...size },
            6,
          ),
          fill: tag,
        },
        group,
      );
      const el = say(words[i], c, ink, FONT - 2);
      el.setAttribute("font-weight", 500);
      m.anims.push(...fade(chip, delay + 160), ...fade(el, delay + 160));
    });
    plan.boxes.forEach((b, i) => {
      const box = { ...real(b), width: b.width * k, height: b.height * k };
      const { fill, on } = m.paint.nodes[i];
      const el = element(
        "path",
        {
          d: outline(m.nodes[i].shape, box),
          fill,
          stroke: on,
          "stroke-width": 1.5,
          "data-node": m.nodes[i].id,
        },
        group,
      );
      const text = say(texts[i], centre(box), on, FONT);
      m.anims.push(...fade(el, i * pace), ...fade(text, i * pace));
    });
    return { x: at.x, y: at.y, width: at.width, height: at.height };
  }

  // --- Mock-ups: a screen made of parts, laid out by narrate.css ---
  const WIDTH = { window: 640, page: 760, phone: 300 };
  function node(className, text, parent) {
    const el = document.createElement("div");
    el.className = className;
    if (text) el.textContent = text;
    parent?.append(el);
    return el;
  }
  function part(p, parent) {
    const el = node("m-" + p.type, "", parent);
    if (p.parts) p.parts.forEach((c) => part(c, el));
    else if (p.items) {
      if (p.text) node("m-name", p.text, el);
      p.items.forEach((text) => node("m-item", text, el));
    } else if (p.text) el.textContent = p.text;
  }
  function mockup(m, screen) {
    const el = node("mock", "", document.body);
    el.dataset.frame = m.frame;
    el.dir = "auto";
    el.style.setProperty("--main", m.paint.main);
    el.style.setProperty("--on-main", m.paint.on);
    if (m.title) node("m-title", m.title, el);
    const body = node("m-body", "", el);
    if (m.bar) {
      const bar = node("m-side", "", body);
      m.bar.forEach((p) => part(p, bar));
    }
    const main = node("m-main", "", body);
    m.parts.forEach((p) => part(p, main));
    el.style.width = WIDTH[m.frame] / 15 + "em";
    el.style.fontSize = "15px";
    // Everything is sized in em, so one number scales all of it.
    const plan = { width: el.offsetWidth, height: el.offsetHeight };
    const fit = diagram.fit(plan, m.box, screen, { small: 11 });
    const at = settle(m, fit, screen, 11 / 15 / fit.scale);
    Object.assign(m, at.found);
    el.style.fontSize = 15 * at.scale + "px";
    return { el, box: put(el, at) };
  }

  const boxOf = (el) => ({
    x: el.offsetLeft,
    y: el.offsetTop,
    width: el.offsetWidth,
    height: el.offsetHeight,
  });
  // What new text must keep clear of: other text, what the marks are about,
  // the bar, and the agent's cursor. Where the bar's cards open is only
  // avoided when there is room (light), so a label stays by its target.
  function taken(self) {
    const out = [];
    for (const m of marks.values()) {
      if (m === self || m.hidden) continue;
      if (m.text) out.push(m.text.box);
      if (m.area && m.solid) out.push(m.area);
    }
    for (const b of globalThis.layerBlocks?.() ?? []) out.push(b);
    if (state.zone) out.push(state.zone.pill || state.zone);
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
  // Where a picture goes when `at` is where it was asked for: clear of other
  // pictures, of text and of what the marks are about. `m.over` names what it
  // is meant to lie on. One that was moved on request stays where it was put.
  const PICTURES = ["sketch", "diagram", "mockup"];
  // Room above a picture for its heading.
  const headroom = (m) =>
    m.label && m.side === "above" && ["sketch", "diagram"].includes(m.kind)
      ? 48
      : 0;
  function settle(m, at, screen, least) {
    const head = headroom(m);
    const all = { ...at, y: at.y - head, height: at.height + head };
    const busy = [];
    for (const o of marks.values()) {
      if (o.id === m.id || o.hidden || m.over?.includes(o.id)) continue;
      const add = (box) => busy.push({ ...box, id: o.id });
      if (o.text) add(o.text.box);
      if (!o.area) continue;
      if (PICTURES.includes(o.kind) || (o.kind === "path" && o.closed))
        add(o.area);
      // A frame around most of the screen leaves no other place.
      else if (
        o.solid &&
        o.area.width * o.area.height < (screen.width * screen.height) / 4
      )
        add(o.area);
    }
    for (const b of globalThis.layerBlocks?.() ?? []) busy.push(b);
    if (state.zone) busy.push(state.zone.pill || state.zone);
    const spot = m.still
      ? {
          ...(placement.onScreen(all, screen)
            ? all
            : placement.clamp(all, screen)),
          k: 1,
          free: true,
        }
      : placement.room(all, busy, screen, Math.min(1, least));
    const hit = (r) => [
      ...new Set(
        busy.filter((o) => placement.overlap(r, o)).map((o) => o.id ?? null),
      ),
    ];
    // The heading keeps its size when the picture shrinks.
    const height = at.height * spot.k;
    spot.y += spot.height - height;
    spot.height = height;
    return {
      ...spot,
      scale: at.scale * spot.k,
      found: {
        avoided: spot.x !== at.x || spot.y !== at.y ? hit(at) : [],
        covers: hit(spot),
        asked: { x: at.x, y: at.y, width: at.width, height: at.height },
      },
    };
  }

  // The label of a part of a picture goes in a column beside the picture,
  // level with the part, as in a textbook. A part in the middle takes the
  // side with fewer labels.
  const COLUMN = 36;
  function callout(m, size, target, screen) {
    const picture = marks.get(m.part)?.area;
    if (!picture) return null;
    const middle = picture.x + picture.width / 2;
    const at = centre(target);
    const off = at.x - middle;
    let right = off > 0;
    if (Math.abs(off) < picture.width * 0.12) {
      let balance = 0;
      for (const o of marks.values())
        if (o !== m && o.part === m.part && o.text)
          balance += centre(o.text.box).x > middle ? 1 : -1;
      right = balance <= 0;
    }
    if (m.side === "left" || m.side === "right") right = m.side === "right";
    const x = (r) =>
      r ? picture.x + picture.width + COLUMN : picture.x - COLUMN - size.width;
    const fits = (r) => x(r) >= 8 && x(r) + size.width <= screen.width - 8;
    if (!fits(right) && fits(!right)) right = !right;
    const spot = { ...size, x: x(right), y: at.y - size.height / 2 };
    // Up or down first, so the column stays a column.
    const busy = taken(m);
    const free = (y) =>
      y >= 8 &&
      y + size.height <= screen.height - 8 &&
      !busy.some((o) => placement.overlap({ ...spot, y }, o, 8));
    if (fits(right))
      for (let d = 0; d < screen.height; d += 4)
        for (const y of [spot.y + d, spot.y - d])
          if (free(y)) return { ...spot, y };
    return nearestFree(spot, busy, screen);
  }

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
    if (calm()) return [];
    const arrival = arrivals.get(el);
    if (arrival) return drop(el, arrival.parts, { rtl: arrival.rtl, delay });
    // A mock-up is a picture, not lines of text: it comes in whole.
    return [
      el.animate([{ opacity: 0, transform: "scale(0.96)" }, {}], {
        delay,
        duration: 220,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "backwards",
      }),
    ];
  }

  function draw(m) {
    still = m.still === true;
    try {
      return drawn(m);
    } finally {
      still = false;
    }
  }
  function drawn(m) {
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
      const size = { width: el.offsetWidth, height: el.offsetHeight };
      const spot =
        callout(own, size, around, screen) ??
        beside(size, around, {
          screen,
          obstacles: taken(own),
          light: [...(m.near || []), ...(state.zone ? [state.zone] : [])],
          map: m.map,
          side: m.side,
          ...options,
        });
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
        // A thin frame leaves what is in it as it was. Only a wash fills.
        if (m.mode === "wash")
          element(
            "path",
            {
              d: shapes.roundedRect(own.area, 8),
              fill: ink,
              "fill-opacity": 0.24,
            },
            group,
          );
        else
          line(shapes.roundedRect(own.area, 8), {
            ms: 480,
            width: m.width || 2,
          });
      }
      // A frame around one thing is pointed at too, unless its words are right
      // beside it. A large area only gets its words.
      const small =
        own.area.width < screen.width * 0.6 &&
        own.area.height < screen.height * 0.25;
      if (m.mode === "outline" && !m.part && small && m.label) {
        const box = label(own.area, { near: 10, far: 52 });
        const middle = centre(box);
        const tip = edgeToward(own.area, middle, 6);
        const tail = edgeToward(box, tip, 4);
        if (Math.hypot(tip.x - tail.x, tip.y - tail.y) > LEADER) {
          const thin = { width: m.width || 2.5 };
          const a = shapes.arrow(tail, tip, thin);
          line(a.d, { ms: 300, delay: 260, ...thin });
          line(a.head, { ms: 140, delay: 520, ...thin });
        }
      } else leader(label(own.area), own.area);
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
      const box = label(target, tail ? {} : { near: 52, far: 92 });
      const aim = tail || (box ? centre(box) : openSide(target, screen));
      // A part of a picture is touched exactly. Anything else is touched at
      // its edge, so the arrow never covers what it is about.
      const at = centre(target);
      const away = Math.hypot(aim.x - at.x, aim.y - at.y) || 1;
      const tip = !m.exact
        ? edgeToward(target, aim, 8)
        : m.part
          ? at
          : {
              x: at.x + ((aim.x - at.x) * CLEAR) / away,
              y: at.y + ((aim.y - at.y) * CLEAR) / away,
            };
      tail ||= box ? edgeToward(box, tip, 4) : aim;
      // Thin next to small icons, so it hides as little as it can.
      const pen = { width: m.width || (m.part ? width : 3) };
      const a = shapes.arrow(tail, tip, { bend: m.bend, ...pen });
      line(a.d, { ms: 380, ...pen });
      line(a.head, { ms: 160, delay: 340, ...pen });
      own.tip = tip;
    } else if (m.kind === "path") {
      own.area = bounds(m.points);
      line((m.smooth ? shapes.curve : shapes.line)(m.points, m.closed), {
        ms: Math.min(2400, Math.max(300, shapes.length(m.points) / 0.9)),
        fill: m.paint.fill,
      });
    } else if (m.kind === "sketch") {
      const { point } = shapes.fit(target, m.aspect);
      const wanted = bounds([point({ x: 0, y: 0 }), point({ x: 100, y: 100 })]);
      let asked = wanted;
      let { list, area } = tidy(group, m, asked);
      let at = settle(own, { ...area, scale: 1 }, screen, 0.5);
      // Words that had to get small: a larger picture gives them room, if the
      // screen has it.
      const small = (l) =>
        l.some((s) => !s.d && shapes.wordy(s.text) && s.size < 15);
      if (!m.still && !m.over && at.free && at.k === 1 && small(list))
        for (const k of [1.3, 1.6, 2]) {
          const more = {
            x: asked.x - (asked.width * (k - 1)) / 2,
            y: asked.y - (asked.height * (k - 1)) / 2,
            width: asked.width * k,
            height: asked.height * k,
          };
          const next = tidy(group, m, more);
          const spot = settle(own, { ...next.area, scale: 1 }, screen, 0.5);
          if (!spot.free || spot.k < 1 || !placement.onScreen(spot, screen))
            break;
          [asked, list, area, at] = [more, next.list, next.area, spot];
          if (!small(list)) break;
        }
      own.frame = asked;
      if (at.x !== area.x || at.y !== area.y) {
        own.frame = {
          x: at.x + (asked.x - area.x) * at.k,
          y: at.y + (asked.y - area.y) * at.k,
          width: asked.width * at.k,
          height: asked.height * at.k,
        };
        ({ list, area } = tidy(group, m, own.frame));
        // Words don't shrink with the picture, so it may be wider than planned.
        if (!placement.onScreen(area, screen)) {
          const to = placement.clamp(area, screen);
          own.frame.x += to.x - area.x;
          own.frame.y += to.y - area.y;
          ({ list, area } = tidy(group, m, own.frame));
        }
      }
      Object.assign(own, at.found, { asked: wanted, area });
      own.solid = true;
      const total = list.reduce((sum, s) => sum + (s.length || 60), 0);
      const pace = Math.min(1.1, 2600 / total); // the whole picture in 2.6 s
      let delay = 0;
      for (const s of list) {
        if (!s.d) {
          own.anims.push(...lettering(group, s, delay));
          continue;
        }
        const ms = Math.max(90, s.length * pace);
        own.anims.push(
          ...stroke(group, s.d, {
            color: s.color,
            edge: s.fill ? null : s.edge,
            width: s.width,
            fill: s.fill,
            delay,
            ms,
          }),
        );
        delay += ms;
        if (s.text) own.anims.push(...lettering(group, s, delay));
      }
      leader(label(own.area), own.area);
    } else if (m.kind === "mockup") {
      own.text = mockup(own, screen);
      own.area = own.text.box;
      own.solid = true;
      own.anims.push(...appear(own.text.el));
    } else if (m.kind === "diagram") {
      own.area = flow(group, own, screen);
      own.solid = true;
      leader(label(own.area), own.area);
    } else if (m.kind === "text") {
      const el = words(m, "written");
      const size = { width: el.offsetWidth, height: el.offsetHeight };
      const spot = m.exact
        ? nearestFree(
            { ...centreAt(target, size), ...size },
            taken(own),
            screen,
          )
        : (callout(own, size, target, screen) ??
          beside(size, target, {
            screen,
            obstacles: taken(own),
            light: [...(m.near || []), ...(state.zone ? [state.zone] : [])],
            map: m.map,
            side: m.side,
          }));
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
      // A picture's own 0 to 100 frame. Its words may reach past it.
      area: m.frame || m.area,
      // For a picture: where it was asked for, what it moved clear of, and
      // what it covers. null is Scend's own text or the bar.
      asked: m.asked,
      avoided: m.avoided,
      covers: m.covers,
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
    const arrival = m.text && arrivals.get(m.text.el);
    if (arrival) undrop(m.text.el, arrival.rtl);
    for (const el of arrival ? [m.group] : parts) {
      const done = () => el.remove();
      el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 260,
        fill: "forwards",
      }).finished.then(done, done);
    }
  }
  // Its window is covered or minimized, or shows again.
  function cover(ids, hidden) {
    for (const id of ids) {
      const m = marks.get(id);
      if (!m) continue;
      m.hidden = hidden;
      for (const el of [m.group, m.text?.el])
        el?.classList.toggle("covered", hidden);
    }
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

  // --- The X ---
  // While no task runs, main says where the mouse is. The drawing under it
  // shows an X. Only the X takes the mouse: clicks on a drawing still reach
  // the app below it.
  const X = 22;
  const close = document.createElement("button");
  close.className = "close mark-close";
  close.setAttribute("aria-label", "Close");
  close.innerHTML =
    '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg>';
  document.body.append(close);
  let shown = null; // { id, box } of the drawing with the X
  // Not onclick: while the bar has the keyboard, Windows gives this window
  // only the release of a click.
  close.onpointerup = (event) => {
    if (event.isTrusted && shown) scend.send("annotate:close", shown.id);
  };
  const within = (b, p, by = 0) =>
    p.x >= b.x - by &&
    p.y >= b.y - by &&
    p.x <= b.x + b.width + by &&
    p.y <= b.y + b.height + by;
  // Where the mouse finds a drawing: a label by its words, a picture by its
  // whole area. A pointer without words on a picture belongs to the picture.
  const grip = (m) =>
    m.hidden ? null : m.kind === "mockup" || !m.text ? m.area : m.text.box;
  function under(p) {
    let best = null;
    for (const m of marks.values()) {
      if (m.part && !m.text) continue;
      const box = grip(m);
      if (!box || !within(box, p, 6)) continue;
      const size = box.width * box.height;
      if (!best || size <= best.size) best = { id: m.id, box, size };
    }
    return best;
  }
  const corner = (box) => ({
    x: Math.max(2, Math.min(box.x + box.width - X / 2, innerWidth - X - 2)),
    y: Math.max(2, Math.min(box.y - X / 2, innerHeight - X - 2)),
    width: X,
    height: X,
  });
  function pointer(p) {
    const now = shown && marks.get(shown.id);
    // On the X it stays with its drawing, whatever else is there.
    const held = p && now && grip(now) && within(corner(grip(now)), p, 4);
    if (!held) shown = p && under(p);
    else shown = { id: now.id, box: grip(now) };
    close.classList.toggle("on", !!shown);
    if (shown) {
      const at = corner(shown.box);
      close.style.left = at.x + "px";
      close.style.top = at.y + "px";
    }
    // Every time, not only on a change: main may have reset the window.
    scend.send("annotate:hover", !!(shown && within(corner(shown.box), p, 4)));
  }

  // Text already on screen, for the narration blocks to keep clear of.
  globalThis.layerMarks = () => {
    const out = [];
    for (const m of marks.values()) {
      if (m.hidden) continue;
      if (m.text) out.push(m.text.box);
      if (m.solid) out.push(m.area);
    }
    return out;
  };

  // Nothing is measured before the font is there: a first drawing comes right
  // after the page. Until then messages wait in their order.
  let waiting = [];
  const start = () => {
    const list = waiting;
    waiting = null;
    list.forEach(receive);
  };
  document.fonts.load("600 15px " + fontFamily()).then(start, start);
  scend.on("annotate", (m) => (waiting ? waiting.push(m) : receive(m)));
  function receive(m) {
    if (m.zone !== undefined) state.zone = m.zone;
    if (m.cursor !== undefined) state.cursor = m.cursor;
    if (m.op === "draw") {
      const placed = m.marks.map(draw);
      scend.send("layer:placed", m.seq, placed);
    } else if (m.op === "remove") m.ids.forEach((id) => remove(id));
    else if (m.op === "shift") shift(m);
    else if (m.op === "pointer") pointer(m.x == null ? null : m);
    else if (m.op === "hide" || m.op === "show") cover(m.ids, m.op === "hide");
    else if (m.op === "veil") {
      // Kept out of a screenshot where the system can't do it (Linux).
      document.documentElement.classList.toggle("veiled", m.on);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => scend.send("layer:placed", m.seq, [])),
      );
    }
  }
})();
