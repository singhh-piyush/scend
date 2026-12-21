scend.on("clear", () => document.body.replaceChildren());
scend.on("mark", (s) => {
  if (s.action === "numbers") {
    document.body.replaceChildren(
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
  if (s.action === "cursor") return cursorLabel(s);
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

// The agent cursor's label: a small pill beside the arrow that fades in
// after the move, then leaves on its own. Typing shows a blinking caret.
let cursorTimer;
function cursorLabel(s) {
  document.querySelector(".cursor-label")?.remove();
  clearTimeout(cursorTimer);
  const label = document.createElement("div");
  label.className = "cursor-label";
  label.dir = "auto";
  label.style.left = s.x / 10 + "vw";
  label.style.top = s.y / 10 + "vh";
  const dot = document.createElement("i");
  label.append(dot, String(s.text || ""));
  if (s.typing) label.append(document.createElement("b"));
  document.body.append(label);
  // Keep the pill on screen near the right and bottom edges.
  const b = label.getBoundingClientRect();
  if (b.right > innerWidth - 8) label.classList.add("left");
  if (b.bottom > innerHeight - 8) label.classList.add("above");
  cursorTimer = setTimeout(() => label.remove(), 1800);
}
