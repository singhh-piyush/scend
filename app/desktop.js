const $ = (id) => document.getElementById(id);
for (const [name, layer] of Object.entries(smallTide))
  for (const path of document.querySelectorAll(".tide ." + name))
    path.setAttribute("d", layer.d);
// Home's water: long, tall swells. Each layer repeats every `period`, so the
// compositor can slide it by exactly one period and loop without a seam.
$("sea").append(
  ...homeSwells().map(({ d, width, height, period, ms, back }) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", d);
    svg.append(path);
    svg.setAttribute("viewBox", [-period, 0, width, height].join(" "));
    svg.style.cssText = `left:${-period}px;width:${width}px;height:${height}px;--period:${period}px;animation-duration:${ms}ms;animation-direction:${back ? "reverse" : "normal"}`;
    return svg;
  }),
);

function notice(text = "") {
  $("homeNotice").hidden = !text;
  $("homeNotice").textContent = text;
}
function fail(error) {
  const text = tr(message(error));
  if (!$("settings").hidden) warning(text);
  else notice(text);
}
function view(id) {
  $("shell").hidden = false;
  for (const name of ["home", "settings"]) $(name).hidden = name !== id;
  $("pane").classList.toggle("water", id === "home");
  here(id === "home" ? "navHome" : null);
}
// The sidebar entry for the screen that is showing.
function here(id) {
  for (const button of $("navigation").querySelectorAll("button"))
    button.setAttribute("aria-current", String(button.id === id));
}
// The levels that act without asking, and what each does.
const levelHints = {
  auto: "Scend clicks, types, sends, pays and deletes without asking. It asks before terminal commands and before it leaves the task’s apps.",
  autopilot:
    "Scend does the whole task without asking, and asks you no questions. It waits 4 seconds before it pays, sends or deletes, so Esc can stop it. Only terminal commands ask.",
};
function summaries() {
  const model = prefs.configured
    ? prefs.models[prefs.provider] || tr(names[prefs.provider])
    : tr("No model connected");
  const level = tr(
    {
      everything: "Ask for everything",
      risky: "Ask for risky actions",
      auto: "Ask when it matters",
      autopilot: "Autopilot",
    }[prefs.reviewMode],
  );
  $("homeKeys").replaceChildren(
    ...(prefs.shortcut || "").split(" + ").map((key) => {
      const kbd = document.createElement("kbd");
      kbd.textContent = key;
      return kbd;
    }),
  );
  iconText($("homeModel"), "cloud", model);
  $("homeModel").dataset.tip = tr("Change the model.");
  iconText(
    $("homeReview"),
    { everything: "ask", risky: "shield" }[prefs.reviewMode] || "risk",
    level,
  );
  $("homeReview").dataset.tip = tr(
    levelHints[prefs.reviewMode] || "Change when Scend asks.",
  );
  $("shell").classList.toggle("auto", prefs.reviewMode in levelHints);
  // Voice sends the screen as Live video or as screenshots. The bar keeps
  // only its state word, so this is where the mode is shown.
  const mode = screenMode(prefs);
  $("homeScreen").hidden = !prefs.configured;
  iconText($("homeScreen"), "eye", tr(mode));
  $("homeScreen").dataset.tip = tr(
    mode === "Live screen"
      ? "About 1 screenshot a second"
      : "Screenshots when needed",
  );
}
const actionNames = {
  click: "Click",
  double_click: "Click",
  right_click: "Click",
  type: "Type",
  type_text: "Type",
  press: "Press",
  scroll: "Scroll",
  drag: "Drag",
  open: "Open",
  launch: "Open",
  launch_app: "Open",
  visit: "Open",
  label: "Label",
  line: "Drawing",
  box: "Drawing",
  annotate: "Drawing",
  copy_region: "Screenshot",
};
function actionName(action) {
  if (Object.hasOwn(actionNames, action)) return tr(actionNames[action]);
  const words = action.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
const seconds = (ms) =>
  tr("{count} s", { count: Math.max(1, Math.round(ms / 100)) / 10 });
// Today, Yesterday, or the date.
function dayName(at) {
  const day = (date) => new Date(date).setHours(0, 0, 0, 0);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day(at) === day(Date.now())) return tr("Today");
  if (day(at) === day(yesterday)) return tr("Yesterday");
  return new Date(at).toLocaleDateString(document.documentElement.lang, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}
function element(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
// Built-in commands log no request, as it can hold typed text. Their first
// action names them.
function taskName({ request, steps }) {
  return request || (steps.length ? actionName(steps[0].action) : tr("Task"));
}
// One finished task: its request, and its steps once opened.
function taskItem(task) {
  const item = element("details", "task"),
    row = element("summary", "taskRow"),
    name = element("b", "", taskName(task)),
    // Statuses read "Stopped · Provider". The row keeps the first word.
    [outcome] = task.status.split(" · "),
    done = task.status === "Finished";
  item.dataset.id = task.id;
  name.dir = "auto";
  const mark = icon(done ? "ready" : "problem");
  if (done) mark.classList.add("good");
  else if (task.status === "Check result") mark.classList.add("warn");
  else if (task.status.includes(" · ")) mark.classList.add("bad");
  row.append(
    mark,
    name,
    element(
      "time",
      "",
      done && task.elapsed != null ? seconds(task.elapsed) : tr(outcome),
    ),
  );
  item.append(row);
  item.ontoggle = () => {
    if (!item.open || item.querySelector(".steps")) return;
    const steps = element("ol", "steps");
    for (const step of task.steps) {
      const line = element("li", "", actionName(step.action));
      const skipped = ["Skipped", "Preview"].includes(step.state);
      line.append(
        element(
          "small",
          "",
          skipped
            ? tr(step.state)
            : step.duration != null
              ? seconds(step.duration)
              : "",
        ),
      );
      steps.append(line);
    }
    const facts = [
      new Date(task.at).toLocaleTimeString(document.documentElement.lang, {
        hour: "2-digit",
        minute: "2-digit",
      }),
      !done && tr(task.status),
      task.elapsed != null && seconds(task.elapsed),
      task.usd != null && "$" + task.usd.toFixed(3),
    ];
    row.after(
      steps,
      ...(task.hint ? [element("p", "hint", tr(task.hint))] : []),
      element("p", "facts", facts.filter(Boolean).join(" · ")),
    );
  };
  return item;
}
let listed = "";
function renderTasks(tasks) {
  // The day is part of it, so Today becomes Yesterday after midnight.
  const key = [new Date().toDateString(), ...tasks.map((t) => t.id)].join();
  if (key === listed) return;
  listed = key;
  // Keep open tasks open, and the answer in the page.
  const kept = new Map(
    [...$("tasks").querySelectorAll(".task")].map((item) => [
      item.dataset.id,
      item,
    ]),
  );
  $("recent").append($("answer"));
  const nodes = [];
  let day;
  for (const task of tasks) {
    const name = dayName(task.at);
    if (name !== day) nodes.push(element("h2", "day", (day = name)));
    nodes.push(kept.get(task.id) || taskItem(task));
  }
  $("tasks").replaceChildren(...nodes);
}
// The answer isn't in the log. It belongs to the task that is running, or
// else to the newest one, until Scend quits.
function placeAnswer() {
  const host = $("running").hidden
    ? $("tasks").querySelector(".task") || $("recent")
    : $("running");
  if ($("answer").parentElement !== host) host.append($("answer"));
}
function openLatest() {
  const item = $("tasks").querySelector(".task");
  if (item) item.open = true;
  $("recent").scrollTop = 0;
}
let latest = 0,
  previousReply = "",
  // The last answer was drawn while it still streamed.
  settled = false;
function showReply(result, streaming = false) {
  const reply = $("answer");
  reply.hidden = !result || result === tr("Done");
  const text = reply.hidden ? "" : result;
  const continuing = !!previousReply && text.startsWith(previousReply);
  const focused = continuing && reply.contains(document.activeElement);
  reply.setAttribute("aria-busy", String(streaming));
  // Draw the finished answer once more: while it streamed, markers that
  // weren't closed yet were settled.
  if (text !== previousReply || (settled && !streaming))
    renderReply(reply, text, continuing, streaming);
  settled = streaming;
  if (focused && !reply.contains(document.activeElement))
    reply.focus({ preventScroll: true });
  previousReply = text;
}
function showStep(step) {
  $("currentStep").textContent = step
    ? [tr("Step {n}", { n: step.index }), step.label]
        .filter(Boolean)
        .join(" · ")
    : "";
  $("currentTask").hidden = !step && $("editTask").hidden;
}
$("editTask").onclick = () => scend.send("revise");
async function listTasks() {
  const id = ++latest;
  const { tasks, running, working, result, step, editable, streaming } =
    await scend.invoke("activity", "home");
  if (id !== latest) return;
  $("homeTitle").textContent = tr(
    running ? "Scend is working" : "Scend is ready",
  );
  $("launchText").textContent = tr(working ? "Show Scend" : "Launch Scend");
  $("running").hidden = !running;
  $("runningName").textContent = running?.request || tr("Task");
  $("editTask").hidden = !editable;
  showStep(step);
  $("noTasks").hidden = !!(tasks.length || running);
  renderTasks(tasks);
  placeAnswer();
  showReply(result, streaming);
}
$("answer").onclick = (e) => {
  const link = e.target.closest("a");
  if (!link) return;
  e.preventDefault();
  if (e.isTrusted) scend.invoke("replyLink", link.href).catch(fail);
};
function home() {
  sentForModel = false;
  closeSettings();
  summaries();
  view("home");
  const listed = listTasks().catch(fail);
  focusLaunch();
  return listed;
}
// Enter launches at once. The ring waits until the person uses Tab.
function focusLaunch() {
  $("launch").focus({ preventScroll: true, focusVisible: false });
}
$("launch").onclick = async () => {
  if ($("launch").disabled) return;
  $("launch").disabled = true;
  notice();
  try {
    await scend.invoke("launch");
  } catch (error) {
    fail(error);
  } finally {
    $("launch").disabled = false;
  }
};
$("navHome").onclick = home;
$("homeModel").onclick = () => goTo("Model");
$("homeReview").onclick = () => goTo("Access");
document.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.ctrlKey && e.key.toLowerCase() === "q") scend.send("quit");
  // Escape in an open menu only closes the menu.
  if (e.key === "Escape" && !document.querySelector("select:open")) {
    if (setupActive()) {
      if (!$("setupBack").hidden) $("setupBack").click();
    } else if (!$("settings").hidden) home();
  }
};
// The bar opened the connection page, because a request needs a model.
let sentForModel = false;
async function navigate({ view: target }) {
  if (setupActive()) return;
  if (target === "resume" && !$("shell").hidden) {
    if (!$("home").hidden) {
      await listTasks();
      focusLaunch();
    }
    return;
  }
  if (prefs.setupStep !== null || !prefs.onboarded) return openSettings(prefs);
  if (target === "settings") await openSettings(null, false, lastPage);
  else if (target === "Model" || target === "Access") {
    await openSettings(null, false, target);
    sentForModel = target === "Model";
  } else {
    await home();
    // The bar opens Home for the whole of a long answer.
    if (target === "home") openLatest();
  }
}
// Keep the logo's two wave phases continuous while the task state
// changes. Reduced motion disables the animations in tokens.css.
const tideState = { busy: false, review: false, paused: false };
function updateTide(name, value) {
  if (name === "reset")
    Object.assign(tideState, { busy: false, review: false, paused: false });
  else tideState[name] = !!value;
  const speed =
    tideState.review || tideState.paused ? 0.35 : tideState.busy ? 1.8 : 1;
  for (const animation of $("titlebar").getAnimations({ subtree: true }))
    animation.updatePlaybackRate(speed);
}
scend.on((name, data) => {
  if (Object.hasOwn(tideState, name) || name === "reset")
    updateTide(name, data);
  if (name === "view") navigate(data).catch(fail);
  if (name === "previewReply" && !$("home").hidden) showReply(data, true);
  if (name === "progress") showStep(data);
  if (
    ["tasks", "busy", "editable", "review", "reset"].includes(name) &&
    !$("home").hidden
  )
    listTasks().catch(fail);
  if (name === "whisperProgress") whisperProgress(data);
  if (name === "phononProgress") phononProgress(data);
  if (name === "updateProgress") {
    $("checkUpdates").disabled = !!data;
    $("updateStatus").textContent = data || tr("Updates from GitHub");
  }
  if (name === "approvals") {
    prefs.reviewMode = data;
    showOptions();
    summaries();
  }
  if (name === "model") {
    prefs.models[prefs.provider] = data;
    summaries();
  }
  if (name === "scope" && !$("settings").hidden) refreshActivity();
});
window.addEventListener("DOMContentLoaded", async () => {
  prefs = await scend.invoke("settings");
  setUiLanguage(prefs.locale);
  await document.fonts.ready;
  await navigate({ view: "resume" });
  scend.send("desktopReady");
});
