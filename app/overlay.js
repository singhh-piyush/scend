// Everything but a task still on its way to the pill.
function clearMarks() {
  for (const el of [...document.body.children])
    if (el.id !== "glide") el.remove();
}
scend.on("clear", clearMarks);
scend.on("mark", (s) => {
  if (s.action === "numbers") {
    clearMarks();
    document.body.append(
      ...s.points.map(({ x, y }, i) => {
        const badge = document.createElement("div");
        badge.className = "number";
        badge.style.left = x + "px";
        badge.style.top = y + "px";
        badge.textContent = String(i + 1);
        return badge;
      }),
    );
    return;
  }
  const el = document.createElement("div");
  el.className = s.action;
  Object.assign(el.style, {
    left: s.x / 10 + "vw",
    top: s.y / 10 + "vh",
    width: (s.w || 0) / 10 + "vw",
    height: (s.h || 0) / 10 + "vh",
  });
  if (s.action === "line") {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    line.setAttribute("width", "100%");
    line.setAttribute("height", "100%");
    line.innerHTML = '<line x2="100%" y2="100%"/>';
    el.append(line);
  }
  document.body.append(el);
  if (s.action === "label") return placeLabel(el, s);
  if (s.text) {
    const label = document.createElement("span");
    label.dir = "auto";
    label.textContent = s.text;
    el.append(label);
    const b = label.getBoundingClientRect();
    label.style.left = Math.min(0, innerWidth - b.right - 8) + "px";
    label.style.top =
      (b.top < 0 ? 8 - b.top : Math.min(0, innerHeight - b.bottom - 8)) + "px";
  }
});

// A task sent from the app: its box flies to the top and becomes the pill.
// The real pill waits underneath and takes over as it lands. Coordinates are
// this window's.
const glide = { ms: 900, fade: 320, frame: 0 };
// cubic-bezier(.45, .02, .12, 1), solved for x.
function glideEase(x) {
  const at = (t, a, b) =>
    t * (3 * a + t * (3 * (b - 2 * a) + t * (1 + 3 * a - 3 * b)));
  let low = 0,
    high = 1;
  for (let i = 0; i < 14; i++) {
    const t = (low + high) / 2;
    if (at(t, 0.45, 0.12) < x) low = t;
    else high = t;
  }
  return at(low, 0.02, 1);
}
function endGlide() {
  cancelAnimationFrame(glide.frame);
  document.getElementById("glide")?.remove();
}
function startGlide({ from, to, app, shot, text }) {
  endGlide();
  glide.to = to;
  const make = (name, parent) => {
    const el = document.createElement("div");
    el.className = name;
    parent.append(el);
    return el;
  };
  const place = (el, r) =>
    Object.assign(el.style, {
      left: r.x + "px",
      top: r.y + "px",
      width: r.width + "px",
      height: r.height + "px",
    });
  const root = make("", document.body);
  root.id = "glide";
  // The app window itself hides at once, so this picture of it fades out.
  const old = make("app", root);
  place(old, app);
  if (shot) old.style.backgroundImage = "url(" + shot + ")";
  // The box has left, so the picture shows water where it was.
  place(make("left", old), {
    ...from,
    x: from.x - app.x,
    y: from.y - app.y,
  });
  const box = make("sent", root);
  const words = make("words", box);
  words.dir = "auto";
  words.textContent = text;
  const button = make("button", box);
  const mix = (a, b, t) => a + (b - a) * t;
  const draw = (t) => {
    const e = glideEase(t);
    const width = mix(from.width, glide.to.width, e);
    const height = mix(from.height, glide.to.height, e);
    const side = mix(40, 22, e);
    const edge = (height - side) / 2;
    place(box, {
      x:
        mix(from.x + from.width / 2, glide.to.x + glide.to.width / 2, e) -
        width / 2,
      y: mix(from.y, glide.to.y, e),
      width,
      height,
    });
    box.style.borderRadius = mix(18, 17, e) + "px";
    place(button, {
      x: width - side - edge,
      y: edge,
      width: side,
      height: side,
    });
    words.style.opacity = Math.max(0, 1 - (t * glide.ms) / 260);
    const gone = Math.min(1, (t * glide.ms) / glide.fade);
    old.style.opacity = 1 - gone;
    old.style.transform =
      "translateY(" + 14 * gone + "px) scale(" + (1 - 0.015 * gone) + ")";
  };
  draw(0);
  // Start the clock on the first frame that is really shown.
  glide.frame = requestAnimationFrame(() => {
    glide.frame = requestAnimationFrame((start) => {
      scend.send("glideShown");
      const step = (now) => {
        const t = Math.min(1, Math.max(0, now - start) / glide.ms);
        draw(t);
        if (t < 1) glide.frame = requestAnimationFrame(step);
      };
      step(start);
    });
  });
}
scend.on("glide", (data) => {
  if (!data) endGlide();
  else if (data.from) startGlide(data);
  else glide.to = data.to;
});
