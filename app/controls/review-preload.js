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
// The model's words with their Markdown drawn (app/markdown.js parses it in
// the main process): runs of text, each set as text in <strong>, <em> or
// <code>. Anything unexpected shows the plain words instead.
function fill(el, runs, words) {
  const valid =
    Array.isArray(runs) &&
    runs.every(
      (r) => typeof r?.text === "string" && Number.isInteger(r?.style),
    );
  if (!valid) {
    el.textContent = words || "";
    return;
  }
  el.replaceChildren();
  for (const { text, style } of runs) {
    let node = document.createTextNode(text);
    for (const [flag, tag] of [
      [4, "code"],
      [2, "em"],
      [1, "strong"],
    ])
      if (style & flag) {
        const wrap = document.createElement(tag);
        wrap.append(node);
        node = wrap;
      }
    el.append(node);
  }
}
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

// A follow-up question: two answers, or the person's own, typed or spoken.
// Answers from the model are only ever set as text.
function answers({ options, own, send, speak, listening }) {
  document.body.classList.add("asking");
  $("answers").hidden = false;
  const field = $("ownText");
  let done = false;
  const give = (value, from) => {
    if (done || !document.body.classList.contains("settled")) return;
    ipcRenderer.send("scend:review", value);
    from.classList.add("chosen");
  };
  options.forEach(({ label, detail, labelRuns, detailRuns }, i) => {
    const button = document.createElement("button");
    button.type = "button";
    const name = document.createElement("b");
    fill(name, labelRuns, label);
    name.dir = "auto";
    button.append(name);
    if (detail) {
      const more = document.createElement("small");
      fill(more, detailRuns, detail);
      more.dir = "auto";
      button.append(more);
    }
    button.style.setProperty("--line-no", String(3 + i));
    button.onclick = (event) => {
      if (event.isTrusted) give({ choice: i }, button);
    };
    $("choices").append(button);
  });
  field.placeholder = own;
  field.setAttribute("aria-label", own);
  for (const [id, text] of [
    ["send", send],
    ["speak", speak],
  ]) {
    $(id).title = text;
    $(id).setAttribute("aria-label", text);
  }
  let mic = "off";
  const look = () => {
    const text = !!field.value.trim();
    $("send").hidden = !text;
    $("speak").hidden = text || mic !== "ready";
    $("levels").hidden = text || mic !== "on";
    field.placeholder = mic === "on" ? listening : own;
  };
  // The window takes the keyboard only once the field is clicked.
  field.onpointerdown = () =>
    ipcRenderer.send("review:answer", "type", !!field.value.trim());
  field.oninput = () => {
    look();
    ipcRenderer.send("review:answer", "type", !!field.value.trim());
  };
  $("own").onsubmit = (event) => {
    event.preventDefault();
    if (event.isTrusted && field.value.trim())
      give({ text: field.value }, $("own"));
  };
  $("speak").onclick = (event) => {
    if (event.isTrusted) ipcRenderer.send("review:answer", "mic");
  };
  for (let i = 0; i < 5; i++) $("levels").append(document.createElement("i"));
  ipcRenderer.on("mic", (_, state) => {
    mic = state;
    look();
  });
  ipcRenderer.on("level", (_, value) => {
    [0.5, 0.8, 1, 0.7, 0.45].forEach((share, i) =>
      $("levels").children[i].style.setProperty(
        "--loud",
        String(Math.max(0.16, Math.min(1, value * share))),
      ),
    );
  });
  // What was heard shows for a moment before the task goes on with it.
  ipcRenderer.on("said", (_, text) => {
    done = true;
    field.value = text;
    look();
    $("own").classList.add("chosen");
  });
}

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
  if (data.actionRuns) fill($("action"), data.actionRuns, data.action);
  $("stop").hidden = data.pause;
  $("stop").title = data.stop || "";
  $("stop").setAttribute("aria-label", data.stop || "");
  $("more").hidden = !data.details;
  if (data.answers) answers(data.answers);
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
      ipcRenderer.send("scend:review", false);
      return;
    }
  }
  // The main process sizes the window to the card before showing it.
  ipcRenderer.send("scend:painted", natural());
  for (const id of ["allow", "cancel"])
    $(id).onclick = (event) => {
      if (!event.isTrusted) return;
      const answer = id === "allow" ? true : data.pause ? "stop" : false;
      ipcRenderer.send("scend:review", answer);
    };
  $("stop").onclick = (event) => {
    if (event.isTrusted) ipcRenderer.send("scend:review", "stop");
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
  document.body.classList.toggle("instant", instant === true);
  $("card").classList.remove("anim");
  place(from, radius);
  document.body.classList.add("shown");
  await frame();
  await frame();
  ipcRenderer.send("review:opened");
});
ipcRenderer.on("morph", async () => {
  await frame();
  $("card").classList.add("opening");
  place(whole(), RADIUS);
  document.body.classList.add("words");
});
ipcRenderer.on("settled", () => {
  const card = $("card");
  card.classList.remove("opening");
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
  card.classList.remove("anim", "opening");
  document.body.classList.remove("settled", "words");
  // From the card's current place back to the pill.
  place({ x: 0, y: top, width: innerWidth, height: card.offsetHeight }, RADIUS);
  await frame();
  card.classList.add("closing");
  place(to, radius);
});
