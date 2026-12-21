const { ipcRenderer } = require("electron");
// The approval card. The main process (review.js) decides everything; this
// page only draws the card, reports its size and passes on trusted clicks.
const $ = (id) => document.getElementById(id);
// A canvas can't read CSS variables, so resolve a token to a plain colour.
function tokenColor(name) {
  const probe = document.createElement("i");
  probe.style.color = "var(" + name + ")";
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}
// The content's own height, without filling the window.
function natural() {
  const content = $("content");
  content.classList.add("measure");
  const height = Math.ceil(content.offsetHeight);
  content.classList.remove("measure");
  return height;
}
const frame = () => new Promise((r) => requestAnimationFrame(r));
let up = false;
// Put the shape at a rectangle in the window, the content staying still.
function place(r, radius) {
  const card = $("card"),
    content = $("content");
  card.style.bottom = "auto";
  card.style.left = r.x + "px";
  card.style.top = r.y + "px";
  card.style.width = r.width + "px";
  card.style.height = r.height + "px";
  card.style.borderRadius = radius + "px";
  content.style.left = -r.x + "px";
  content.style.top = -r.y + "px";
  content.style.height = innerHeight + "px";
}
const whole = () => ({ x: 0, y: 0, width: innerWidth, height: innerHeight });
const RADIUS = 20;

ipcRenderer.once("voiceHint", (_, text) => {
  if (typeof text === "string") $("note").textContent = text;
});
ipcRenderer.once(
  "binding",
  (_, key) => ($("shortcut").textContent = String(key)),
);
ipcRenderer.once("proposal", async (_, data) => {
  document.documentElement.lang = data.locale;
  for (const key of [
    "state",
    "title",
    "action",
    "reason",
    "details",
    "shortcut",
    "allow",
    "cancel",
    "note",
    "more",
  ])
    $(key).textContent = data[key] || "";
  $("stop").hidden = data.pause;
  $("stop").title = data.stop || "";
  $("stop").setAttribute("aria-label", data.stop || "");
  $("more").hidden = !data.details;
  if (data.picture) {
    const image = $("preview");
    image.src = data.picture;
    image.hidden = false;
    try {
      await image.decode();
      if (data.marker) {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        context.beginPath();
        context.arc(data.marker.x, data.marker.y, 8, 0, Math.PI * 2);
        context.lineWidth = 5;
        context.strokeStyle = tokenColor("--on-pointer");
        context.stroke();
        context.lineWidth = 3;
        context.strokeStyle = tokenColor("--pointer");
        context.stroke();
        image.src = canvas.toDataURL();
        await image.decode();
      }
    } catch {
      ipcRenderer.send("opendive:review", false);
      return;
    }
  }
  // The main process sizes the window to the card before showing it.
  ipcRenderer.send("opendive:painted", natural());
  for (const id of ["allow", "cancel"])
    $(id).onclick = (event) => {
      if (!event.isTrusted) return;
      const answer = id === "allow" ? true : data.pause ? "stop" : false;
      ipcRenderer.send("opendive:review", answer);
    };
  $("stop").onclick = (event) => {
    if (event.isTrusted) ipcRenderer.send("opendive:review", "stop");
  };
  $("more").onclick = async (event) => {
    if (!event.isTrusted) return;
    const open = $("details").hidden;
    $("more").setAttribute("aria-expanded", String(open));
    $("more").textContent = (open ? data.less : data.more) || "";
    if (open) {
      // Grow the window first; the card follows it on resize.
      $("details").hidden = false;
      ipcRenderer.send("review:height", natural());
      return;
    }
    // Shrink the card first, then the window.
    $("details").hidden = true;
    const target = Math.min(innerHeight, Math.max(150, natural()));
    const card = $("card");
    card.style.height = target + "px";
    if (up) card.style.top = innerHeight - target + "px";
    setTimeout(() => ipcRenderer.send("review:height", natural()), 420);
  };
});

// Draw the card in the pill's shape, hidden content, then tell the main
// process it can show the window there.
ipcRenderer.on("open", async (_, { from, radius, up: grows, instant }) => {
  up = grows === true;
  document.body.classList.toggle("up", up);
  if (instant) document.documentElement.style.setProperty("--morph", "0s");
  $("card").classList.remove("anim");
  place(from, radius);
  document.body.classList.add("shown");
  await frame();
  await frame();
  ipcRenderer.send("review:opened");
});
ipcRenderer.on("morph", async () => {
  await frame();
  $("card").classList.add("anim");
  place(whole(), RADIUS);
  $("content").classList.add("in");
});
ipcRenderer.on("settled", () => {
  const card = $("card");
  card.classList.remove("anim");
  // Anchor to the pill's edge, so Details grows away from it.
  card.style.left = "0px";
  card.style.width = "100%";
  card.style.height = innerHeight + "px";
  card.style.top = up ? "auto" : "0px";
  card.style.bottom = up ? "0px" : "auto";
  for (const key of ["left", "top", "height"])
    $("content").style.removeProperty(key);
  document.body.classList.add("settled");
  requestAnimationFrame(() => card.classList.add("anim"));
});
addEventListener("resize", () => {
  if (!document.body.classList.contains("settled")) return;
  $("card").style.height = innerHeight + "px";
});
ipcRenderer.on("close", async (_, { to, radius }) => {
  const card = $("card");
  const top = card.offsetTop;
  card.classList.remove("anim");
  document.body.classList.remove("settled");
  $("content").classList.add("out");
  $("content").classList.remove("in");
  // From the card's current place back to the pill.
  place({ x: 0, y: top, width: innerWidth, height: card.offsetHeight }, RADIUS);
  card.classList.add("closing");
  await frame();
  card.classList.add("anim");
  place(to, radius);
});
