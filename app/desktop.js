const $ = (id) => document.getElementById(id);
for (const [name, layer] of Object.entries(smallTide))
  for (const el of document.querySelectorAll(".tide ." + name))
    el.setAttribute("d", layer.d);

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
  for (const name of ["home", "overview", "settings"])
    $(name).hidden = name !== id;
  $("navHome").setAttribute("aria-current", String(id === "home"));
  $("navSettings").setAttribute("aria-current", String(id !== "home"));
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
  $("homeModel").textContent = $("modelSummary").textContent = model;
  $("homeReview").textContent = $("approvalSummary").textContent = level;
  // Voice sends the screen as Live video or as screenshots. The bar keeps
  // only its state word, so this is where the mode is shown.
  const mode = screenMode(prefs);
  $("homeScreen").hidden = $("screenSep").hidden = !prefs.configured;
  $("homeScreen").textContent = tr(mode);
  $("homeScreen").title = tr(
    mode === "Live screen"
      ? "About 1 screenshot a second"
      : "Screenshots when needed",
  );
  $("voiceSummary").textContent = tr(
    !prefs.configured
      ? "Text only"
      : (prefs.provider === "chatgpt" && prefs.localVoice) ||
          ["ollama", "studio", ...gatewayProviders].includes(prefs.provider)
        ? "Local Whisper"
        : "Voice",
  );
  $("keys").textContent = $("shortcutSummary").textContent =
    prefs.shortcut.replaceAll(" + ", " ");
  $("appearanceSummary").textContent = tr(
    prefs.theme === "light" ? "Light" : "Dark",
  );
}
function renderTasks(entries, result) {
  // The journal holds action names and timings only. Never show typed
  // values, raw prompts, or control text in the session list.
  const rows = entries.map((entry) => {
    const row = document.createElement("div"),
      name = document.createElement("span"),
      meta = document.createElement("small");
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
    name.textContent =
      tr(title) +
      " · " +
      tr(
        names[entry.provider] ||
          (entry.provider === "local" ? "Built-in commands" : entry.provider),
      );
    const state = entry.status === "Finished" ? "Done" : entry.status;
    meta.textContent =
      tr(state) +
      (entry.elapsed == null
        ? ""
        : " · " +
          tr("{count} s", { count: Math.round(entry.elapsed / 100) / 10 }));
    row.className = "taskRow";
    row.classList.toggle("complete", state === "Done");
    row.append(name, meta);
    return row;
  });
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.textContent = tr("Nothing yet.");
    rows.push(empty);
  }
  const reply = $("answer");
  showReply(result, false);
  rows.splice(1, 0, reply);
  $("tasks").replaceChildren(...rows);
}
let latest = 0,
  previousReply = "";
function showReply(result, streaming = false) {
  const reply = $("answer");
  reply.hidden = !result || result === tr("Done");
  const text = reply.hidden ? "" : result;
  const continuing = !!previousReply && text.startsWith(previousReply);
  const focused = continuing && reply.contains(document.activeElement);
  reply.setAttribute("aria-busy", String(streaming));
  if (text !== previousReply) renderReply(reply, text, continuing);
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
  renderTasks(entries, result);
  $("answer").setAttribute("aria-busy", String(streaming));
}
$("answer").onclick = (e) => {
  const link = e.target.closest("a");
  if (!link) return;
  e.preventDefault();
  if (e.isTrusted) scend.invoke("replyLink", link.href).catch(fail);
};
function overview() {
  closeSettings();
  summaries();
  view("overview");
}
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
$("navSettings").onclick = overview;
$("homeModel").onclick = () => openSettings(null, false, "Model").catch(fail);
$("homeReview").onclick = () => openSettings(null, false, "Access").catch(fail);
for (const button of $("categories").children) {
  button.onclick = async () => {
    try {
      await openSettings(null, false, button.dataset.page);
      if (button.dataset.focus) {
        const target = $(button.dataset.focus);
        const group = target.closest("details");
        if (group) group.open = true;
        target.scrollIntoView({ block: "center" });
        target.focus();
      }
    } catch (e) {
      fail(e);
    }
  };
}
document.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.ctrlKey && e.key.toLowerCase() === "q") scend.send("quit");
  if (e.key === "Escape") {
    if (setupActive()) {
      if (!$("setupBack").hidden) $("setupBack").click();
    } else if (!$("settings").hidden) overview();
    else if (!$("overview").hidden) home();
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
  if (target === "settings") overview();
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
    $("reviewMode").value = data;
    $("autoHint").hidden = data !== "auto";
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
