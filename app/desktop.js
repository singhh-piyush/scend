const $ = (id) => document.getElementById(id);
for (const [name, layer] of Object.entries(smallTide))
  document.querySelector(".tide ." + name).setAttribute("d", layer.d);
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
function summaries() {
  const model = prefs.configured
    ? prefs.models[prefs.provider] || tr(names[prefs.provider])
    : tr("No model connected");
  const level = tr(
    {
      everything: "Ask for everything",
      risky: "Ask for risky actions",
      auto: "Auto mode",
    }[prefs.reviewMode],
  );
  iconText($("homeModel"), "cloud", model);
  $("homeModel").dataset.tip = tr("Change the model.");
  iconText(
    $("homeReview"),
    { everything: "ask", risky: "shield", auto: "risk" }[prefs.reviewMode],
    level,
  );
  $("homeReview").dataset.tip = tr(
    prefs.reviewMode === "auto"
      ? "Auto mode: Scend clicks, types and sends without asking."
      : "Change when Scend asks.",
  );
  $("shell").classList.toggle("auto", prefs.reviewMode === "auto");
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
function renderTasks(entries, result, streaming = false) {
  // The journal holds action names and timings only. Never show typed
  // values, raw prompts, or control text in the session list.
  const rows = entries.slice(0, 4).map((entry) => {
    const row = document.createElement("div"),
      name = document.createElement("span"),
      by = document.createElement("small"),
      meta = document.createElement("time");
    const step = entry.steps[0]?.action;
    const title =
      {
        click: "Click",
        type: "Typing",
        scroll: "Scroll",
        label: "Label",
        open: "Open",
        launch: "Open",
        copy_region: "Screenshot",
        press: "Press",
        line: "Drawing",
        box: "Drawing",
      }[step] || "Task";
    name.textContent = tr(title);
    by.textContent = tr(
      names[entry.provider] ||
        (entry.provider === "local" ? "Built-in commands" : entry.provider),
    );
    // A finished task needs no word. Anything else says how it ended.
    const complete = entry.status === "Finished";
    meta.textContent = [
      !complete && tr(entry.status),
      entry.elapsed != null &&
        tr("{count} s", { count: Math.round(entry.elapsed / 100) / 10 }),
    ]
      .filter(Boolean)
      .join(" · ");
    row.className = "taskRow";
    row.classList.toggle("complete", complete);
    const kind = {
      click: "click",
      type: "keyboard",
      press: "keyboard",
      scroll: "scroll",
      label: "label",
      open: "window",
      launch: "window",
      copy_region: "picture",
      line: "draw",
      box: "draw",
    }[step];
    row.append(icon(kind || "steps"), name, by, meta);
    return row;
  });
  $("tasks").replaceChildren(...rows);
  const shown = previousReply;
  showReply(result, streaming);
  // Start a new answer at its first line, however long it is.
  if (previousReply && previousReply !== shown)
    $("answer").scrollIntoView({ block: "nearest" });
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
  const { entries, result, step, editable, streaming } = await scend.invoke(
    "activity",
    "home",
  );
  if (id !== latest) return;
  $("editTask").hidden = !editable;
  showStep(step);
  renderTasks(entries, result, streaming);
  $("answer").setAttribute("aria-busy", String(streaming));
}
$("answer").onclick = (e) => {
  const link = e.target.closest("a");
  if (!link) return;
  e.preventDefault();
  if (e.isTrusted) scend.invoke("replyLink", link.href).catch(fail);
};
function home() {
  closeSettings();
  summaries();
  view("home");
  listTasks().catch(fail);
  $("task").focus();
}
function updateSubmit() {
  const text = !!$("task").value.trim();
  $("micIcon").hidden = text;
  $("sendIcon").hidden = !text;
  $("submitTask").setAttribute("aria-label", tr(text ? "Run task" : "Speak"));
  $("submitTask").dataset.tip = tr(
    text ? "Or press Enter." : "Talk instead of typing.",
  );
}
$("task").oninput = updateSubmit;
$("ask").onsubmit = async (e) => {
  e.preventDefault();
  if ($("submitTask").disabled) return;
  $("submitTask").disabled = true;
  notice();
  try {
    const request = $("task").value;
    if (
      (await scend.invoke("startTask", request)) &&
      !$("home").hidden &&
      $("task").value === request
    ) {
      $("task").value = "";
      updateSubmit();
    }
  } catch (error) {
    fail(error);
  } finally {
    $("submitTask").disabled = false;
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
async function navigate({ view: target, draft }) {
  if (draft !== undefined) {
    $("task").value = draft;
    updateSubmit();
  }
  if (setupActive()) return;
  if (target === "resume" && !$("shell").hidden) {
    if (!$("home").hidden) {
      await listTasks();
      $("task").focus();
    }
    return;
  }
  if (prefs.setupStep !== null || !prefs.onboarded) return openSettings(prefs);
  if (target === "settings") await openSettings(null, false, lastPage);
  else if (target === "Model" || target === "Access")
    await openSettings(null, false, target);
  else home();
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
