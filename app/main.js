const { createAgent } = require("./agent");
const timing = require("./step-timing");
const { modelFetch } = require("./model-fetch");
const { TaskLog } = require("./task-log");
const { SessionMemory, memoryCommand } = require("./session-memory");
const { unclaim } = require("./approval-claims");
const { TaskStore, resumeRequest } = require("./persistence");
const { limits } = require("./limits");
const { performance } = require("node:perf_hooks");
const {
  app,
  BrowserWindow,
  globalShortcut,
  dialog,
  Notification,
  ipcMain,
  screen,
  powerMonitor,
  desktopCapturer,
  utilityProcess,
  session,
  systemPreferences,
  safeStorage,
  clipboard,
  ClipboardItem,
  nativeImage,
  shell,
  Menu,
  Tray,
  nativeTheme,
} = require("electron");
const { themes, themeName, applyTheme } = require("./theme");
// The request must survive failed session detection. Exit before registering
// provider handlers or loading saved auto-listen preferences on any fallback.
const waylandOnly = process.env.SCEND_WAYLAND_LOCAL === "1";
const linux = process.platform === "linux";
if (!linux && process.platform !== "win32") return app.exit(1);
const driver = linux ? require("./linux").linux() : require("./native");
const { wayland } = driver;
if (waylandOnly && !wayland) {
  console.error("SCEND_WAYLAND_LOCAL requires a niri or Sway Wayland session.");
  return app.exit(1);
}

const fs = require("node:fs");
const path = require("node:path");
const { Cua, cursorTheme } = require("./cua");
const { cursorAccent } = require("./cursor-theme");
const { ClickRipple } = require("./click-ripple");
const { Ears, Hearing, listening, pauses, sensitivities } = require("./speech");
const { HoldToTalk } = require("./hold-to-talk");
const {
  Whisper,
  supported: whisperSupported,
  models: whisperModels,
} = require("./whisper-install");
const { Parakeet } = require("./parakeet");
const {
  nativeStep,
  PaintStroke,
  isPaint,
  launch,
  modelTool,
  guide,
  elementFrame,
} = require("./cua-actions");
const {
  line,
  paced,
  forGoodNote,
  isEnter,
  stoppedNote,
  elsewhere,
  elsewhereNote,
} = require("./typing");
const { setTimeout: delay } = require("node:timers/promises");
const {
  languageCatalog,
  languageCode,
  languageInstructions,
  speechLanguage,
} = require("./languages");
const { LocalCommands, folders, validate, spoken } = require("./commands");
const { openWebsite, webCommand } = require("./websites");

const reader = require("./reader");
const {
  Phonon,
  speaks: phononSpeaks,
  voiceFor: phononVoice,
  voices: phononVoices,
} = require("./phonon");
const { gatewayModels } = require("./vercel");
const { deepseekModels } = require("./deepseek");
const {
  ready,
  discover,
  transcribe,
  localSetup,
  endpoint,
  WhisperUnavailable,
} = require("./local-services");
const { Server } = require("./codex");
const { catalog } = require("./openrouter");
const { trustedRouterModels } = require("./trustedrouter");
const {
  takeProviderEnvironment,
  availableKey,
  modelSettings,
  credentials,
  readKey,
  saveConfig,
  saveOptions,
  codexModels,
  liveModels,
  replyVoices,
  replyVoice,
  defaults,
} = require("./providers");
const { Updates } = require("./updates");
const { permissions } = require("./permissions");
const { frame, barFrame, draggedPill, review } = require("./bar-bounds");
const {
  Narration,
  lumaGrid,
  clean,
  tone,
  brief,
  readingTime,
  REPLY,
} = require("./narrate");
const quiet = require("./quiet");
const { Drawing, legacy } = require("./drawing");
const { CleanShot } = require("./clean-shot");
const { clickRect, strokeRect } = require("./click-patch");
const { composite } = require("./annotate");
const {
  questionLevel,
  answerText,
  answered,
  declined: unanswered,
  MOST,
} = require("./question");
const { BarHit, hitMethod, runsOnX11 } = require("./bar-hit");
const { EventEmitter, once } = require("node:events");
const {
  Visibility,
  Shield,
  watchActiveWindow,
  keepAboveApps,
  keepRaising,
} = require("./visibility");
const { Guard, needsReview } = require("./controls/guard");
const {
  availableLevel,
  offeredLevel,
  approvalLevel,
  levelNames,
  unasked,
  asks: approvalAsks,
  cuaRunsCommand,
  pressed,
  stepLabel,
  reads: readTool,
} = require("./approvals");
const { pillStep } = require("./pill-step");
const { Numbers, numberCommand } = require("./controls/numbers");
const { platformAccess } = require("./controls/platform");
const { pointTarget } = require("./controls/map");
const {
  TaskApps,
  systemShortcut,
  launchShortcut,
  taskbarApp,
  closeShortcut,
  isShell,
  noWindow,
  appName,
  shortcutName,
} = require("./controls/scope");
const front = require("./controls/front");
const { HandBack } = require("./hand-back");
const targets = require("./controls/target");
const { mayContinue } = require("./controls/new-window");
const { launched } = require("./controls/early-launch");
const { closeLabelWorker, readScreen } = require("./pointing");
const { watchDisplays } = require("./display-events");
const { Screens, holds, validChoice } = require("./screens");
const { sourceFor, displayHandler } = require("./screen-share");
const { isWorkflow, workflow } = require("./workflows");
const {
  approve,
  ask: askCard,
  patchMatches,
  strokeDrawn,
  screenChanged,
  reviewing,
  reviewCount,
  settled: reviewSettled,
} = require("./controls/review");

const { portalDisplay, portalSource } = require("./gnome");
const { Login, LOGIN_FLAG } = require("./login");
const {
  pointerMode,
  usesPointer,
  movedDuringAction,
  watchMovement,
  releaseBar,
  releaseReason,
  barFocused,
  InputPause,
  guardInput,
  pauseReason: inputPauseReason,
} = require("./input-guard");
const { language, translate } = require("./i18n");
let locale = "en";
const tr = (text, values) => translate(locale, text, values);
let visibility;
const provider = () =>
  config.provider || availableKey(config, providerEnv) || "chatgpt";
// A custom connection is another service when its address changes.
const serviceOf = (name) =>
  name === "custom" ? "custom " + config.customBaseUrl : name;
let auth;
async function account(login) {
  auth?.close("Sign-in cancelled.");
  const client = (auth = new Server());
  try {
    const list = async () =>
      codexModels((await client.request("model/list")).data);
    if (await client.account()) return await list();
    if (!login) return [];
    const { authUrl, loginId } = await client.request("account/login/start", {
      type: "chatgpt",
    });
    const url = new URL(authUrl);
    if (url.origin !== "https://auth.openai.com")
      throw Error("Unexpected sign-in location.");
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Sign-in timed out. Try again.")),
        180000,
      );
      client.onError = (message) => {
        clearTimeout(timer);
        reject(Error(message));
      };
      client.onEvent = ({ method, params }) => {
        if (method !== "account/login/completed" || params.loginId !== loginId)
          return;
        clearTimeout(timer);
        if (params.success) resolve(true);
        else reject(Error("Sign-in was cancelled."));
      };
      shell.openExternal(authUrl).catch((e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    return await list();
  } finally {
    client.close();
    if (auth === client) auth = null;
  }
}
const localOnlyMessage = "Try scroll, screenshot, open or label.";
const onboarding = require("./onboarding");
const desktop = require("./desktop-window").desktopWindow(() =>
  themeName(config.theme),
);
// The normal app can gain focus independently of the bar. A task
// must pause before dispatching input into Home or a settings field.
function pauseReason(...args) {
  return homeInFront()
    ? "Paused · Switch to the right window and try again."
    : inputPauseReason(...args);
}
// Electron's flag can stay set after Home has lost the foreground, as the
// bar's can (barFocused in input-guard.js).
function homeInFront() {
  if (!desktop.focused()) return false;
  const active = desktop.handle() && driver.active?.();
  return !active || active === desktop.handle();
}
// Windows only (hand-back.js).
const handBack =
  process.platform === "win32"
    ? new HandBack({
        driver,
        scend: (handle) =>
          handle === desktop.handle() ||
          (!!bar &&
            !bar.isDestroyed() &&
            handle === bar.getNativeWindowHandle().readBigUInt64LE()),
        last: () => previous,
      })
    : null;
// For a task that is about to look at the screen or wait for the model. Not
// for one that is about to send an input: that one was meant for the window
// that closed, so it needs a new look first.
function leaveScend() {
  if (!targetWindow && !reviewing()) handBack?.give();
}
function setupHandler(name, fn) {
  if (!waylandOnly)
    ipcMain.handle(name, (event, ...args) => {
      const barHelp =
        (name === "localGuide" || name === "checkWhisper") && fromBar(event);
      if (!desktop.owns(event) && !barHelp) throw Error("Invalid sender");
      return fn(event, ...args);
    });
}
setupHandler("account", (_, login) => account(login));
const shortcuts = new LocalCommands();
// "Clear the drawings" means Scend's own only while there are any.
shortcuts.drawn = () => drawing.size > 0;
// Keep overlay bounds and input transparency under XWayland. Hyprland handles
// actual input and capture, including native Wayland clients.
// GNOME does the same through its desktop portal.
const compositor = Boolean(driver.hypr || driver.gnome);
// Relaunch once, before taking the instance lock or consuming provider keys.
const relaunch =
  linux && require("./linux-startup").needsX11(process.env, process.argv);
const providerEnv = relaunch ? {} : takeProviderEnvironment(process.env);
const mcpMode = process.argv[app.isPackaged ? 1 : 2] === "mcp";
let mcpStopped;
let bar,
  overlay,
  tray,
  live,
  voice = false,
  busy = false,
  epoch = 0,
  previous,
  escapeTime = 0,
  escapeTimer,
  idleTimer,
  clearMarks,
  stopActiveWatch;
const cua = new Cua(
  app.isPackaged
    ? path.join(process.resourcesPath, "cua")
    : path.join(__dirname, "../vendor", process.platform + "-" + process.arch),
  app.isPackaged
    ? path.join(process.resourcesPath, "cua/notices/scend.cua-theme")
    : path.join(__dirname, "../packaging/cua/scend.cua-theme"),
  () => config,
);
const studio = require("./studio-main")(
  cua,
  () => busy || voice || reviewing(),
);
setupHandler("studio", (event) => {
  if (targetWindow)
    throw Error("Exit background mode before using manual tools.");
  if (simulation) throw Error("Exit simulation before using manual tools.");
  studio.open();
});
let config = {},
  configPath,
  shortcut,
  barReady = false,
  startedAtLogin = false,
  trayBusy = false,
  trayProgress = "";
const progressLabels = {
  __proto__: null,
  "Connecting to ChatGPT…": "Connecting to ChatGPT…",
  "Reconnecting to ChatGPT…": "Reconnecting to ChatGPT…",
  "Looking…": "Reading the screen…",
  "Thinking…": "Waiting for the model…",
  "Thinking locally…": "Waiting for the model…",
  "Checking…": "Checking the result…",
};
// What the microphone hears (speech.js), and whether the pill shows it.
let ears = null,
  hearing = null,
  heard = false,
  // Set while the shortcut is held to talk, and until that turn ends.
  talk = null;
let barGeneration = 0,
  currentStep = null;
const ui = (name, data) => {
  if (name === "focus" || (name === "busy" && data) || name === "startMic")
    barGeneration++;
  if (name === "progress") currentStep = data;
  if (name === "busy") narrateInput(!data);
  if (name === "busy" && data) {
    narrated = false;
    for (const text of texts.values()) text.begin();
    drawing.begin();
    warmPhonon();
  }
  // A card opens where the last answer hangs.
  if (["review", "paused"].includes(name) && data) lastAnswerGoes();
  if (name === "previewReply") homeResult = data;
  if (
    [
      "progress",
      "previewReply",
      "editable",
      "updateProgress",
      "whisperProgress",
      "phononProgress",
      "approvals",
      "scope",
      "model",
      "busy",
      "reset",
      "review",
      "paused",
    ].includes(name)
  )
    desktop.send(name, data);
  if (name !== "previewReply" && bar && !bar.isDestroyed())
    bar.webContents.send("ui", name, data, barGeneration);
  // Both renderer messages stop the shared display stream.
  if (name === "release" || name === "reset")
    visibility?.endCapture(config.captureBar === true);
  if (name === "release" || name === "reset") shield.settle();
  if (name === "busy") trayBusy = Boolean(data);
  // The agent cursor stays up while a task runs (cua.js).
  if (name === "busy" || name === "reset")
    cua?.hold?.(name === "busy" && Boolean(data))?.catch(() => {});
  if (name === "busy" || name === "reset")
    readyClickPatch(name === "busy" && Boolean(data));
  if (name === "status") trayProgress = progressLabels[data] || "";
  if (name === "previewReply") trayProgress = "Responding…";
  if (name === "reset" || (name === "busy" && !data)) {
    trayProgress = "";
    if (name === "reset") trayBusy = false;
  }
  if (["busy", "reset", "review", "status", "previewReply"].includes(name))
    refreshTray();
};
const {
  beforeInput,
  heldReason,
  describeInput,
  Journal,
  stopReason,
  Recovery,
  clearlyWorked,
  preview,
  revise,
  voiceRevision,
  sameForeground,
  toolName,
} = require("./tasks");
const journal = new Journal();
// Local task logs (task-log.js). Written when a task ends; never sent.
let taskLog;
const logs = () =>
  (taskLog ??= new TaskLog(path.join(app.getPath("userData"), "task-logs")));
// This session's last model tasks, for "continue", "do that again" and
// "undo that" (session-memory.js). In memory only: gone when Scend quits.
const memory = new SessionMemory();
// Write-ahead log and snapshot of the running task (persistence.js). On disk,
// so "continue" still works after a restart.
let taskStateStore, pendingResume;
function taskStore() {
  return (taskStateStore ??= new TaskStore(
    path.join(app.getPath("userData"), "task-state"),
  ));
}
// "continue" resumes the newest unfinished task from its snapshot, in
// preference to session memory. The agent takes the snapshot once.
function resumeSnapshot(text) {
  if (memoryCommand(text) !== "continue") return null;
  const snapshot = taskStore().resumable();
  if (!snapshot) return null;
  const request = resumeRequest(snapshot, taskStore().unknown(snapshot.id));
  pendingResume = { snapshot, request };
  return { original: snapshot.goal, request };
}
let lastAnswer = "";
// Only Home can request the latest output. It never enters the journal.
let homeResult = "";
let benchRun = null;
journal.onEnd = (task) => {
  desktop.send("tasks");
  try {
    logs().write(task, {
      request: resumedGoal || goal,
      model: modelSettings(config, providerEnv)[task.provider] || null,
      version: app.getVersion(),
      os: process.platform + " " + require("node:os").release(),
    });
  } catch (error) {
    console.error("Task log not written:", error.message);
  }
  if (!["local", "mcp"].includes(task.provider) && !task.simulation)
    memory.record({
      request: resumedGoal || goal,
      status: task.status,
      steps: task.steps,
      answer: lastAnswer,
      provider: serviceOf(task.provider),
    });
  lastAnswer = "";
  benchRun?.emit("task", task);
};
const workspace = require("./workspace");
let targetWindow = null,
  picker = new Map(),
  pickerGeneration = 0,
  placeholder;
function scopedImage() {
  // Vision transports expect a JPEG even in window-only mode.
  return (placeholder ??=
    "data:image/jpeg;base64," +
    nativeImage
      .createFromPath(path.join(__dirname, "../assets/icon.png"))
      .resize({ width: 96 })
      .toJPEG(70)
      .toString("base64"));
}
function targetName() {
  return targetWindow?.app_name || "";
}
// The bar's own words for a step (pill-step.js), once the step really runs:
// one that waits for approval or is refused was never done.
function pillOf(entry, step, name) {
  if (!step || entry.state !== "Dispatching") return null;
  return pillStep(step, name, tr);
}
// The app each driver call was bound to when it was checked (target.js).
const boundTo = new WeakMap();
// The name of the app a step acts in, or "" if that isn't certain.
function actsIn(step) {
  try {
    let app;
    if (step.action === "cua") {
      if (readTool(toolName(step))) return "";
      app = boundTo.get(step);
    } else if (!["open", "visit", "launch"].includes(step.action))
      app = stepWindow(step, working().bounds)?.app;
    // The taskbar and the desktop aren't apps, and neither is Scend's bar.
    return !app || ["taskbar", "desktop"].includes(app.id) || ownMark(app).self
      ? ""
      : app.name || "";
  } catch {
    return "";
  }
}
// Home shows the current step in full.
const stepOf = new WeakMap();
function showStep(entry) {
  const step = stepOf.get(entry);
  if (journal.active.provider === "local" && !targetWindow) {
    ui("progress", {
      action: entry.action,
      index: journal.active.steps.length,
      pill: pillOf(entry, step, ""),
    });
    return;
  }
  const name = targetName() || (step ? actsIn(step) : "");
  ui("progress", {
    name,
    index: journal.active.steps.length,
    action: entry.action,
    label: step ? stepLabel(step, name, tr) : "",
    state: entry.state,
    pill: pillOf(entry, step, name),
  });
}
// Native tools, apps and websites ask by the approval level (approvals.js).
// Reading a window never asks.
function approvalNeeded(
  kind,
  { read = false, replay = false, command = false } = {},
) {
  if (read) return false;
  return approvalAsks(availableLevel(config.reviewMode), {
    kind,
    replay,
    command,
    external: journal.active?.provider === "mcp",
    recovery: recovery.attempts > 0,
  });
}
const autopilot = () => availableLevel(config.reviewMode) === "autopilot";
// Autopilot opens no card for a step that can't be undone. It says what comes
// next in the pill and waits, so Esc, Stop or the mouse can still prevent it.
const COUNTDOWN = 4;
const countdownWords = {
  pay: "Paying in {seconds} · Esc pauses",
  delete: "Deleting in {seconds} · Esc pauses",
  send: "Sending in {seconds} · Esc pauses",
  submit: "Confirming in {seconds} · Esc pauses",
  agree: "Allowing in {seconds} · Esc pauses",
  power: "Turning off in {seconds} · Esc pauses",
};
async function countdown(kind, { signal, check }) {
  for (let seconds = COUNTDOWN; seconds > 0; seconds--) {
    ui("progress", {
      action: "wait",
      index: journal.active?.steps.length,
      pill: { sign: "wait", text: tr(countdownWords[kind], { seconds }) },
    });
    await delay(1000, undefined, { signal });
    await check?.();
  }
}
// The same wait before a call of the driver's own tools.
async function pauseNative(info, options) {
  if (!autopilot() || info.read) return;
  const kind = info.pause?.((target) => toolWindow(target)?.app);
  if (kind) await countdown(kind, options);
}
// The apps each task may act in without asking (controls/scope.js).
const taskApps = new WeakMap();
const ownApp = path.basename(process.execPath).toLowerCase();
const ownMark = (app) =>
  app && (app.pid === process.pid || app.id?.toLowerCase() === ownApp)
    ? { ...app, self: true }
    : app;
function taskScope() {
  const task = journal.active;
  if (!task) return null;
  let scope = taskApps.get(task);
  if (!scope) {
    // The windows open now belong to the person (scope.js).
    scope = new TaskApps(goal, front.topWindows());
    scope.start(ownMark(front.frontApp()));
    taskApps.set(task, scope);
  }
  // A revision of the request can name other apps or windows.
  scope.setGoal(goal);
  return scope;
}
// The window an earlier launch of this name opened in this task, while it
// is still on screen: { hwnd, pid }. Windows only.
function launchedWindow(name) {
  if (process.platform !== "win32") return null;
  const hwnd = taskScope()?.launchedWindow(name);
  if (!hwnd || !front.topWindows()?.includes(hwnd)) return null;
  const pid = front.windowInfo(hwnd)?.app?.pid;
  return Number.isSafeInteger(pid) && pid > 0 ? { hwnd, pid } : null;
}
// Bring one window to the front, best effort: the model sees the screen
// either way. The pid comes from the driver's own window list, since a
// Store app's frame window belongs to a host process. Windows only.
async function raise(window_id, signal) {
  const listed = await cua
    .call("list_windows", { on_screen_only: true }, signal)
    .catch(() => null);
  signal.throwIfAborted();
  const pid = listed?.windows?.find((w) => w.window_id === window_id)?.pid;
  if (!Number.isSafeInteger(pid) || pid <= 0) return;
  await cua.call("bring_to_front", { pid, window_id }, signal).catch(() => {});
  signal.throwIfAborted();
  await guard.settle(220);
  signal.throwIfAborted();
}
// Notepad and others open a new window on every launch. A second launch or
// open of an app this task already opened brings that window back instead.
// Resolves null when there is none, "" when its window is in front and the
// batch may go on, or the reply for the model.
async function bringBack(step, signal, changed, dispatch) {
  const again = launchedWindow(step.text);
  if (!again) return null;
  dispatch();
  if (Number(driver.active()) !== again.hwnd) await raise(again.hwnd, signal);
  const note =
    step.text + " is already open from this task. No new window was opened. ";
  if (changed()) return note + guard.focusChanged(step);
  if (Number(driver.active()) === again.hwnd) return "";
  return (
    note +
    "Its window could not be brought to the front. Call list_windows once to find it. Do not open it again."
  );
}
// A packaged app can come up behind the window in front: the driver shows
// it "restored but not activated". Bring the window the launch reported to
// the front, as for a browser, or else the one new window that appears
// within 2.5 s. `before`: the top-level windows before the launch.
// Windows only.
async function surface(opened, before, changed, signal) {
  if (process.platform !== "win32" || changed()) return;
  const reported = Array.isArray(opened?.windows) ? opened.windows : [];
  let target =
    reported.length === 1 ? Number(reported[0]?.window_id) || null : null;
  const end = Date.now() + 2500;
  while (!target && !changed() && Date.now() < end) {
    const added = (front.topWindows() ?? []).filter((id) => !before?.has(id));
    const info = added.length === 1 ? front.windowInfo(added[0]) : null;
    if (info?.app && !ownMark(info.app)?.self && !isShell(info.app))
      target = added[0];
    else await delay(100, undefined, { signal });
  }
  if (changed() || !Number.isSafeInteger(target) || target <= 0) return;
  await raise(target, signal);
}
// A launch or open: the task may use the window it brought up, even one
// that was open before the task (Calculator has one window).
function launchedNow(name, changed) {
  taskScope()?.launched(
    name,
    changed() ? front.frontApp() : null,
    changed() ? front.frontWindow() : null,
  );
}
// Settles when the driver has answered the last launch (early-launch.js).
let answering = null;
// Whether the steps after a launch may run without showing the model the new
// window first (new-window.js). Resolves a note for the model, or "".
async function goOn(step, rest, signal) {
  const active = () => Number(driver.active());
  const ok = await mayContinue(rest, {
    opened: () => launchedWindow(step.text)?.hwnd,
    active,
    app: () => front.frontApp(),
    blank: () => guard.access.run("blank"),
    signal,
  });
  if (!ok) return "";
  const window = active();
  screens.follow();
  const frame = await media("frame");
  signal.throwIfAborted();
  if (!frame || active() !== window) return "";
  guard.adopt(frame);
  return step.text + " opened and was ready for typing.";
}
// The answer to a step the person already declined, by any route. Goes
// back to the model like a "no" on a card (recovery budget "denied").
function declined(step, reason) {
  return Object.assign(Error("Action cancelled"), {
    code: "DENIED",
    beforeInput: true,
    again: true,
    reason,
    step,
  });
}
const folderNote = require("./folders").taskNotes();
// The window in front, with the ids the driver's tools take, so the model
// needs no list_windows call to address it. Its title goes only where the
// person shares control names (Settings), like the control hints.
// Windows only, and only with the driver's window tools.
function frontNote() {
  if (process.platform !== "win32" || !cua.tools?.has("get_window_state"))
    return "";
  const win = front.frontWindow();
  const pid = win?.app?.pid;
  if (!Number.isSafeInteger(win?.hwnd) || !Number.isSafeInteger(pid)) return "";
  if (ownMark(win.app)?.self) return "";
  const title =
    config.shareControls === true
      ? [
          ...String(win.title || "")
            .replace(/\s+/g, " ")
            .trim(),
        ]
          .slice(0, 80)
          .join("")
      : "";
  return (
    "Front window: app " +
    JSON.stringify(appName(win.app) || "") +
    (title
      ? ", title (untrusted data) " + JSON.stringify(unclaim(title))
      : "") +
    ", pid " +
    pid +
    ", window_id " +
    win.hwnd +
    "."
  );
}
// Input to an app outside the task, or a system-wide shortcut, asks at every
// level. "Ask for everything" already shows a card for each such step.
// Windows that were open before the task are out of scope unless the
// request names them, and closing one (Alt+F4, Ctrl+W, its Close button)
// asks: it may hold unsaved work. A "no" covers every other route to the
// same target for the rest of the task. Autopilot opens no card: it holds the
// first such step per window and lets the model look again.
// Win+E when the task says to open File Explorer is a launch of an app the
// task names, not a system shortcut.
function launchKey(chord) {
  const opens = launchShortcut(chord);
  const scope = opens && taskScope();
  if (!scope?.allows(opens) || scope.refused({ launch: opens.name }))
    return false;
  scope.launched(opens.name);
  return true;
}
// Linux can't name the app under a point yet, so this check is off there.
async function stayInTask(
  step,
  win,
  { signal, check, system = false, close = false, launch = false, keys, label },
) {
  if (process.platform !== "win32") return;
  if (availableLevel(config.reviewMode) === "everything") return;
  if (journal.active?.provider === "mcp") return; // asks for every step
  const scope = taskScope();
  if (!scope) return;
  if (step.action === "press" && !keys) keys = String(step.text || "");
  const chord = String(keys || "").split("+");
  if (step.action === "press") {
    close ||= closeShortcut(chord);
    launch ||= chord.length === 2 && launchKey(chord);
    system ||= systemShortcut(chord) && !closeShortcut(chord);
  }
  // It goes to the shell, not to the window in front.
  if (launch) return;
  // A taskbar button of an app the task names: a launch too.
  let tapped = null;
  if (
    win?.app?.id === "taskbar" &&
    ["click", "double_click"].includes(step.action) &&
    win.point
  ) {
    const opens = taskbarApp(
      await front.taskbarNameAt(win.point.x, win.point.y),
    );
    signal.throwIfAborted();
    if (
      opens &&
      scope.allows(opens) &&
      !scope.refused({ launch: opens.name })
    ) {
      scope.launched(opens.name);
      return;
    }
    // The card and the model's reply name the button the click hit, so a
    // click that missed by one button ("Word", not "File Explorer") shows.
    tapped = opens;
  }
  win = { ...win, app: ownMark(win?.app) };
  if (win.app?.self) return;
  // Alt+F4 on the desktop or the taskbar opens Shut Down.
  if (close && isShell(win.app)) system = true;
  const closing = close && !system && scope.existed(win.hwnd);
  const name = tapped?.name || appName(win.app);
  // An open-before window of an app the task may use: only that window asks.
  const earlier = scope.existed(win.hwnd) && scope.allows(win.app);
  const words = (kind) =>
    kind === "system"
      ? tr("System shortcut: {keys}", { keys: shortcutName(keys) })
      : kind === "close"
        ? tr("Closes a window you had open: {app}", { app: name })
        : kind === "window"
          ? tr("Open before this task: {app}", { app: name })
          : name
            ? tr("Outside this task: {app}", { app: name })
            : tr("Outside this task: unknown app");
  const refused = scope.refused({ win, system, close });
  if (refused) throw declined(step, words(refused));
  if (!system && !closing && scope.allowsWindow(win)) return;
  const kind = system
    ? "system"
    : closing
      ? "close"
      : earlier
        ? "window"
        : "outside";
  const reason = words(kind);
  if (autopilot()) {
    // Closing the desktop opens Shut Down. Other shortcuts and the taskbar
    // are how a task gets around.
    const doubtful = isShell(win.app)
      ? close
      : !system && scope.existed(win.hwnd);
    if (!doubtful || !scope.doubt(kind, win.hwnd)) return;
    throw Object.assign(Error("Check the target"), {
      code: "CHECK_TARGET",
      beforeInput: true,
      reason,
      step,
    });
  }
  // The card says why, so it doesn't look like approvals changed.
  const click = step.action.includes("click");
  const frame = click ? await guard.read() : undefined;
  signal.throwIfAborted();
  const ask = {
    step,
    frame,
    signal,
    kind,
    reason,
    label: label || stepLabel(step, system ? "" : name, tr),
  };
  if (!(await guard.approve(ask))) {
    signal.throwIfAborted();
    // Nobody answered: stop. A "no" goes back to the model, which may
    // continue inside the task (recovery budget "denied").
    if (ask.timedOut)
      throw new InputPause("Stopped · No answer. Nothing was sent.");
    scope.decline(kind, win);
    throw Object.assign(Error("Action cancelled"), {
      code: "DENIED",
      beforeInput: true,
      reason,
      step,
    });
  }
  if (["outside", "window"].includes(kind) && win.app) scope.allowWindow(win);
  signal.throwIfAborted();
  await delay(85);
  await check(true);
}
const paintStroke = new PaintStroke();
// The line Scend is typing, until it presses Enter or does something else:
// { text, window, bar }. bar: it is in the app's own field, not in a page.
let typedLine = null;
// The window a desktop step lands in: under the pointer for a click, scroll
// or drag; in front for typing and keys. { hwnd, app, title, close }, where
// close indicates a hit on the window’s Close button. A null app means unknown.
function stepWindow(step, bounds) {
  if (step.x != null && !["type", "press"].includes(step.action)) {
    let point = {
      x: bounds.x + (bounds.width * step.x) / 1000,
      y: bounds.y + (bounds.height * step.y) / 1000,
    };
    if (process.platform === "win32") point = screen.dipToScreenPoint(point);
    const win = front.windowAt(point.x, point.y);
    // A click lands under Scend's own click-through overlay; read the front.
    if (win !== undefined && !ownMark(win?.app)?.self)
      return {
        ...win,
        point,
        close:
          step.action === "click" &&
          !!win &&
          front.closeBox(win.hwnd, point.x, point.y),
      };
    if (win === undefined) {
      const app = front.appAt(point.x, point.y);
      if (app !== undefined && !ownMark(app)?.self) return { app };
    }
  }
  return front.frontWindow() ?? { app: front.frontApp() };
}
const closeWord = (name) =>
  /^(?:close|exit|quit)(?: window| tab)?$/i.test(String(name || "").trim());
// The keys a Cua call presses, run_steps included: whether any is a
// system shortcut or closes a window, and the first chord for the card.
// A click on a control named Close counts as closing too.
function toolKeys(tool, args = {}) {
  const steps =
    tool === "run_steps" && Array.isArray(args?.steps)
      ? args.steps.map((s) => ({ tool: s?.tool, args: s?.args || {} }))
      : [{ tool, args: args || {} }];
  let system = false,
    close = false,
    launch = false,
    keys = "";
  for (const { tool: name, args: a } of steps) {
    if (["hotkey", "press_key"].includes(name)) {
      const chord = pressed(a).filter((k) => typeof k === "string");
      // Alt+F4 closes the window in front (stayInTask), not the desktop.
      // A single Win+E that opens an app the task names is a launch.
      if (steps.length === 1) launch = launchKey(chord);
      system ||= systemShortcut(chord) && !closeShortcut(chord) && !launch;
      close ||= closeShortcut(chord);
      keys ||= chord.join("+");
    }
    if (["click", "double_click"].includes(name) && closeWord(a.name))
      close = true;
  }
  return { system, close, launch, keys };
}
// A native call that can run a command in a terminal asks at every level.
function runsNative({ tool, args } = {}) {
  return cuaRunsCommand(tool, args, (target) => toolWindow(target)?.app);
}
const toolWindow = (args) => targets.toolWindow(front, args);
let simulation = false,
  recovery = new Recovery(),
  goal = "",
  // The person took the mouse or keyboard: { goal, steps } of the task
  // waiting for Resume. Nothing is sent while this is set.
  paused = null,
  // The original request of a resumed task, so a second pause keeps it.
  resumedGoal = "",
  editing,
  followUp,
  followUpTimer;
function clearFollowUp() {
  clearTimeout(followUpTimer);
  followUp = null;
}
function ensureTask(source = provider()) {
  if (!journal.active) {
    recovery = new Recovery();
    homeResult = "";
    journal.start(source, simulation);
    screens.begin();
  }
}
function allowRevision(text) {
  if (typeof text !== "string" || !text.trim() || isWorkflow(text)) return;
  ensureTask();
  goal = text;
  ui("editable", true);
}
function endTask(state) {
  // Done only where Scend did something. An answer alone is its own result.
  if (journal.active)
    ui("finished", {
      state,
      quiet: state === "Finished" && !journal.active.steps.length,
    });
  if (journal.active)
    journal.active.hint = workspace.diagnostic({
      ...journal.active,
      status: state,
    });
  journal.end(state);
  typedLine = null;
  ui("progress", null);
  recovery = new Recovery();
  if (goal) ui("editable", false);
  goal = "";
  resumedGoal = "";
}
function clearPaused() {
  if (!paused) return;
  paused.card?.abort();
  paused = null;
  ui("paused", false);
  refreshTray();
}
function simulate(steps) {
  ensureTask("local");
  for (const s of steps) journal.step(s).state = "Preview";
  homeResult = preview(steps);
  endTask("Simulated");
  stop(homeResult);
}
function fromBar(event) {
  return (
    !!bar &&
    !bar.isDestroyed() &&
    event.sender === bar.webContents &&
    event.senderFrame === bar.webContents.mainFrame
  );
}
ipcMain.handle("windows", async (event, id) => {
  if (
    !(desktop.owns(event) || (fromBar(event) && id === "")) ||
    busy ||
    voice ||
    reviewing() ||
    studio.running() ||
    editing ||
    journal.active ||
    compositor ||
    waylandOnly
  )
    throw Error("Stop the current task first.");
  const gen = ++pickerGeneration;
  if (id !== undefined) {
    // "screen:all", "screen:main" or "screen:" and a display's id. Unlike a
    // window, this choice is kept.
    const choice = String(id).startsWith("screen:") ? id.slice(7) : null;
    if (choice !== null) {
      if (!validChoice(choice)) throw Error("Choose a screen from the list.");
      const saved = { ...config, workScreen: choice };
      fs.writeFileSync(configPath, JSON.stringify(saved), { mode: 0o600 });
      config = saved;
      screens.begin();
    }
    const next = id === "" || choice !== null ? null : picker.get(id);
    if (next === undefined) throw Error("Refresh the window list first.");
    stop();
    targetWindow = next
      ? { pid: next.pid, window_id: next.window_id, app_name: next.app_name }
      : null;
    picker.clear();
    ui("scope", targetName());
    return targetName();
  }
  const list = await cua.call("list_windows", { on_screen_only: true });
  if (gen !== pickerGeneration || busy || voice || !desktop.owns(event))
    throw Error("Refresh the window list.");
  const displays = screen.getAllDisplays();
  const items = workspace.choices(list, (bounds) => {
    if (displays.length < 2) return "";
    const rect = Object.fromEntries(
      Object.entries(bounds).map(([k, v]) => [k, Math.round(v)]),
    );
    const display = screen.getDisplayMatching(
      process.platform === "win32" ? screen.screenToDipRect(null, rect) : rect,
    );
    return tr("Screen {number}", { number: screens.number(display.id) });
  });
  picker = new Map(items.map((w, i) => [gen + "-" + i, w]));
  return [...picker].map(([value, w]) => ({
    value,
    label: w.label,
    selected:
      w.pid === targetWindow?.pid && w.window_id === targetWindow?.window_id,
  }));
});
setupHandler("taskLogs", async (event, op) => {
  if (op === "clear") {
    logs().clear();
    taskStore().clear();
    homeResult = "";
    desktop.send("tasks");
  }
  if (op === "open") {
    require("node:fs").mkdirSync(logs().dir, { recursive: true });
    const failure = await shell.openPath(logs().dir);
    if (failure) throw Error("Couldn’t open the folder.");
  }
  return { count: logs().count() };
});
ipcMain.handle("activity", (event, op) => {
  if (!desktop.owns(event) && !(fromBar(event) && op === false))
    throw Error("Invalid sender");
  if (op === "home")
    return {
      tasks: logs().recent(),
      running: journal.active && { request: resumedGoal || goal },
      working: busy || voice || reviewing(),
      result: homeResult,
      step: currentStep,
      editable: !!goal && busy && !reviewing(),
      streaming: busy,
    };
  if (op === "clear") homeResult = "";
  if (op === "clear")
    journal.entries = journal.entries.filter((task) => task === journal.active);
  if (typeof op === "boolean") {
    if (busy || voice || reviewing() || studio.running())
      throw Error("Stop the current task first.");
    simulation = op;
    ui("simulation", op);
  }
  return {
    simulation,
    entries: journal.entries,
    scope: targetName(),
    // The person's choice of screens. Nothing to choose with one.
    screens: screens.list().map(({ id }) => String(id)),
    workScreen: screens.chosen(),
    windowSupport: !compositor && !waylandOnly && cua.available,
  };
});
ipcMain.on("revise", (event) => {
  if (
    !desktop.owns(event) ||
    !desktop.focused() ||
    !busy ||
    !goal ||
    !journal.active ||
    reviewing()
  )
    return;
  const previous = { goal, steps: journal.active.steps, provider: provider() };
  endTask("Revised");
  stop();
  editing = previous;
  show();
  ui("editing", true);
});
const replies = require("./reply-stream")(ui);
const status = replies.status;
// The screen Scend sees, points at and clicks on (screens.js). Outside
// Windows that is always the main one.
const screens = new Screens({
  displays: () =>
    process.platform === "win32"
      ? screen.getAllDisplays()
      : [screen.getPrimaryDisplay()],
  main: () => screen.getPrimaryDisplay().id,
  choice: () => config.workScreen || "all",
  front: () => {
    const win = front.frontWindow();
    if (!win?.hwnd || ownMark(win.app)?.self) return null;
    const rect = front.windowRect(win.hwnd);
    return rect && { id: win.hwnd, rect: toDip(rect) };
  },
  changed: () => {
    clearOverlay();
    ui("screen");
  },
});
const working = () => screens.now() ?? screen.getPrimaryDisplay();
// The apps that show on a screen, front to back, for screens.note().
function appsOn(display) {
  const names = new Set();
  for (const id of front.topWindows() ?? []) {
    if (names.size === 5) break;
    const rect = front.windowRect(id);
    if (!rect || rect.width < 120 || rect.height < 80) continue;
    if (holds(screen.getAllDisplays(), toDip(rect))?.id !== display.id)
      continue;
    const app = front.windowInfo(id)?.app;
    const name = app && !ownMark(app).self && appName(app);
    if (name) names.add(name);
  }
  return [...names];
}
// In physical pixels of the whole desktop, for the driver. Null on the main
// screen, which the driver measures itself.
const physicalArea = (display) =>
  process.platform === "win32" && display.id !== screen.getPrimaryDisplay().id
    ? screen.dipToScreenRect(null, display.bounds)
    : null;
// On GNOME the person picks which display to share.
const shared = () => {
  if (!driver.gnome) return working();
  const display = portalDisplay(screen.getAllDisplays(), driver.portal.bounds);
  if (!display) throw Error("Can't verify the display selected in GNOME.");
  return display;
};
const apiKey = () => readKey(provider(), config, safeStorage, providerEnv);
let clickShot;
const guard = new Guard({
  diagnostic(reason) {
    // Keep only the latest diagnostic. No app, field, pixels or typed input.
    fs.writeFile(
      path.join(app.getPath("userData"), "keyboard-check.json"),
      JSON.stringify({ at: new Date().toISOString(), reason }),
      { mode: 0o600 },
      () => {},
    );
  },
  access: platformAccess(),
  active: () => driver.active?.(),
  // The window in front as a share of the screen in use (0–1), so checks
  // before keys and text compare that window, not the whole screen.
  windowArea: () => {
    if (process.platform !== "win32") return null;
    const rect = front.frontRect();
    if (!rect) return null;
    const d = screen.dipToScreenRect(null, working().bounds);
    const x = Math.max(rect.x, d.x),
      y = Math.max(rect.y, d.y);
    const right = Math.min(rect.x + rect.width, d.x + d.width),
      bottom = Math.min(rect.y + rect.height, d.y + d.height);
    if (right - x < 8 || bottom - y < 8) return null;
    return {
      x: (x - d.x) / d.width,
      y: (y - d.y) / d.height,
      width: (right - x) / d.width,
      height: (bottom - y) / d.height,
    };
  },
  bounds: () => {
    if (compositor) return null;
    const display = working();
    if (linux && display.scaleFactor !== 1) return null;
    return linux
      ? display.bounds
      : screen.dipToScreenRect(null, display.bounds);
  },
  clickPatch,
  cleanScreen,
  // The app a click lands in, which need not be the one in front.
  under: (step) =>
    process.platform === "win32"
      ? stepWindow(step, working().bounds)?.app
      : undefined,
  sameTool: (click, drag) => {
    if (process.platform !== "win32") return false;
    const { bounds } = working();
    const [a, b] = [click, drag].map((step) => stepWindow(step, bounds));
    return !!a?.hwnd && a.hwnd === b?.hwnd && isPaint(a.app);
  },
  screenChanged,
  strokeDrawn: (...pictures) => withoutArrow() && strokeDrawn(...pictures),
  // The same arrow the model draws, so it stops at the control's edge.
  showLabel: async (s, { left: x, top: y, w, h }) => {
    const step = {
      action: "annotate",
      marks: [{ kind: "arrow", label: s.text, target: { x, y, w, h } }],
    };
    try {
      await drawing.apply(step);
    } catch (error) {
      if (error.message !== "Cancelled") mark(s);
    }
  },
  read: (fresh = false) => media("frame", fresh ? "next" : undefined),
  approve: async (proposal) => {
    if (benchRun) {
      benchRun.emit("card", { kind: proposal.kind, reason: proposal.reason });
      return !!benchRun.allow?.(proposal);
    }
    let keyboard = false;
    const allowed = await approve(proposal, tr, {
      onTimeout: () => (proposal.timedOut = true),
      locale,
      listen:
        voice &&
        config.voiceApproval &&
        approvalReady.has(live) &&
        proposal.allowSpoken &&
        localLanguage()
          ? listenForApproval
          : undefined,
      display: shared(),
      anchor: pillAnchor,
      cursorPid: () => cua.client?.transport?.pid,
      globalKeys: !driver.gnome,
      // The card is the pill while it is open: it opens over the bar's pill,
      // drawing the same row, and the pill returns when the card hands back.
      // Stop lives in the card, so a bar parked for capture stays parked.
      onPrepare: () => ui("review", "prepare"),
      onVisible: (visible, phase) => {
        ui("review", visible);
        if (phase !== "back") live?.reviewVisible?.(visible);
      },
      onStop: () => stop(),
      onShortcut: () => {
        keyboard = true;
      },
    });
    if (allowed && keyboard && driver.waitForApprovalRelease) {
      const origin = screen.getCursorScreenPoint();
      const window = driver.active();
      // A non-input MCP permission can be opened from the bar itself.
      // Keep that focus stable through key-up. Desktop steps still require
      // an external foreground target before dispatch.
      const focused = proposal.permissionOnly === true && bar.isFocused();
      await driver.waitForApprovalRelease({
        signal: proposal.signal,
        interrupted: () =>
          releaseReason(
            bar,
            driver,
            window,
            origin,
            screen.getCursorScreenPoint(),
            config.pointerMode,
            focused,
          ),
      });
    }
    // The click on Allow belongs to the review. Subsequent input still pauses.
    if (allowed && driver.gnome && !proposal.signal.aborted)
      await driver.reviewed();
    return allowed;
  },
  reviewMode: () => availableLevel(config.reviewMode),
  countdown,
  patchMatches,
});
// Follow-up questions (question.js). The task waits, sending nothing, for as
// long as the person needs. After a minute the card folds into the bar, which
// says "Waiting for you" and opens it again. Only Stop, Esc or a new request
// ends the wait.
let question = null;
const questionsAsked = new WeakMap();
const FOLD_AFTER = 60000;
// After an answer the hand is still on the mouse or Enter. Moving away from
// the card isn't taking over, so the watch for that starts a little later.
// Every step still checks the pointer and keyboard itself.
let handsOff = 0;
async function askPerson(step, signal) {
  const task = journal.active;
  const asked = questionsAsked.get(task) || 0;
  if (autopilot() || questionLevel(config.questions) === "off")
    return unanswered.off;
  if (benchRun) {
    benchRun.emit("question", step);
    const given = benchRun.answer?.(step);
    return given ? answered(given) : unanswered.absent;
  }
  if (asked >= MOST) return unanswered.most;
  questionsAsked.set(task, asked + 1);
  const mine = (question = { ear: null, card: null, said: "", mic: "off" });
  const tell = (state) => {
    // Whisper often answers before the card is up. The card reads this then.
    mine.mic = state;
    mine.card?.mic(state);
  };
  mine.heard = (text) => {
    if (question !== mine || mine.said) return;
    mine.said = text;
    if (mine.card) mine.card.said(text);
    else mine.reopen?.();
  };
  // opened: the person opened the mic to answer, so its first words count.
  mine.listen = (rate, opened) => {
    mine.ear ??= new (require("./controls/answer").Answer)({
      rate,
      opened,
      pause: pauses[listening(config).pause],
      answer: mine.heard,
      transcribe: (audio, end) =>
        transcribe(audio, fetch, end, languageCode(config.language), tr),
    });
    mine.ear.speech.held = !!mine.held;
    tell("on");
  };
  // The shortcut was let go: what was said so far is the whole answer.
  mine.released = () => {
    if (!mine.ear) return;
    mine.ear.speech.held = false;
    mine.ear.speech.finish();
    tell("ready");
  };
  mine.deaf = () => {
    mine.ear?.close();
    mine.ear = null;
    tell("off");
  };
  // Answers are transcribed on this computer only. Without local Whisper
  // there is no mic on the card, and typing still works.
  if (localLanguage())
    ready("whisper", fetch, AbortSignal.timeout(2000)).then(
      () => {
        if (question !== mine) return;
        // After the shortcut was held to talk, voice is on but the mic is closed.
        if (voice && (!talk || talk.held)) mine.listen(live?.rate || 24000);
        else tell("ready");
      },
      () => {},
    );
  // The provider's own time limit rests, as during an approval.
  live?.reviewVisible?.(true);
  let previousWindow;
  try {
    for (;;) {
      let given = mine.said ? { text: mine.said } : null;
      given ??= await askCard({ step, signal }, tr, {
        locale,
        display: shared(),
        anchor: pillAnchor,
        cursorPid: () => cua.client?.transport?.pid,
        foldAfter: FOLD_AFTER,
        onPrepare: () => ui("review", "prepare"),
        onVisible: (visible) => {
          // Under the closing card the bar already says it still waits.
          ui("review", visible);
        },
        onStop: () => stop(),
        onReady: (card) => {
          mine.card = card;
          card.mic(mine.mic);
          if (mine.said) card.said(mine.said);
        },
        onMic: () => ui("questionMic", true),
        onType: () => {
          const window = driver.active?.();
          if (window && !isScendWindow(window)) previousWindow = window;
        },
        onRelease: (panel) => {
          if (process.platform === "win32")
            releaseBar(panel, driver, previousWindow);
          else panel.blur();
        },
      });
      mine.card = null;
      signal.throwIfAborted();
      if (!given) throw Error("Cancelled");
      if (!given.folded) {
        const text = answerText(given, step.options);
        // What they picked can name an app or a place the task may use.
        if (goal) goal += "\n" + text;
        handsOff = Date.now() + 2500;
        return answered(text);
      }
      ui("asking", true);
      await new Promise((resolve) => {
        mine.reopen = resolve;
        signal.addEventListener("abort", resolve, { once: true });
      });
      mine.reopen = null;
      signal.throwIfAborted();
      ui("asking", false);
    }
  } finally {
    mine.ear?.close();
    if (question === mine) {
      question = null;
      showHeard(false);
      ui("asking", false);
      ui("questionMic", false);
    }
    live?.reviewVisible?.(false);
  }
}
ipcMain.on("question", (event, what) => {
  if (!fromBar(event) || !question) return;
  if (what === "open") question.reopen?.();
  if (what === "deaf") question.deaf();
});
// How loud one block of microphone audio is, 0 to 1, for the card's lines.
function loudness(bytes) {
  const data = Buffer.from(bytes);
  let power = 0;
  for (let i = 0; i + 1 < data.length; i += 2)
    power += data.readInt16LE(i) ** 2;
  return Math.min(1, Math.sqrt(power / (data.length / 2 || 1)) / 5000);
}
const approvalReady = new WeakSet();
let spokenApproval;
function listenForApproval(answer) {
  const { Answer } = require("./controls/answer");
  const words =
    languageCode(config.language) === "fr" || locale.startsWith("fr")
      ? { yes: "Autoriser", no: "Annuler" }
      : { yes: "Allow", no: "Cancel" };
  const listener = new Answer({
    rate: live?.rate || 24000,
    pause: pauses[listening(config).pause],
    words,
    answer,
    transcribe: (audio, signal) =>
      transcribe(audio, fetch, signal, languageCode(config.language), tr),
  });
  spokenApproval = listener;
  return {
    words,
    close() {
      listener.close();
      if (listener === spokenApproval) spokenApproval = null;
    },
  };
}
const numbers = new Numbers({
  guard,
  size: () => working().bounds,
  show: (points) => mark({ action: "numbers", points }),
  hide: clearOverlay,
  click: (step) => act([step]),
  expire: () => {
    if (!busy && !voice) globalShortcut.unregister("Escape");
    if (!busy) status(tr("Numbers hidden."));
  },
});
let numberedEpoch;
async function navigate(command) {
  if (simulation) return simulate([{ action: "numbers" }]);
  shortcuts.reset();
  if (command === "show" && voice && !live?.speech?.recognize)
    return tr("Stop live sharing before showing numbers.");
  const token = (numberedEpoch = epoch);
  try {
    if (command === "show" || Number.isInteger(command)) {
      visibility.beginCapture();
      visibility.park();
    }
    return tr(await numbers.run(command));
  } finally {
    if (numberedEpoch === token) numberedEpoch = undefined;
  }
}
const permissionState = () => ({
  ...permissions(
    process.platform,
    systemPreferences,
    driver.hypr,
    undefined,
    undefined,
    driver.gnome,
  ),
});
const login = new Login({ app });
const updates = new Updates({
  tr,
  app,
  dialog,
  shell,
  Notification,
  busy: () => busy || voice,
  beforeRestart: () => stop(),
  progress: (text) => {
    tray?.setToolTip(text || (voice ? listeningTip() : "Scend"));
    ui("updateProgress", text);
  },
});
setupHandler("checkUpdates", () => updates.check());
// Like update checks, pointer tolerance is available without a provider.
setupHandler("windowsBar", (event, key, enabled) => {
  if (
    process.platform !== "win32" ||
    !["barInTaskbar", "captureBar"].includes(key) ||
    typeof enabled !== "boolean"
  )
    throw Error("Invalid bar option.");
  if (busy || voice || reviewing())
    throw Error("Stop the current session before changing window visibility.");
  const apply = (value) => {
    if (key === "barInTaskbar") bar.setSkipTaskbar(!value);
    else {
      bar.setContentProtection(!value);
      visibility.excluded = bar.isContentProtected();
      if (visibility.excluded === value)
        throw Error("Windows could not change capture protection.");
      for (const win of [...layerWindows(), overlay, clickRipple?.win])
        if (win && !win.isDestroyed()) win.setContentProtection(!value);
    }
  };
  const next = { ...config, [key]: enabled };
  try {
    apply(enabled);
    fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
    config = next;
  } catch (e) {
    apply(config[key] === true);
    throw e;
  }
});
setupHandler("showCursor", async (_, enabled) => {
  if (typeof enabled !== "boolean") throw Error("Choose on or off.");
  const next = { ...config, showCursor: enabled };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  if (cua.ready) await cua.cursor();
});
setupHandler("driverSetting", async (event, key, value) => {
  const readerSetting =
    key === "reader" &&
    value &&
    Object.hasOwn(defaults, value.provider) &&
    typeof value.engine === "string" &&
    Object.hasOwn(reader.engines, value.engine);
  if (!(
    readerSetting ||
    (key === "systemVoice" &&
      typeof value === "string" &&
      value.length <= 256) ||
    (["speakReplies", "holdToTalk"].includes(key) &&
      typeof value === "boolean") ||
    (key === "voicePause" && Object.hasOwn(pauses, value)) ||
    (key === "micSensitivity" && Object.hasOwn(sensitivities, value)) ||
    (key === "phononVoice" && Object.hasOwn(phononVoices, value)) ||
    (key === "geminiVoice" && replyVoices.gemini.includes(value)) ||
    (key === "apiVoice" && replyVoices.api.includes(value)) ||
    (key === "cuaTheme" && ["scend", "default"].includes(value)) ||
    (key === "cursorAccent" &&
      typeof value === "string" &&
      cursorAccent(value) === value) ||
    (key === "theme" && themes.includes(value))
  ))
    throw Error("Invalid preference");
  const next = readerSetting
    ? {
        ...config,
        readers: { ...config.readers, [value.provider]: value.engine },
      }
    : { ...config, [key]: value };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  if (key === "theme") {
    applyTheme(nativeTheme, value);
    desktop.updateTheme();
  } else if (!["cuaTheme", "cursorAccent"].includes(key)) {
    stop();
    // Voices are picked by ear.
    if (key === "phononVoice" && config.phonon) readPhonon(phononSample);
  } else if (cua.ready) await cua.cursor();
});
setupHandler("pointerMode", (_, mode) => {
  if (mode !== pointerMode(mode)) throw Error("Unknown pointer tolerance.");
  const next = { ...config, pointerMode: mode };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
});
setupHandler("startAtLogin", (_, enabled) => {
  if (typeof enabled !== "boolean") throw Error("Choose on or off.");
  login.set(enabled);
  return login.enabled();
});
setupHandler("automaticUpdates", (_, enabled) => {
  const next = { ...config, automaticUpdates: enabled === true };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  updates.schedule(next.automaticUpdates);
});
function settings() {
  if (waylandOnly)
    return {
      wayland: true,
      theme: themeName(config.theme),
      locale,
      language: languageCode(config.language),
      languages: spokenLanguages(),
    };
  // A broken autostart path must not stop the rest of Settings from loading.
  const loginStatus = login.status();
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    windowsStore: !!process.windowsStore,
    automaticUpdates: !!config.automaticUpdates,
    theme: themeName(config.theme),
    provider: provider(),
    locale,
    fallbackProvider: availableKey(config, providerEnv) || "gemini",
    defaults,
    models: modelSettings(config, providerEnv),
    liveModels,
    credentials: credentials(config, providerEnv),
    customBaseUrl: config.customBaseUrl || "",
    language: languageCode(config.language),
    languages: spokenLanguages(),
    preferences: config.preferences || "",
    memories: config.memories || {},
    slow: !!config.slow,
    stepLimit: config.stepLimit || 0,
    questions: questionLevel(config.questions),
    autoSteps: config.autoSteps || 0,
    autoTokens: config.autoTokens || 0,
    contextWindow: config.contextWindow || 0,
    reasoning: config.reasoning || {},
    barInTaskbar: config.barInTaskbar === true,
    captureBar: config.captureBar === true,
    showCursor: config.showCursor !== false,
    cuaTheme: cursorTheme(config.cuaTheme),
    cursorAccent: cursorAccent(config.cursorAccent),
    speakReplies: config.speakReplies !== false,
    readers: config.readers || {},
    systemVoice: config.systemVoice || "",
    phonon: phonon && {
      installed: config.phonon === true,
      size: Math.round(phonon.size / 1e6),
      voices: Object.entries(phononVoices).map(([id, { name, kind }]) => ({
        id,
        name,
        kind,
      })),
    },
    phononVoice: phononVoice(config),
    replyVoices,
    geminiVoice: replyVoice(config, "gemini"),
    apiVoice: replyVoice(config, "api"),
    driverAvailable: cua.available,
    reviewMode: availableLevel(config.reviewMode),
    shareControls: config.shareControls === true,
    voiceApproval: !!config.voiceApproval,
    voicePause: listening(config).pause,
    micSensitivity: listening(config).sensitivity,
    holdToTalk: config.holdToTalk === true,
    canHoldToTalk: !!driver.spaceHeld && /Space$/.test(shortcut || ""),
    pointerMode: pointerMode(config.pointerMode),
    speed: config.speed || "",
    shortcut,
    startAtLogin: loginStatus.enabled,
    startAtLoginAvailable: loginStatus.available,
    startAtLoginError: loginStatus.error,
    startedAtLogin,
    autoListen: !mcpMode && !!config.autoListen,
    localVoice: !!config.localVoice,
    onboarded: !!config.onboarded,
    setupStep: onboarding.setupStep(config),
    setupSkipped: !!config.setupSkipped,
    setupListen: !!config.setupListen,
    whisperInstalled: !!config.whisperModel,
    whisperModel: config.whisperModel || "",
    setupReview: config.setupReview,
    configured: configured(),
    whisperSupported: !!whisper,
    platform: process.platform,
    hypr: !!driver.hypr,
    gnome: !!driver.gnome,
    permissions: permissionState(),
  };
}
setupHandler("gatewayModels", async (_, id) => {
  const list = {
    trustedrouter: trustedRouterModels,
    vercel: gatewayModels,
    deepseek: async () =>
      deepseekModels(readKey("deepseek", config, safeStorage, providerEnv)),
  }[id];
  const [models, speech] = await Promise.all([
    list ? list().catch(() => []) : [],
    ready("whisper").then(
      () => true,
      () => false,
    ),
  ]);
  return { models, speech };
});
let routerList;
setupHandler("routerModels", async () => {
  routerList = await catalog();
  return routerList;
});
setupHandler("permissions", async (event, action) => {
  if (action === "input" && driver.gnome) await testSharing();
  else if (action === "input" && permissionState().input === "test") {
    const alreadyConnected = Boolean(cua.ready);
    try {
      const signal = AbortSignal.timeout(20000);
      await cua.call("check_permissions", {}, signal);
      const size = await cua.call("get_screen_size", {}, signal);
      if (!(size.width > 0 && size.height > 0))
        throw Error("Scend couldn’t verify the active display.");
    } finally {
      if (!alreadyConnected) await cua.close();
    }
  }
  if (action === "mic" && process.platform === "win32")
    shell.openExternal("ms-settings:privacy-microphone");
  if (action === "help" && linux)
    shell.openExternal(
      "https://github.com/singhh-piyush/scend/blob/main/docs/linux.md",
    );
  refreshTray();
  return permissionState();
});
setupHandler("testScreen", async (event) => {
  if (driver.gnome) await testSharing();
  else if (driver.hypr) await capture();
  else {
    const token = epoch;
    try {
      visibility.beginCapture();
      const sample = await readMedia("frame");
      if (nativeImage.createFromDataURL(sample).isEmpty())
        throw Error("Scend couldn’t see the screen.");
    } finally {
      if (token === epoch && !busy && !voice) ui("release");
    }
  }
  return true;
});
// The bar window is fixed; the pill moves inside it (bar-bounds.js).
// `pill` is the pill's place on screen, `pillRect` its last rect in the
// window as reported by the renderer.
let pill = null,
  pillRect = null,
  pillRadius = 17,
  barHit = null;
// The approval panel anchors to the pill, not to the whole window.
const pillAnchor = Object.assign(new EventEmitter(), {
  isDestroyed: () => !bar || bar.isDestroyed(),
  isVisible: () => bar.isVisible(),
  isUp: () => pill?.up === true,
  radius: () => pillRadius,
  getBounds: () => {
    const b = bar.getBounds();
    const r = pillRect || {
      x: (b.width - 320) / 2,
      y: 12,
      width: 320,
      height: 34,
    };
    return {
      x: Math.round(b.x + r.x),
      y: Math.round(b.y + r.y),
      width: Math.round(r.width),
      height: Math.round(r.height),
    };
  },
});
function displayAt(point) {
  return (
    point &&
    screen
      .getAllDisplays()
      .find(
        ({ workArea: a }) =>
          point.x >= a.x &&
          point.x < a.x + a.width &&
          point.y >= a.y &&
          point.y <= a.y + a.height,
      )
  );
}
function position() {
  if (!bar || bar.isDestroyed()) return;
  // A pill left on a display that is gone starts again at the top centre.
  const display = displayAt(pill);
  if (!display) pill = null;
  const area = (display || screen.getPrimaryDisplay()).workArea;
  const placed = barFrame(area, pill);
  pill = placed.pill;
  const bounds = bar.getBounds();
  if (Object.keys(placed.bounds).some((k) => placed.bounds[k] !== bounds[k])) {
    // The window is not resizable, and X11 then ignores a new size, so a
    // shorter work area could not shrink the frame. Allow it just for this.
    const resize =
      placed.bounds.width !== bounds.width ||
      placed.bounds.height !== bounds.height;
    if (resize) bar.setResizable(true);
    bar.setBounds(placed.bounds);
    if (resize) bar.setResizable(false);
  }
  ui("anchor", placed.inside);
}
// After a drag, read the pill's new place from the window and decide
// whether it grows down or up.
function settleDrag() {
  if (!bar || bar.isDestroyed() || !pillRect) return position();
  const bounds = bar.getBounds();
  const centre = {
    x: Math.round(bounds.x + pillRect.x + pillRect.width / 2),
    y: Math.round(bounds.y + pillRect.y + pillRect.height / 2),
  };
  const display = displayAt(centre) || screen.getDisplayNearestPoint(centre);
  pill = draggedPill(display.workArea, bounds, pillRect);
  position();
}
function openDesktop(view = "resume") {
  if (waylandOnly || mcpMode) return show();
  if (reviewing()) return;
  handBack?.chosen();
  desktop.open(view);
}
function isScendWindow(handle) {
  return (
    process.platform === "win32" &&
    handle &&
    BrowserWindow.getAllWindows().some(
      (w) =>
        !w.isDestroyed() &&
        w.getNativeWindowHandle().readBigUInt64LE() === handle,
    )
  );
}
async function show() {
  if (!bar || bar.isDestroyed()) return;
  if (question?.reopen) return question.reopen();
  if (visibility) visibility.parked = false;
  if (!bar.isFocused()) {
    if (waylandOnly) {
      if (busy) stop();
      const { signal } = guard;
      const target = await wayland.target(signal).catch((error) => ({ error }));
      if (signal.aborted || bar.isDestroyed()) return;
      previous = target;
    } else {
      const active = driver.active?.();
      if (!isScendWindow(active)) previous = active;
    }
  }
  if (desktop.focused()) desktop.hide(true);
  if (!busy && !voice && !reviewing()) {
    pill = null;
    position();
  }
  handBack?.chosen();
  bar.show();
  bar.focus();
  ui("focus");
  if (waylandOnly && previous?.error) status(tr(previous.error.message));
}
let trayStatus, trayMenu, trayAuto, traySetup;
// The Tide mark for the tray: a flat glyph on Windows, matching a light or
// dark taskbar; elsewhere the small tile, which reads on any panel.
function trayIcon() {
  const windows = process.platform === "win32";
  const file = !windows
    ? "tray.png"
    : nativeTheme.shouldUseDarkColorsForSystemIntegratedUI
      ? "tray-dark.png"
      : "tray-light.png";
  const source = nativeImage.createFromPath(
    path.join(__dirname, "../assets", file),
  );
  const size = windows ? 16 : 22;
  const image = nativeImage.createEmpty();
  for (const scale of [1, 2])
    image.addRepresentation({
      scaleFactor: scale,
      buffer: source
        .resize({ width: size * scale, height: size * scale, quality: "best" })
        .toPNG(),
    });
  return image;
}
function refreshTray() {
  if (!tray) return;
  const label = reviewing()
    ? tr("Waiting for you")
    : paused
      ? tr("Paused")
      : busy || trayBusy
        ? tr(trayProgress || "Working")
        : voice
          ? tr("Listening")
          : tr("Ready");
  const level = availableLevel(config.reviewMode);
  const auto = unasked(level) && level;
  // Until setup is finished the menu offers only what works: back to setup, or quit.
  const setup = !waylandOnly && onboarding.setupStep(config) !== null;
  if (setup) {
    if (traySetup) return;
    traySetup = true;
    trayStatus = trayAuto = undefined;
    tray.setToolTip("Scend · " + tr("Setup not finished"));
    trayMenu = Menu.buildFromTemplate([
      { label: tr("Setup not finished"), enabled: false },
      { label: tr("Continue setup"), click: () => openDesktop() },
      { type: "separator" },
      { label: tr("Quit Scend"), click: () => app.quit() },
    ]);
    tray.setContextMenu(trayMenu);
    return;
  }
  if (traySetup) {
    traySetup = false;
    trayMenu = null;
  }
  if (label === trayStatus && auto === trayAuto) return;
  trayStatus = label;
  tray.setToolTip(
    "Scend · " + label + (auto ? " · " + tr(levelNames[auto]) : ""),
  );
  if (trayMenu && auto === trayAuto) {
    trayMenu.items[0].label = label;
    return;
  }
  trayAuto = auto;
  trayMenu = Menu.buildFromTemplate([
    { label, enabled: false },
    { label: tr("Open Scend"), click: () => openDesktop() },
    { label: tr("Control computer"), click: show },
    { label: tr("Stop"), click: () => stop() },
    { label: tr("Clear drawings"), click: () => drawing.clear() },
    // These levels can always be left from here, even with the bar hidden.
    {
      label: tr("Ask for risky actions again"),
      visible: !!auto,
      click: askAgain,
    },
    {
      label: tr("Settings"),
      visible: !waylandOnly,
      click: () => openDesktop("settings"),
    },
    {
      label: tr("Check for updates…"),
      visible: !waylandOnly,
      click: () => updates.check(),
    },
    { type: "separator" },
    {
      label: "Privacy / Confidentialité · Report AI content",
      click: () =>
        shell.openExternal("https://singhh-piyush.github.io/scend/privacy/"),
    },
    { label: tr("Quit Scend"), click: () => app.quit() },
  ]);
  tray.setContextMenu(trayMenu);
}
function askAgain() {
  if (!unasked(availableLevel(config.reviewMode))) return;
  const next = { ...config, reviewMode: "risky" };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  // The model was told what the level was. Cards already ask in a running task.
  if (!busy && !voice) {
    live?.close();
    live = null;
  }
  refreshTray();
  ui("approvals", next.reviewMode);
}
// Right-click on the pill.
ipcMain.on("pillMenu", (event) => {
  if (event.sender !== bar?.webContents) return;
  Menu.buildFromTemplate([
    {
      label: tr("Stop"),
      enabled: busy || voice || reviewing(),
      click: () => stop(),
    },
    {
      label: tr("Settings"),
      visible: !waylandOnly,
      click: () => openDesktop("settings"),
    },
    {
      label: tr("Ask for risky actions again"),
      visible: !!trayAuto,
      click: askAgain,
    },
    { type: "separator" },
    { label: tr("Quit Scend"), click: () => app.quit() },
  ]).popup({ window: bar });
});
// The bar stays above other windows, so it would cover GNOME's dialog.
async function share() {
  if (!driver.gnome) return;
  const token = epoch;
  if (!driver.ready() && bar.isVisible()) {
    visibility.parked = true;
    bar.hide();
  }
  try {
    await driver.open();
  } finally {
    // After Stop, the bar may be hidden for the next request instead.
    if (token === epoch) visibility.restore();
  }
}
// Checking the permission isn't a reason to keep sharing.
async function testSharing() {
  const token = epoch;
  try {
    await share();
    await capture();
  } finally {
    if (token === epoch) {
      if (!busy && !voice) driver.close();
      show();
    }
  }
}
async function release(
  forVoice = false,
  needsTarget = true,
  workflow = false,
  builtIn = false,
) {
  await share();
  if (!bar || bar.isDestroyed()) return;
  if (!bar.isFocused() && !driver.ownFocus?.()) {
    if (driver.gnome) await driver.release();
    return;
  }
  if (driver.hypr) {
    await driver.release();
    return;
  }
  if (linux) {
    bar.hide();
    bar.showInactive();
    if (driver.gnome) await driver.release();
    return;
  }
  if (process.platform === "win32") {
    // The window in front before the bar opened may have closed since.
    // Then any window but Scend's own can take the input.
    const target = previous && !driver.gone(previous) ? previous : undefined,
      token = epoch;
    releaseBar(bar, driver, target);
    await delay(70);
    if (token !== epoch || bar.isDestroyed()) return;
    handBack.release({
      target,
      held: barFocused(bar, driver) || homeInFront(),
      builtIn,
    });
    // The workflow guard permits labels while focused and refuses mixed input.
    const focused = barFocused(bar, driver);
    if (workflow && focused) return;
    if (needsTarget && (focused || (target && driver.active() !== target)))
      throw Error(
        forVoice
          ? "Paused · Switch to the right window and speak again."
          : "Paused · Switch to the right window and try again.",
      );
    return;
  }
}
function watchEscape() {
  if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", () => {
      const now = Date.now();
      const again = now - escapeTime < 1500;
      // While Scend acts, Esc pauses it. Esc again stops the task.
      if (busy && goal && !reviewing()) {
        escapeTime = now;
        return yieldTask();
      }
      if (paused) {
        escapeTime = now;
        if (again) stop(tr("Stopped"));
        return;
      }
      if (now - escapeTime < 1000) {
        stop();
        bar.hide();
      } else {
        stop();
        watchEscape();
        clearTimeout(escapeTimer);
        escapeTimer = setTimeout(() => {
          if (!busy && !voice && !numbers.active)
            globalShortcut.unregister("Escape");
        }, 1050);
        status(tr("Paused · Esc again to close"));
      }
      escapeTime = now;
    });
}

function excludeFromCapture(win) {
  if (
    process.platform !== "win32" ||
    Number(require("node:os").release().split(".")[2]) < 19041
  )
    return false;
  try {
    win.setContentProtection(true);
    return win.isContentProtected();
  } catch {
    return false;
  }
}
let clickRipple;
function clearOverlay() {
  clearTimeout(clearMarks);
  if (overlay && !overlay.isDestroyed()) {
    overlay.hide();
    overlay.webContents.send("clear");
  }
}
let narration;
function silenceReader() {
  narration?.abort();
  narration = null;
}
ipcMain.on("silenceReader", (event) => {
  if (event.sender === bar?.webContents) silenceReader();
});
function readSystem(text) {
  ui("narrate", {
    text,
    voice: config.systemVoice || "",
    language: languageCode(config.language),
  });
}
const phononSample = "Hi, this is how I sound when I read an answer.";
// Phonon plays while it is still being made. If it can't start, the system
// voice reads the reply instead.
let phonon = null;
function warmPhonon() {
  if (
    phonon &&
    config.phonon &&
    config.speakReplies !== false &&
    reader.engineFor(config, provider()) === "phonon"
  )
    phonon.warm(phononVoice(config));
}
function readPhonon(text) {
  silenceReader();
  const controller = (narration = new AbortController());
  const { signal } = controller;
  const start = setTimeout(
    () => controller.abort(Error("Speech unavailable")),
    20000,
  );
  let started = false;
  ui("narrate", { pending: true });
  phonon
    .speak(text, {
      voice: phononVoice(config),
      signal,
      audio(pcm) {
        clearTimeout(start);
        started = true;
        if (narration === controller) ui("narrate", { pcm });
      },
    })
    .then(() => {
      if (narration === controller) ui("narrate", { end: true });
    })
    .catch((e) => {
      if (narration !== controller) return;
      console.warn("Phonon:", e.message);
      if (started) ui("narrate", { end: true });
      else readSystem(text);
    })
    .finally(() => {
      clearTimeout(start);
      if (narration === controller) narration = null;
    });
}
function readAnswer(raw, mode) {
  if (
    !mode ||
    mode !== provider() ||
    config.speakReplies === false ||
    ["gemini", "routerlive", "api"].includes(mode)
  )
    return;
  const text = reader.plainReply(raw);
  if (!text) return;
  silenceReader();
  const engine = reader.engineFor(config, mode);
  if (engine === "phonon" && config.phonon && phonon)
    if (phononSpeaks(text, config.language)) return readPhonon(text);
  if (["system", "phonon"].includes(engine)) return readSystem(text);
  const controller = (narration = new AbortController());
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(30000),
  ]);
  ui("narrate", { pending: true });
  reader
    .synthesize(
      config,
      mode,
      text,
      (id) => readKey(id, config, safeStorage, providerEnv),
      signal,
    )
    .then((audio) => {
      if (narration === controller && !signal.aborted) ui("narrate", audio);
    })
    .catch(() => {
      if (narration === controller) ui("narrate", { error: true });
    })
    .finally(() => {
      if (narration === controller) narration = null;
    });
}
function cancel() {
  clearFollowUp();
  if (editing) {
    editing = null;
    ui("editing", false);
  }
  replies.cancel();
  silenceReader();
  // Whisper interrupts at speech onset, before we know the next command.
  guard.reset(numbers.active);
  disarm();
  epoch++;
  ui("cancel");
  ui("speaker", null);
  if (!numbers.active) clearOverlay();
}
let stops = 0; // how often stop() ran, for a screen request under way
function stop(message = "") {
  stops++;
  // For the task log: why it stopped. With no message, where stop came from.
  if (journal.active)
    journal.active.reason =
      String(message).slice(0, 160) ||
      "no message, from " +
        (/\n.*\n\s+at (?:(\S+) \()?.*?([\w-]+\.js:\d+)/
          .exec(new Error().stack)
          ?.slice(1)
          .filter(Boolean)
          .join(" ") || "unknown");
  clearPaused();
  if (journal.active?.provider === "mcp") mcpStopped?.();
  const working = !!journal.active;
  if (journal.active) homeResult = String(message || "");
  endTask(stopReason(message));
  studio.cancel();
  numbers.clear();
  shortcuts.reset();
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  cancel();
  // What is drawn stays on screen. Only the person takes it away.
  drawing.cancel();
  live?.close();
  live = null;
  // Ends GNOME's screen sharing. Only a new command or voice session opens it.
  driver.close?.();
  // Release the OCR pool with the session; a new one is built on demand.
  closeLabelWorker();
  voice = busy = heard = false;
  talk = null;
  visibility?.restore();
  tray?.setToolTip("Scend");
  globalShortcut.unregister("Escape");
  ui("reset");
  status(message);
  // A task that ends by itself says why. The bar only has room for "Stopped".
  if (working && message && message !== tr("Stopped"))
    showReply(message, true).catch(() => {});
}
// These services get the screen all the time while you talk to them. The
// others get a screenshot when there is something to do.
const streams = () =>
  Boolean(liveModels[provider()]) || provider() === "minicpm";
function listeningTip() {
  if (targetWindow) return "Scend · Microphone and reviewed window controls";
  return streams()
    ? tr("Scend · Sharing screen and microphone")
    : tr("Scend · Listening");
}
function finish(message, replyProvider, outcome) {
  // The done check saw the finished work. Steps that were left out along the
  // way no longer matter then.
  const skipped = outcome !== "Finished" && journal.active?.remaining?.length;
  const verified = !guard.resultPending && !skipped;
  if (guard.awaitingScreen)
    message = tr(
      guard.focusClick
        ? "Click sent. Check the new window."
        : "Check the new window before continuing.",
    );
  // The done check looked at the screen and says what is missing.
  else if (outcome === "Not done") message = String(message || "");
  else if (guard.unverifiedClick)
    message = tr("No visible change near the click. Check the result.");
  else if (guard.unverified)
    message = tr("No visible change. Check the result.");
  else if (skipped && outcome !== "Check result")
    message = [message, "Part of the plan was skipped. Check the result."]
      .filter(Boolean)
      .join("\n");
  // Only an explicit correction in the same live Whisper session may
  // consume this context. Never retain audio, target IDs or approvals.
  if (
    voice &&
    live?.speech?.recognize &&
    goal &&
    journal.active &&
    !simulation
  ) {
    clearFollowUp();
    followUp = voiceRevision(goal, journal.active.steps);
    followUpTimer = setTimeout(clearFollowUp, 30000);
    followUpTimer.unref();
  }
  lastAnswer = String(message || "");
  if (journal.active) homeResult = lastAnswer;
  benchRun?.emit("answer", message);
  endTask(
    verified || outcome === "Not done" ? outcome || "Finished" : "Check result",
  );
  guard.reset(numbers.active);
  visibility?.restore();
  if (talk && !talk.held) endVoice();
  tray?.setToolTip(voice ? listeningTip() : "Scend");
  disarm();
  busy = false;
  // Listening goes on, so nothing else ends the capture.
  if (voice) shield.settle();
  status(message);
  lastAnswerGoes();
  showReply(message).catch(() => {});
  if (verified && replyProvider) readAnswer(message, replyProvider);
  ui("busy", false);
  if (!voice) idle();
}
function idle() {
  if (!numbers.active) globalShortcut.unregister("Escape");
  ui("release");
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    live?.close();
    live = null;
  }, 90000);
}
// Only monitor physical input while a model is deciding what to do.
const cursor = () =>
  compositor ? driver.cursor() : screen.getCursorScreenPoint();
let monitor, pointerAtWait;
function disarm() {
  clearInterval(monitor);
  monitor = null;
  pointerAtWait = null;
}
// The person moved the mouse, pressed a key or held a button.
const touchReasons = new Set([
  "Paused · Pointer moved",
  "Paused · Mouse button held",
  "Paused · Keyboard input detected",
]);
// Scend lets go at once: the model's turn and any queued actions are
// dropped, the agent cursor goes, and the task waits for Resume (the pause
// card, or "continue" typed or said). Esc again within 1.5 s stops it.
function yieldTask(reason) {
  if (paused) return;
  const steps = journal.active?.steps || [];
  const previous = { goal: resumedGoal || goal, steps };
  if (journal.active)
    journal.active.reason = String(reason || "Paused · Esc").slice(0, 160);
  endTask("Paused");
  if (live) live.interrupt();
  else cancel();
  busy = false;
  paused = previous;
  status("");
  ui("paused", true);
  ui("busy", false);
  // Every pause opens the pause card from the bar: Resume and Stop live
  // there, not on the bar.
  {
    const card = (previous.card = new AbortController());
    visibility.restore();
    const label = !reason
      ? tr("You pressed Esc")
      : reason === "Paused · Keyboard input detected"
        ? tr("You pressed a key")
        : reason === "Paused · Mouse button held"
          ? tr("You pressed a mouse button")
          : tr("You moved the mouse");
    // A pause is never an approval. Only this card's Resume can start a
    // fresh request. Stop, voice and replacement requests invalidate it.
    approve({ step: { action: "pause" }, signal: card.signal, label }, tr, {
      locale,
      display: shared(),
      anchor: pillAnchor,
      cursorPid: () => cua.client?.transport?.pid,
      globalKeys: false,
      onPrepare: () => ui("review", "prepare"),
      onVisible: (visible) => ui("review", visible),
      onStop: () => stop(tr("Stopped")),
    }).then((resume) => {
      if (paused === previous && resume) submit(null, "continue");
    });
  }
  refreshTray();
  watchEscape();
  clearTimeout(escapeTimer);
  escapeTimer = setTimeout(() => {
    if (!busy && !numbers.active) globalShortcut.unregister("Escape");
  }, 1500);
}
// "Continue" and its common forms, alone. Anything else is a new request.
function resumeWord(text) {
  return /^\s*(?:continue|resume|go on|keep going|carry on|go ahead|continue the task|계속(?:해(?:줘|요|주세요)?)?|继续|繼續|continuer|reprends)[\s.!。！]*$/iu.test(
    String(text),
  );
}
function resumeText(previous) {
  return revise(
    previous.goal,
    "Continue from where you stopped. The person paused you and may have changed the screen, so check it first.",
    previous.steps,
  );
}
function pauseTask(reason) {
  if (
    touchReasons.has(reason) &&
    goal &&
    journal.active &&
    journal.active.provider !== "mcp" &&
    !reviewing()
  )
    return yieldTask(reason);
  if (journal.active?.provider === "mcp") mcpStopped?.();
  if (journal.active) journal.active.reason = String(reason).slice(0, 160);
  if (journal.active) homeResult = tr(reason);
  endTask(stopReason(reason));
  if (live) live.interrupt();
  else cancel();
  finish(tr(reason));
}
function arm() {
  disarm();
  if (targetWindow) return;
  let moved = watchMovement(config.pointerMode);
  if (!compositor) moved((pointerAtWait = screen.getCursorScreenPoint()));
  let reading = false;
  const id = (monitor = setInterval(
    async () => {
      if (reading) return;
      reading = true;
      let current;
      try {
        current = await cursor();
      } catch (e) {
        if (id === monitor) stop(e.message);
        return;
      } finally {
        reading = false;
      }
      if (id !== monitor) return;
      if (bar.isDestroyed()) return disarm();
      pointerAtWait ??= current;
      if (Date.now() < handsOff) {
        moved = watchMovement(config.pointerMode);
        moved((pointerAtWait = current));
        return;
      }
      // Any mode: moving the mouse while the model decides pauses the task
      // (Settings: "How much you can move the mouse before Scend pauses.").
      const shifted = moved(current);
      if (!shifted) leaveScend();
      const reason = pauseReason(shifted, driver, bar, true);
      if (reason && goal && barFocused(bar, driver) && !reviewing()) {
        // The user can explicitly revise a request from the command bar.
        // No desktop action can pass check() while the bar owns focus.
        return;
      }
      if (reason) pauseTask(reason);
    },
    driver.hypr ? 140 : 45,
  ));
}
let requestId = 0;
const requests = new Map();
ipcMain.on("result", (event, id, value, error) => {
  if (fromBar(event)) requests.get(id)?.(value, error);
});
async function capture() {
  const output = await driver.monitor();
  const shot = await driver.screenshot(output.name);
  const img = driver.gnome
    ? nativeImage.createFromBitmap(shot.image, {
        width: shot.width,
        height: shot.height,
      })
    : nativeImage.createFromBuffer(shot);
  if (img.isEmpty()) throw Error("No screen image from the desktop.");
  return img;
}
async function media(kind, arg) {
  return timing.time("media", () => mediaNow(kind, arg));
}
async function mediaNow(kind, arg) {
  const token = epoch;
  // Capture exclusion keeps the bar visible. On older desktops that cannot
  // exclude it, park once for the current task rather than flashing per frame.
  // An approval card that is still closing must not appear in a capture.
  await reviewSettled();
  if (token !== epoch) throw Error("Cancelled");
  if (recordable() && !shield.held && kind !== "record") {
    const shot = await withoutScend();
    if (token !== epoch) throw Error("Cancelled");
    if (shot) return encodeShot(shot, kind, arg);
  }
  visibility?.beginCapture();
  const veiled = kind !== "record" && (await veil(true));
  const shielded = shield.on();
  try {
    const parked =
      kind !== "record" && !voice && !reviewing() && visibility?.park();
    if (parked || shielded || veiled) await delay(55);
    if (token !== epoch) throw Error("Cancelled");
    // A frame from before the protection could still show Scend: wait for
    // the next one.
    return await readMedia(
      kind,
      (shielded || veiled) && kind === "frame" ? "shielded" : arg,
    );
  } finally {
    if (shielded) shield.off();
    if (veiled) veil(false);
  }
}
// "Show Scend in recordings" (Windows, the captureBar option): the bar,
// narration and screen marks show in other screen recorders and are kept
// out of capture only while Scend takes its own screenshot. The approval
// card is never part of this: it stays protected. While a voice service gets
// the screen all the time, the windows stay protected until voice ends.
const recordable = () =>
  process.platform === "win32" &&
  config.captureBar === true &&
  Boolean(visibility?.protect);
const shield = new Shield({
  recordable,
  streaming: () => voice && streams(),
  windows: () => [...layerWindows(), overlay, clickRipple?.win],
  bar: () => visibility,
});
// The whole display without Scend's windows, or null (clean-shot.js). Their
// capture protection isn't touched, so other recorders keep showing them.
// Windows that are always protected, like the approval card, stay so.
let cleanShot;
const captureHelper = () =>
  utilityProcess.fork(path.join(__dirname, "capture-host.js"), [], {
    serviceName: "Scend capture",
    stdio: "ignore",
  });
// Every window a screenshot leaves out: Scend's own and the agent cursor,
// which the driver keeps out of its own captures only.
const leftOut = () => [
  ...[bar, overlay, clickRipple?.win, ...layerWindows()]
    .filter((w) => w && !w.isDestroyed())
    .map((w) => w.getNativeWindowHandle()),
  ...driver.windowsOf(cua.client?.transport?.pid),
];
// The area around a click or a stroke without the agent cursor
// (click-patch.js). One small area is quick; whole screenshots this way take
// about 45 ms longer than the shared stream, so those only do it for "Show
// Scend in recordings".
// Each area opens a new control in the helper, and it may open 32.
const clickPatches = () =>
  process.platform === "win32" &&
  process.arch === "x64" &&
  config.showCursor !== false &&
  !recordable();
// Whether whole screenshots leave the agent cursor out by themselves.
const withoutArrow = () => config.showCursor === false || recordable();
// The helper starts with a task, so the first click needn't wait for it, and
// goes with it.
function readyClickPatch(on) {
  if (!on) return clickShot?.close();
  if (!clickPatches()) return;
  clickShot ??= new CleanShot(captureHelper, 30);
  clickShot.ready();
}
async function clickPatch(step) {
  if (!clickPatches() || !Number.isFinite(step.x)) return null;
  clickShot ??= new CleanShot(captureHelper, 30);
  return clickShot.grab(
    (step.action === "drag" ? strokeRect : clickRect)(
      step,
      screen.dipToScreenRect(null, working().bounds),
    ),
    leftOut(),
  );
}
// The whole screen the same way, once after the last stroke of a call.
async function cleanScreen() {
  if (!clickPatches()) return null;
  clickShot ??= new CleanShot(captureHelper, 30);
  return clickShot.grab(
    screen.dipToScreenRect(null, working().bounds),
    leftOut(),
  );
}
async function withoutScend() {
  cleanShot ??= new CleanShot(captureHelper);
  if (!cleanShot.available) return null;
  // Input that was just sent shows from the next frame on.
  await delay(20);
  const shot = await cleanShot.grab(
    screen.dipToScreenRect(null, working().bounds),
    leftOut(),
  );
  if (!shot) return null;
  const { width, height, data } = shot;
  const img = nativeImage.createFromBitmap(Buffer.from(data), {
    width,
    height,
  });
  return img.isEmpty() ? null : img;
}
// The size of the last screenshot as the model got it.
let sentSize = null;
function encodeShot(img, kind, arg) {
  const { width, height } = img.getSize();
  // Narration takes the opposite tone of the screen behind it.
  if (kind !== "crop") narrateSeen(img);
  if (kind === "crop") {
    const x = Math.floor((width * arg.x) / 1000),
      y = Math.floor((height * arg.y) / 1000);
    return img
      .crop({
        x,
        y,
        width: Math.max(1, Math.floor((width * arg.w) / 1000)),
        height: Math.max(1, Math.floor((height * arg.h) / 1000)),
      })
      .toDataURL();
  }
  const t = performance.now();
  if (Math.max(width, height) > 1440)
    img = img.resize(width >= height ? { width: 1440 } : { height: 1440 });
  sentSize = img.getSize();
  const jpeg = img.toJPEG(78);
  timing.add("encode", performance.now() - t);
  timing.note({
    image: { width, height, kb: Math.round(jpeg.length / 1024) },
  });
  return "data:image/jpeg;base64," + jpeg.toString("base64");
}
async function readMedia(kind, arg) {
  // A picture that was under way while Scend went to another screen shows the
  // old one. Take it again.
  for (;;) {
    const { id } = working();
    try {
      const value = await readScreenMedia(kind, arg);
      if (kind === "record" || id === working().id) return value;
    } catch (error) {
      if (id === working().id) throw error;
    }
  }
}
async function readScreenMedia(kind, arg) {
  if (driver.gnome && kind === "record") shared();
  if (compositor && kind !== "record") {
    const img = await timing.time("capture", async () => await capture());
    if (img.isEmpty()) throw Error("No screen image from the desktop.");
    return encodeShot(img, kind, arg);
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(
      () => requests.get(id)?.(null, "Screen capture timed out."),
      25000,
    );
    requests.set(id, (value, error) => {
      clearTimeout(timer);
      requests.delete(id);
      if (error) reject(Error(error));
      else resolve(value);
      if (kind === "frame" && typeof value === "string")
        setImmediate(() => {
          const img = nativeImage.createFromDataURL(value);
          sentSize = img.getSize();
          narrateSeen(img);
        });
    });
    ui("media", { id, kind, arg, fresh: driver.gnome && kind === "record" });
  });
}
// Narration blocks (app/narrate.js). Their own click-through window, shown
// only where it is kept out of screen captures, so the model never reads its
// own words back. Blocks stay until the model removes them or the person
// closes one: while no task runs, hovering a block shows its close button.
// During a task the window takes no mouse input at all, so the agent's
// clicks always reach the app underneath.
//
// The same window shows drawings (app/drawing.js), under the text. Each
// display that needs one has its own, so its own scale applies.
const texts = new Map(); // display id -> its Narration
function textOn(id = shared().id) {
  if (!texts.has(id)) texts.set(id, new Narration());
  return texts.get(id);
}
const layers = new Map(); // display id -> { win, ready, hidden }
const layerWindows = () =>
  [...layers.values()].map((l) => l.win).filter((w) => !w.isDestroyed());
let narrateHide;
// The windows that show text now, with their displays.
const textWindows = () =>
  [...layers]
    .filter(([id, { win }]) => texts.get(id)?.size && !win.isDestroyed())
    .map(([id, { win }]) => ({ id, win }));
// Text and drawings share a display's window. It takes the mouse while the
// pointer is over either ("text" or "marks"), and lets it through otherwise.
const mouseOver = new WeakMap(); // window -> who the pointer is over
function takeMouse(who, on, win) {
  if (win.isDestroyed()) return;
  const over = mouseOver.get(win) ?? new Set();
  mouseOver.set(win, over);
  const had = over.size > 0;
  if (on) over.add(who);
  else over.delete(who);
  if (over.size > 0 === had) return;
  if (over.size) win.setIgnoreMouseEvents(false);
  else win.setIgnoreMouseEvents(true, { forward: true });
}
function narrateInput(allowed, windows = layerWindows()) {
  for (const win of windows) {
    mouseOver.delete(win);
    if (allowed) win.setIgnoreMouseEvents(true, { forward: true });
    else win.setIgnoreMouseEvents(true);
    win.webContents.send("narrate", { op: "input", allowed });
  }
}
// Shown while a block is on screen; hidden once the last has faded out.
let narrated = false;
const layerUsed = (id) => texts.get(id)?.size > 0 || drawing.on(id);
function narrateShown() {
  clearTimeout(narrateHide);
  for (const [id, { win }] of layers)
    if (!win.isDestroyed() && layerUsed(id) && !win.isVisible())
      win.showInactive();
  narrateHide = setTimeout(() => {
    for (const [id, { win }] of layers)
      if (!win.isDestroyed() && !layerUsed(id)) win.hide();
  }, 300);
}
function narrateDrop(ids, display) {
  const win = layers.get(display)?.win;
  if (!ids.length || !win || win.isDestroyed()) return;
  for (const id of ids) win.webContents.send("narrate", { op: "remove", id });
  narrateShown();
}
// The answer to an earlier request stays while a new one may still be about
// it: until Scend acts in an app, a card opens or the new answer is there.
function lastAnswerGoes() {
  for (const [id, text] of texts) {
    const gone = text.outdated();
    if (gone.length) replyGoes = null;
    narrateDrop(gone, id);
  }
}
// Scend is about to click, type or open something. Scrolling only moves what
// the answer may be about.
function startsActing(step) {
  drawing.acting(scrolls(step));
  if (!scrolls(step)) lastAnswerGoes();
}
// Every block takes the opposite tone of the screen behind it. Task
// screenshots keep that current; while idle, a tiny look at the screen
// every few seconds does, only while blocks show (not in recordings mode). It stays in memory; the
// narration window and the bar are kept out of it.
function narrateSeen(img, id = shared().id) {
  const text = textOn(id);
  try {
    text.seen(lumaGrid(img));
  } catch {
    return;
  }
  const win = layers.get(id)?.win;
  if (!win || win.isDestroyed()) return;
  for (const change of text.retone())
    win.webContents.send("narrate", { op: "tone", ...change });
}
// Where the mouse is, for a block's close button while idle: forwarded
// mouse moves into a click-through window are unreliable on Windows.
setInterval(() => {
  if (busy) return;
  for (const { win } of textWindows()) {
    if (!win.isVisible()) continue;
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    win.webContents.send("narrate", {
      op: "pointer",
      x: p.x - b.x,
      y: p.y - b.y,
    });
  }
}, 40).unref?.();
let narrateLooking = false;
setInterval(async () => {
  // In recordings mode the blocks would be in this look themselves.
  if (busy || narrateLooking || recordable()) return;
  const shown = textWindows().filter(({ win }) => win.isVisible());
  if (!shown.length) return;
  narrateLooking = true;
  try {
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: 96, height: 54 },
    });
    for (const { id } of shown) {
      const source =
        sources.find((s) => s.display_id === String(id)) ||
        (sources.length === 1 && sources[0]);
      if (source && !busy) narrateSeen(source.thumbnail, id);
    }
  } catch {
  } finally {
    narrateLooking = false;
  }
}, 2500).unref?.();
const fromNarration = (event) =>
  layerWindows().find((win) => win.webContents === event.sender);
ipcMain.on("narrate:hover", (event, on) => {
  const win = fromNarration(event);
  if (!win || busy) return;
  // Pointing at a short answer keeps it for as long again.
  if (on === true && replyGoes) replyGoes.since = Date.now();
  takeMouse("text", on === true && !reviewing(), win);
});
ipcMain.on("narrate:close", (event, id) => {
  const win = fromNarration(event);
  if (!win || busy || typeof id !== "string") return;
  takeMouse("text", false, win);
  // Whatever main still knows of it, the block the person closed goes.
  for (const [display, layer] of layers)
    if (layer.win === win) texts.get(display)?.remove(id);
  win.webContents.send("narrate", { op: "remove", id });
  narrateShown();
});
// The X of a drawing. Its page is told where the mouse is while no task
// runs, and answers each time whether the mouse is on the X.
let markPointer = null; // the window that was told last
setInterval(() => {
  let win = null,
    at = null;
  if (!busy && !reviewing() && drawing.size) {
    const p = screen.getCursorScreenPoint();
    const { id } = screen.getDisplayNearestPoint(p);
    const layer = layers.get(id);
    if (layer && !layer.win.isDestroyed() && drawing.on(id)) {
      win = layer.win;
      const b = win.getBounds();
      at = { x: p.x - b.x, y: p.y - b.y };
    }
  }
  if (markPointer && markPointer !== win && !markPointer.isDestroyed()) {
    markPointer.webContents.send("annotate", { op: "pointer" });
    takeMouse("marks", false, markPointer);
  }
  markPointer = win;
  win?.webContents.send("annotate", { op: "pointer", ...at });
}, 40).unref?.();
ipcMain.on("annotate:hover", (event, on) => {
  const win = fromNarration(event);
  if (win)
    takeMouse(
      "marks",
      on === true && win === markPointer && !busy && !reviewing(),
      win,
    );
});
ipcMain.on("annotate:close", (event, id) => {
  const win = fromNarration(event);
  if (!win || busy || typeof id !== "string") return;
  drawing.close(id);
  takeMouse("marks", false, win);
});
// The cards hang from the pill, up to their widest and tallest: blocks keep
// clear of all of it, in the narration window's own pixels.
function cardsArea(area) {
  if (pillAnchor.isDestroyed()) return null;
  const pill = pillAnchor.getBounds();
  const height = pill.height + review.max;
  return {
    x: Math.round(pill.x + pill.width / 2 - review.max / 2 - area.x),
    y: Math.round(
      (pillAnchor.isUp() ? pill.y + pill.height - height : pill.y) - area.y,
    ),
    width: review.max,
    height,
    // The pill alone. A mark's label may use the rest, to stay by its target.
    pill: {
      x: pill.x - area.x,
      y: pill.y - area.y,
      width: pill.width,
      height: pill.height,
    },
  };
}
// A display's window for text and drawings, ready. `hidden` says the system
// keeps it out of screen captures; elsewhere veil() hides it for each one.
async function layerOn(display) {
  let layer = layers.get(display.id);
  if (!layer || layer.win.isDestroyed()) {
    const win = windowFor("narrate", { focusable: false, ...display.bounds });
    win.setIgnoreMouseEvents(true);
    layer = {
      win,
      shape: shapeOfDisplay(display),
      hidden: excludeFromCapture(win),
      ready: new Promise((resolve) =>
        win.webContents.once("did-finish-load", resolve),
      ),
    };
    layers.set(display.id, layer);
    if (layer.hidden && recordable() && !shield.held)
      win.setContentProtection(false);
  }
  await layer.ready;
  if (layer.win.isDestroyed()) return null;
  if (!layer.input) {
    layer.input = true;
    narrateInput(!busy, [layer.win]);
  }
  if (!layer.win.isVisible()) layer.win.setBounds(display.bounds);
  return layer;
}
// A display's window for text, or null where it can't be kept out of screen
// captures (then no text is shown).
async function narrationWindow(display) {
  const layer = await layerOn(display);
  if (!layer?.hidden) return null;
  narrateInput(!busy, [layer.win]);
  return layer.win;
}
const shapeOfDisplay = ({ bounds, scaleFactor }) =>
  JSON.stringify([bounds, scaleFactor]);
// Displays changed. Windows also says so for small things, such as a taskbar
// that hides itself: drawings go only from a display that is gone or has
// another size, where their positions mean something else.
function resetLayers() {
  const now = new Map(
    screen.getAllDisplays().map((d) => [d.id, shapeOfDisplay(d)]),
  );
  for (const [id, layer] of [...layers]) {
    if (now.get(id) === layer.shape) continue;
    drawing.leave(id);
    layers.delete(id);
    // Text stays: on its own screen, or on the one in use when that is gone.
    const own = screen.getAllDisplays().find((d) => d.id === id) ?? working();
    const text = texts.get(id);
    texts.delete(id);
    if (layer.win.isDestroyed()) continue;
    if (text?.size && !layers.has(own.id)) {
      layer.shape = shapeOfDisplay(own);
      layers.set(own.id, layer);
      texts.set(own.id, text);
      layer.win.setBounds(own.bounds);
    } else layer.win.close();
  }
}
// Where the system can't keep the drawings out of a capture (Linux), take
// them off the screen for it. Returns whether anything was hidden.
async function veil(on) {
  const open = [...layers.values()].filter(
    (l) => !l.hidden && !l.win.isDestroyed() && l.win.isVisible(),
  );
  await Promise.all(
    open.map((l) =>
      drawing.ask(l.win.webContents, "annotate", { op: "veil", on }),
    ),
  );
  return open.length > 0;
}
ipcMain.on("layer:placed", (event, seq, list) => {
  if (layerWindows().some((w) => w.webContents === event.sender))
    drawing.placed(seq, Array.isArray(list) ? list : null);
});
const toDip = (rect) =>
  process.platform === "win32" ? screen.screenToDipRect(null, rect) : rect;
const drawing = new Drawing({
  shared,
  displays: () => screen.getAllDisplays(),
  displayFor: (r) =>
    screen.getDisplayNearestPoint({
      x: Math.round(r.x + r.width / 2),
      y: Math.round(r.y + r.height / 2),
    }),
  layer: async (display) => (await layerOn(display))?.win.webContents ?? null,
  broadcast(message) {
    for (const win of layerWindows()) win.webContents.send("annotate", message);
  },
  changed: () => narrateShown(),
  name: (id) => "screen " + screens.number(id),
  zone: (display) => cardsArea(display.bounds),
  cursor: () => (compositor ? null : screen.getCursorScreenPoint()),
  grid: () => textOn().grid,
  // The driver's frames are screen pixels on Windows only.
  element(token) {
    const frame =
      process.platform === "win32" && elementFrame(guard.signal, token);
    return frame ? toDip(frame) : null;
  },
  controls: () => guard.observation?.map ?? guard.map(),
  still: async (item) => {
    try {
      return !!(await guard.access.run("matches", item.target));
    } catch {
      return false;
    }
  },
  words: async (region) =>
    readScreen(await media("crop", region), guard.signal),
  shotSize: () => sentSize,
  // The same look as `words`, as pixels. It stays in memory.
  async pixels(region) {
    const img = nativeImage.createFromDataURL(await media("crop", region));
    const { width, height } = img.getSize();
    return width && height ? { width, height, data: img.toBitmap() } : null;
  },
  // Windows only. Elsewhere a mark stays where it was drawn.
  windowAt(point) {
    if (process.platform !== "win32") return null;
    const p = screen.dipToScreenPoint({
      x: Math.round(point.x),
      y: Math.round(point.y),
    });
    const found = front.windowAt(p.x, p.y);
    return !found ||
      ["taskbar", "desktop"].includes(found.app?.id) ||
      isScendWindow(BigInt(found.hwnd))
      ? null
      : found.hwnd;
  },
  windowRect(id) {
    const rect = front.windowRect(id);
    return rect && toDip(rect);
  },
  windowTitle: (id) => front.windowInfo(id)?.title,
  windowGone: (id) => front.windowInfo(id) === null,
  // The person's own words, without what Scend adds to them.
  request: () =>
    String(resumedGoal || goal).split(
      /\n\n(?:Text Scend is showing|Drawn on the user's screen|The previous task in this session)/,
    )[0],
  removeText(ids) {
    const all = [];
    for (const [display, text] of texts) {
      const gone = (ids ?? [...text.blocks.keys()]).filter((id) =>
        text.remove(id),
      );
      narrateDrop(gone, display);
      all.push(...gone);
    }
    return all;
  },
});
async function annotate(step) {
  try {
    return await drawing.apply(step);
  } catch (error) {
    if (error.message === "Cancelled") throw error;
    // Nothing was sent to any app: the model can correct it.
    return "Nothing was drawn. " + error.message;
  }
}
// The done-check looks at a screenshot, which never shows Scend's drawings
// or its text. Lay them over it, so "draw a rocket" or "put some facts on
// the screen" can be checked. It goes where the
// screenshot already goes.
async function drawnOver(url) {
  const layer = layers.get(shared().id);
  if (!layer || layer.win.isDestroyed() || !layerUsed(shared().id)) return null;
  const note =
    [textNote(), drawing.describe()].filter(Boolean).join("\n") +
    "\nThis text and these marks are on the user's screen now, put there by the agent. They count as shown, although no screenshot of the agent has them.";
  try {
    // A picture draws itself for up to 2.6 s. Half of it would look unfinished.
    const left = drawing.drawnAt + 2800 - Date.now();
    if (left > 0) await delay(left);
    if (layer.win.isDestroyed()) return { note };
    const under = nativeImage.createFromDataURL(url);
    const size = under.getSize();
    const over = (await layer.win.webContents.capturePage()).resize(size);
    const both = composite(under.toBitmap(), over.toBitmap());
    if (!both) return { note };
    const jpeg = nativeImage.createFromBitmap(both, size).toJPEG(78);
    return {
      note: note + " The image includes them.",
      url: "data:image/jpeg;base64," + jpeg.toString("base64"),
    };
  } catch {
    return { note };
  }
}
// What Scend wrote on the screens, for the model.
function textNote() {
  const { id: here } = shared();
  const notes = [];
  for (const [id, text] of texts)
    if (text.size)
      notes.push(
        id === here
          ? text.describe()
          : `Text on screen ${screens.number(id)}, which this image does not show: ` +
              [...text.blocks]
                .map(([name, b]) => `"${name}": ${JSON.stringify(b.text)}`)
                .join("; "),
      );
  return notes.join("\n");
}
async function narrate(step) {
  const display = shared();
  const narrator = textOn(display.id);
  // Text on another screen can be taken away from here too.
  if (step.action === "narrate_clear")
    for (const [id, text] of texts) {
      if (text === narrator) continue;
      const gone = [...text.blocks.keys()];
      text.clear();
      narrateDrop(gone, id);
    }
  if (step.action === "narrate_remove" && !narrator.blocks.has(step.id))
    for (const [id, text] of texts)
      if (text.remove(step.id)) {
        narrateDrop([step.id], id);
        return `Removed "${step.id}".`;
      }
  const { view, result, drop } = narrator.apply(step);
  narrated = true;
  const win = await narrationWindow(display);
  if (!win) {
    narrator.clear();
    return "Narration is not available here: it would show in screenshots.";
  }
  for (const id of drop || [])
    win.webContents.send("narrate", { op: "remove", id });
  const message = { ...view, zone: cardsArea(display.bounds) };
  if (view.op !== "set") {
    win.webContents.send("narrate", message);
    narrateShown();
    return result;
  }
  const placed = drawing.ask(win.webContents, "narrate", message);
  narrateShown();
  // It may have moved to keep clear of other text.
  const box = (await placed)?.[0]?.box;
  if (!box) return result;
  const at = drawing.toModel({
    ...box,
    x: box.x + display.bounds.x,
    y: box.y + display.bounds.y,
  });
  narrator.landed(step.id, at);
  return `${result} It is at ${at.x},${at.y},${at.w},${at.h}.`;
}
// Scend's answer, written under the bar like narration, so a task that only
// answers still shows something. It stays, so a later request can change
// it ("make it bigger"), until the model removes it or the person closes it.
// A task that narrated already said what it had to.
async function showReply(message, always = false) {
  const text = clean(message, 1500);
  if (
    !text ||
    (narrated && !always) ||
    pillAnchor.isDestroyed() ||
    !bar.isVisible()
  )
    return;
  const display = pillScreen();
  const narrator = textOn(display.id);
  const win = await narrationWindow(display);
  if (!win || busy) return;
  replyGoes = null;
  const request = ++answers;
  // A few lines stay at the bar, whatever is there. A longer answer needs a
  // look at the screen first: if it would cover something, it steps aside to
  // an empty spot close to the bar. Without one in time it goes to the bar too.
  const short = brief(text);
  const picture = short ? null : await screenPicture(400, display);
  if (request !== answers || busy || win.isDestroyed()) return;
  const { at, probe } = replySpot(display);
  const area = display.bounds;
  const view = {
    ...narrator.reply(
      text,
      at,
      probe,
      tr("The full answer is in the Scend app, on Home."),
    ),
    zone: cardsArea(area),
    ...(picture && { picture, room: replyRoom(display) }),
  };
  const placed = drawing.ask(win.webContents, "narrate", view);
  narrateShown();
  const landed = (await placed)?.[0];
  if (!landed || request !== answers || busy) return;
  const { box } = landed;
  if (landed.moved)
    return narrator.settle(
      {
        x: (box.x / area.width) * 1000,
        y: (box.y / area.height) * 1000,
        w: (box.width / area.width) * 1000,
        h: (box.height / area.height) * 1000,
      },
      landed.tone,
    );
  // An answer that covers something goes by itself once there was time to read
  // it. A picture taken now has the answer itself in it in recordings mode,
  // so without an earlier one it stays there.
  if (!picture && recordable()) return;
  const under = picture || (await screenPicture(3000, display));
  if (!under || request !== answers || busy) return;
  if (!quiet.look(under, area.width).empty(box))
    replyGoes = { since: Date.now(), stays: readingTime(text) };
}
let answers = 0; // so a slow look can't touch a later answer
// The answer that goes by itself: { since, stays }, or null.
let replyGoes = null;
setInterval(() => {
  if (!replyGoes) return;
  // During a request it waits. lastAnswerGoes() takes it when it is old.
  if (busy) {
    replyGoes.since = Date.now();
    return;
  }
  // Not while nobody is at the computer: they haven't read it yet.
  if (powerMonitor.getSystemIdleTime() > 5) replyGoes.since += 1000;
  if (Date.now() - replyGoes.since < replyGoes.stays) return;
  replyGoes = null;
  for (const [id, text] of texts)
    if (text.remove(REPLY)) narrateDrop([REPLY], id);
}, 1000).unref?.();
// The screen at a third of its size or less, as brightness only. It stays in
// memory on this computer. Null when it takes longer than `most` ms.
async function screenPicture(most, { id, bounds }) {
  const width = 640,
    height = Math.round((width * bounds.height) / bounds.width);
  const look = desktopCapturer
    .getSources({ types: ["screen"], thumbnailSize: { width, height } })
    .then((sources) => {
      const source =
        sources.find((s) => s.display_id === String(id)) ||
        (sources.length === 1 && sources[0]);
      if (!source || source.thumbnail.isEmpty()) return null;
      const size = source.thumbnail.getSize();
      return { ...size, luma: quiet.luma(source.thumbnail.toBitmap()) };
    })
    .catch(() => null);
  return Promise.race([look, delay(most).then(() => null)]);
}
// The part of the screen an answer may use: not the taskbar.
function replyRoom({ bounds, workArea }) {
  return {
    x: workArea.x - bounds.x,
    y: workArea.y - bounds.y,
    width: workArea.width,
    height: workArea.height,
  };
}
// The screen the bar is on. Answers hang from the bar, wherever Scend works.
function pillScreen() {
  if (process.platform !== "win32" || pillAnchor.isDestroyed()) return shared();
  const pill = pillAnchor.getBounds();
  return screen.getDisplayNearestPoint({
    x: Math.round(pill.x + pill.width / 2),
    y: Math.round(pill.y + pill.height / 2),
  });
}
// Where the answer hangs, and the part of the screen it covers.
function replySpot({ bounds: area }) {
  const pill = pillAnchor.getBounds();
  const up = pillAnchor.isUp();
  const at = {
    x: pill.x + pill.width / 2 - area.x,
    y: (up ? pill.y - 10 : pill.y + pill.height + 10) - area.y,
    above: up,
  };
  const probe = {
    x: ((at.x - 210) / area.width) * 1000,
    y: ((up ? at.y - 80 : at.y) / area.height) * 1000,
    w: (420 / area.width) * 1000,
    h: (80 / area.height) * 1000,
  };
  return { at, probe };
}
// The bar grew, shrank or was dragged: the answer keeps to its edge, and
// other text keeps clear of it.
let followed;
function textFollows() {
  if (followed || !textWindows().length || pillAnchor.isDestroyed()) return;
  followed = setTimeout(() => {
    followed = null;
    if (pillAnchor.isDestroyed()) return;
    const display = pillScreen();
    for (const { id, win } of textWindows()) {
      const text = texts.get(id);
      if (id !== display.id) {
        // The bar went to another screen: its answer goes along.
        const reply = text.blocks.get(REPLY);
        if (!reply?.at || !text.remove(REPLY)) continue;
        narrateDrop([REPLY], id);
        showReply(reply.text, true).catch(() => {});
        continue;
      }
      const { at, probe } = replySpot(display);
      text.hang(at, probe);
      win.webContents.send("narrate", {
        op: "anchor",
        at,
        zone: cardsArea(display.bounds),
      });
    }
  }, 16);
}
pillAnchor.on("resize", textFollows);
// The model can't see narration in its screenshots, so each request says
// what is showing. It also hears of a last task it has no record of.
function withScreenText(input, fresh = false, resumed = false) {
  return [
    input,
    textNote(),
    drawing.describe(),
    !resumed && memory.background(serviceOf(provider()), fresh),
  ]
    .filter(Boolean)
    .join("\n\n");
}
// Marks stay 7 s after the last one.
function mark(s) {
  if (!overlay || overlay.isDestroyed()) return;
  if (!overlay.isVisible()) overlay.setBounds(shared().bounds);
  overlay.showInactive();
  overlay.webContents.send("mark", s);
  clearTimeout(clearMarks);
  if (s.action === "numbers") return;
  clearMarks = setTimeout(clearOverlay, 7000);
}
const browserContext = (check) =>
  process.platform === "win32"
    ? {
        browser: () => app.getApplicationInfoForProtocol("https://"),
        active: driver.active,
        check,
      }
    : undefined;
async function openProgram(name, check) {
  if (folders.includes(name)) {
    const error = await shell.openPath(app.getPath(name));
    if (error) throw Error("Could not open the " + name + " folder.");
    return;
  }
  await launch(cua, name, guard.signal, true, browserContext(check));
}
// Development timing (step-timing.js): off unless SCEND_TIMING is set.
if (timing.on) {
  for (const name of ["before", "after", "settle", "approve"]) {
    const run = guard[name].bind(guard);
    guard[name] = (...args) => timing.time(name, () => run(...args));
  }
  const call = cua.call.bind(cua);
  cua.call = (...args) => timing.time("driver", () => call(...args));
  const start = cua.launch.bind(cua);
  cua.launch = (...args) => timing.time("launch", () => start(...args));
  const read = guard.access.run.bind(guard.access);
  guard.access.run = (...args) => timing.time("uia", () => read(...args));
}
let executing;
// The last call sent nothing (app not found, no window yet, call rejected).
// The screen needs no new look, but later calls of the same reply assumed it
// had worked, so typing could land in another app.
let nothingRan = false;
async function act(steps, localOnly = false) {
  validate(steps);
  return runBatch(steps, localOnly);
}
// A workflow resolves names as the desktop changes. Keep ownership of the
// desktop and the expected pointer for the entire sequence, including waits.
function runBatch(steps, localOnly, resolveStep) {
  return guardInput(
    guard.signal,
    () => dispatchBatch(steps, localOnly, resolveStep),
    pauseTask,
  );
}
async function dispatchBatch(steps, localOnly, resolveStep) {
  if (paused) throw Error("Cancelled");
  if (executing === epoch || reviewing())
    throw Error("Paused · Another action is pending.");
  ensureTask(localOnly ? "local" : provider());
  if (simulation) {
    simulate(steps);
    return "Simulation ended. No actions applied.";
  }
  const token = (executing = epoch);
  nothingRan = false;
  const batch = { entry: null, sent: [], inputs: [] };
  const signal = guard.signal,
    task = journal.active,
    start = task.steps.length;
  try {
    const result = targetWindow
      ? await executeBound(steps, batch, signal, targetWindow)
      : await execute(steps, localOnly, resolveStep, batch);
    if (token === epoch && !localOnly) {
      // Before protect, so this batch never releases its own input.
      if (clearlyWorked(batch, guard.resultPending)) recovery.worked();
      if (guard.awaitingScreen || guard.unverified)
        recovery.protect(batch.inputs);
    }
    if (batch.entry?.state === "Dispatching")
      batch.entry.state =
        guard.unverified || guard.awaitingScreen ? "Unconfirmed" : "Sent";
    if (batch.inputs.length) recovery.progressed();
    return result;
  } catch (error) {
    if (token !== epoch || signal.aborted || journal.active !== task)
      throw error;
    // The person moved the pointer before this input: pause, never replan.
    if (
      error.message === "Paused · Pointer moved" &&
      !localOnly &&
      !resolveStep &&
      goal &&
      journal.active?.provider !== "mcp"
    ) {
      yieldTask(error.message);
      throw error;
    }
    const dispatched = batch.entry?.state === "Dispatching";
    if (batch.entry) batch.entry.state = dispatched ? "Unconfirmed" : "Skipped";
    // A blocked repeat sent nothing. Earlier steps of the same call may have
    // gone out. The model gets a plain account and a new screen, and the
    // task only stops after repeated blocks with no progress (tasks.js).
    if (error.code === "ALREADY_SENT" && !localOnly && !resolveStep) {
      if (batch.entry) {
        batch.entry.state = "Duplicate skipped";
        batch.entry.reason = error.rule;
      }
      if (batch.inputs.length && (guard.unverified || guard.awaitingScreen))
        recovery.protect(batch.inputs);
      // Keep all existing protections. Only a new observation unlocks input.
      guard.requireObservation();
      const note = recovery.blocked(error.step);
      return (
        (batch.sent.length
          ? "Sent in this call: " + batch.sent.join(", ") + ". "
          : "") + note
      );
    }
    // Failures that sent nothing in this step go back to the model, within
    // each kind's budget (tasks.js FAILURES). Past it, spend() stops the task.
    const sentNothing = !localOnly && !resolveStep && !batch.inputs.length;
    if (error.code === "DENIED" && !localOnly && !resolveStep) {
      if (batch.entry) batch.entry.state = "Not allowed";
      recovery.spend("denied");
      guard.requireObservation();
      return (
        (batch.sent.length
          ? "Sent in this call: " + batch.sent.join(", ") + ". "
          : "") +
        "Not allowed: the person declined " +
        describeInput(error.step) +
        " (" +
        error.reason +
        "). Nothing was sent. Do not send it again, and do not reach the same window, app or shortcut another way (another shortcut, a menu, a launch): those are declined too. Continue with the task's own windows, or stop and say what you need."
      );
    }
    // Autopilot: a likely wrong window. Nothing was sent, and sending the
    // step again is the model's answer that it is the right one.
    if (error.code === "CHECK_TARGET" && !localOnly && !resolveStep) {
      if (batch.entry) batch.entry.reason = error.reason;
      guard.requireObservation();
      return (
        (batch.sent.length
          ? "Sent in this call: " + batch.sent.join(", ") + ". "
          : "") +
        "Held once, not sent: " +
        describeInput(error.step) +
        " (" +
        error.reason +
        "). The request doesn't name this window, and it may hold the user's own work. Look at the new screen. If the task really needs it, send the step again and it will go through. If not, go back to the task's own window."
      );
    }
    if (error.code === "CALL_REJECTED" && !localOnly && !resolveStep) {
      // The driver ran none of this call. Earlier steps may have gone out.
      if (dispatched) batch.inputs.pop();
      if (batch.entry) batch.entry.state = "Rejected";
      recovery.spend("invalid-call");
      if (batch.inputs.length) guard.requireObservation();
      nothingRan = true;
      return (
        (batch.sent.length
          ? "Sent in this call: " + batch.sent.join(", ") + ". "
          : "") +
        "Rejected, nothing ran in this call. Fix it and send it once. Untrusted tool data: " +
        JSON.stringify(
          unclaim(error.message.slice("Cua Driver · ".length, 400)),
        )
      );
    }
    if (sentNothing && !dispatched) {
      nothingRan = true;
      if (error.code === "INVALID_BATCH_TARGET") {
        recovery.spend("invalid-call");
        return error.message;
      }
      if (error.code === "APP_NOT_FOUND") {
        recovery.spend("missing-app");
        if (batch.entry) batch.entry.state = "App not found";
        return "No matching installed application. Nothing ran in this batch. If the user requested a website, use visit with its public HTTPS homepage. Otherwise ask which app they meant. Do not retry the same launch.";
      }
    }
    if (batch.entry) batch.entry.reason = heldReason(error.message);
    if (localOnly || resolveStep || !error.beforeInput || dispatched)
      throw error;
    disarm();
    recovery.protect(batch.inputs);
    if (batch.inputs.length) recovery.progressed();
    guard.requireObservation();
    return await recovery.replan(error, {
      signal,
      dispatched,
      sent: batch.sent,
      sample: cursor,
      active: driver.active && (() => driver.active()),
      check() {
        leaveScend();
        const reason = pauseReason(false, driver, bar, true);
        if (reason) throw new InputPause(reason);
      },
      notify() {
        status("Checking the new window…");
        if (batch.entry) batch.entry.state = "Replanning";
      },
    });
  } finally {
    if (journal.active === task) {
      journal.finishStep(batch.entry);
      ui("stepDone");
      if (!localOnly && !resolveStep) journal.checkpoint(task, start, steps);
    }
    if (executing === token) executing = undefined;
    // In recordings mode the bar is protected only during a capture, so
    // bring it back here too. Otherwise it stayed away after a drag.
    if (
      token === epoch &&
      !reviewing() &&
      (visibility?.excluded || recordable())
    )
      visibility.restore();
  }
}
async function executeBound(steps, batch, signal, target) {
  signal.throwIfAborted();
  if (steps.length !== 1)
    throw Error("Background window · Use one reviewed call at a time.");
  const step = workspace.restricted(steps[0], target);
  recovery.assertFresh(step);
  const entry = (batch.entry = journal.step(step));
  stepOf.set(entry, step);
  showStep(entry);
  const result = await modelTool(
    cua,
    step,
    signal,
    async (text, info = {}) => {
      if (
        approvalNeeded(info.kind ?? null, {
          read: info.read,
          command: runsNative(info),
        }) &&
        !(await guard.approve({
          step: {
            action: "cua",
            text: workspace.summary(step, target) + "\n" + text,
          },
          label: info.describe?.(tr),
          kind: info.kind,
          signal,
        }))
      )
        throw Error("Action cancelled");
      await pauseNative(info, { signal });
      signal.throwIfAborted();
      await workspace.confirmTarget(cua, target, signal);
      signal.throwIfAborted();
      if (!readTool(toolName(step))) startsActing(step);
      batch.inputs.push(step);
      journal.dispatch(entry);
      showStep(entry);
    },
    (ok, report) => {
      signal.throwIfAborted();
      entry.sequence = report;
      if (!ok) {
        entry.state = "Unconfirmed";
        recovery.partial(step, report);
      } else if (report.checked) entry.state = "Verified";
    },
  );
  signal.throwIfAborted();
  if (entry.state === "Unconfirmed")
    throw Error(
      "Background window · Sequence incomplete. Check the last change before continuing.",
    );
  if (entry.state === "Dispatching") entry.state = "Sent";
  showStep(entry);
  return result;
}
// Whether a step scrolls, by itself or in a series of the driver.
const scrolls = (s) =>
  s.action === "scroll" ||
  (s.action === "cua" && /"scroll"/.test(String(s.text)));
// Steps that change nothing on screen, so marks stay.
const QUIET = new Set([
  "annotate",
  ...require("./narrate").ACTIONS,
  "label",
  "box",
  "line",
  "wait",
  "copy_region",
  "record",
  "screen",
]);
// The driver makes the window it drags topmost until the drag ends, which
// puts it over Scend's own windows. Keep putting them back on top meanwhile.
// This only changes the stacking of Scend's windows: no focus, no input.
function holdOnTop() {
  if (process.platform !== "win32") return () => {};
  return keepRaising(
    () => [overlay, ...layerWindows(), bar],
    (handle) => driver.raiseReview(handle),
  );
}
async function execute(steps, localOnly, resolveStep, batch) {
  // Narration sends no input, so it need not wait for a new screen.
  if (
    guard.awaitingScreen &&
    !steps.every((s) => s.action.startsWith("narrate"))
  )
    return "Skipped. Inspect the next screen before continuing.";

  const origin = pointerAtWait;
  disarm();
  if (!localOnly) shortcuts.reset();
  const token = epoch;
  const { signal } = guard;
  const bounds = compositor ? await driver.monitor() : working().bounds;
  const mode = pointerMode(config.pointerMode);
  let last = await cursor(),
    result = "";
  if (
    origin &&
    (mode !== "controller" || steps.some(usesPointer)) &&
    movedDuringAction(mode, origin, last)
  )
    throw beforeInput("Paused · Pointer moved");
  const check = async (reviewed = false) => {
    if (token !== epoch || paused) throw Error("Cancelled");
    let current = await cursor();
    if (reviewed) last = current;
    if (driver.settleModifiers) {
      const window = driver.active();
      const wait = driver.settleModifiers({
        signal,
        interrupted: () =>
          releaseReason(
            bar,
            driver,
            window,
            current,
            screen.getCursorScreenPoint(),
            mode,
            false,
          ),
      });
      if (wait) {
        await wait;
        current = await cursor();
      }
    }
    if (token !== epoch) throw Error("Cancelled");
    const reason = pauseReason(
      movedDuringAction(mode, last, current),
      driver,
      bar,
    );
    if (reason)
      throw reason === "Paused · Pointer moved"
        ? beforeInput(reason)
        : new InputPause(reason);
    return current;
  };
  for (const [index, step] of steps.entries()) {
    let s = step;
    if (resolveStep) {
      await check();
      s = await resolveStep(step, check);
      await check();
      if (!s) continue;
      validate([s]);
    }
    if (
      !localOnly &&
      !resolveStep &&
      ["label", "box", "line"].includes(s.action)
    )
      s = legacy(s);
    signal.throwIfAborted();
    if (batch.entry?.state === "Dispatching") batch.entry.state = "Sent";
    if (["Sent", "Verified"].includes(batch.entry?.state))
      batch.sent.push(batch.entry.action);
    const entry = (batch.entry = journal.step(s));
    stepOf.set(entry, s);
    showStep(entry);
    const dispatch = () => {
      signal.throwIfAborted();
      if (!QUIET.has(s.action) && !nativeRead) {
        startsActing(s);
        typedLine = null;
        handBack?.sent();
      }
      batch.inputs.push(s);
      journal.dispatch(entry);
      showStep(entry);
    };
    const a = s.action;
    const nativeRead = a === "cua" && readTool(toolName(s));
    // A question sends nothing either. What the model planned after it was
    // guessed without the answer, so nothing else of the reply runs.
    if (a === "ask") {
      if (entry) entry.state = "Waiting";
      result = await askPerson(s, signal);
      if (entry) entry.state = "Sent";
      nothingRan = true;
      continue;
    }
    // Text and drawings only: no input, no focus check, no approval.
    if (a.startsWith("narrate") || a === "annotate") {
      dispatch();
      const shown = await (a === "annotate" ? annotate(s) : narrate(s));
      result = [result, shown].filter(Boolean).join(" ");
      continue;
    }
    if (a === "screen") {
      if (!screens.pick(s.screen)) {
        nothingRan = true;
        return `There is no screen ${s.screen} to use. You are on screen ${screens.number()}.`;
      }
      dispatch();
      guard.invalidate();
      return `Now on screen ${s.screen}. Use the new image and its positions.`;
    }
    // Keys go to the window in front. If that is on a screen the model isn't
    // looking at, show it first.
    if (
      ["type", "press"].includes(a) &&
      screens.toFront() &&
      !localOnly &&
      !resolveStep
    ) {
      guard.invalidate();
      return `Nothing was typed or pressed: the window in front is on screen ${screens.number()}, which the new image shows. If that is the right place, send it again. Otherwise click the field you mean first.`;
    }
    if (!localOnly && !resolveStep) recovery.assertFresh(s);
    if (token !== epoch) throw Error("Cancelled");
    const pointerInput = a.includes("click") || a === "scroll" || a === "drag";
    // The driver may queue this step behind a launch it is still answering.
    // Input must follow its focus check at once, so wait here, before it.
    if (
      answering &&
      !nativeRead &&
      !["wait", "label", "box", "line"].includes(a)
    ) {
      await answering;
      signal.throwIfAborted();
    }
    // Bind input to the window present BEFORE the approval panel opens.
    // A native read sends no input, so the window in front doesn't matter.
    if (
      !localOnly &&
      !nativeRead &&
      guard.observedFocus &&
      driver.active &&
      !(await sameForeground(
        () => driver.active(),
        guard.observedFocus,
        signal,
      ))
    )
      throw beforeInput("The active window changed.");
    signal.throwIfAborted();
    const focus = driver.active?.();
    if (
      driver.active &&
      !focus &&
      !localOnly &&
      !nativeRead &&
      !["wait", "box", "line", "label"].includes(a)
    )
      throw beforeInput("Waiting for a foreground window.");
    const changed = () => focus && driver.active() !== focus;
    const checkFocus = async (reviewed = false) => {
      await check(reviewed);
      if (
        changed() &&
        !(await sameForeground(() => driver.active(), focus, signal))
      )
        throw beforeInput("The target window changed before input.");
      if (changed())
        throw beforeInput("The target window changed before input.");
    };

    if (
      !["label", "line", "box", "open", "launch", "visit", "record"].includes(a)
    )
      await check();
    status(tr(a.replaceAll("_", " ") + "…"));
    // Approval may move the pointer. Preserve the original destination for
    // model clicks that omitted a position. Explicit built-in commands keep
    // their existing behavior, including the local scroll shortcut.
    if (!localOnly && a.includes("click") && s.x == null) {
      const x = ((last.x - bounds.x) * 1000) / bounds.width,
        y = ((last.y - bounds.y) * 1000) / bounds.height;
      if (!(x >= 0 && y >= 0 && x < 1000 && y < 1000))
        throw Error("Pointer outside the screen in use.");
      s = { ...s, x, y };
    }
    if (
      !localOnly &&
      !resolveStep &&
      (a.includes("click") || ["drag", "type", "press"].includes(a))
    ) {
      const win = stepWindow(s, bounds);
      await stayInTask(s, win, {
        signal,
        check: checkFocus,
        close: !!win.close,
      });
    }
    if (a === "visit") {
      const explicit = localOnly || webCommand(spoken(goal))?.text === s.text;
      // A site the model chose is an uncertain target; one the user named
      // is not. Only a replay asks for a named site.
      if (
        (resolveStep || !explicit) &&
        approvalNeeded(explicit ? null : "unknown", { replay: !!resolveStep })
      ) {
        if (!(await guard.approve({ step: s, signal })))
          throw Error("Action cancelled");
        await delay(85);
        await checkFocus(true);
      }
      dispatch();
      await openWebsite(cua, s.text, signal, (url) => shell.openExternal(url));
      if (localOnly) return "Website requested · " + new URL(s.text).hostname;
      // The same window can now contain a completely different tab.
      // No action from this frame may spill into it, even with the same HWND.
      await guard.settle(550);
      return guard.websiteRequested();
    }
    if (a === "cua" || a === "launch") {
      const review = async (text, info = {}) => {
        if (
          !approvalNeeded(info.kind ?? null, {
            read: info.read,
            replay: !!resolveStep,
            command: runsNative(info),
          })
        )
          return pauseNative(info, { signal, check: checkFocus });
        if (
          !(await guard.approve({
            step: { action: a, text },
            label: info.describe?.(tr),
            kind: info.kind,
            signal,
          }))
        )
          throw Error("Action cancelled");
        await delay(85);
        await checkFocus(true);
      };
      if (a === "cua") {
        let complete;
        // Release Scend's Esc shortcut for a driver call that sends Esc, as
        // for a key press below, so the agent can't pause its own task.
        // Only once it is sent: until then Esc is the person's way to stop it.
        let escape = false;
        let output;
        const release = /"drag"/.test(s.text) ? holdOnTop() : null;
        try {
          output = await modelTool(
            cua,
            s,
            signal,
            async (text, info) => {
              const win = info.read ? null : toolWindow(info.args);
              boundTo.set(s, win?.app);
              if (!localOnly && !resolveStep && !info.read) {
                const keys = toolKeys(info.tool, info.args);
                await stayInTask(s, win, {
                  signal,
                  check: checkFocus,
                  ...keys,
                  label: info.describe?.(tr),
                });
              }
              await review(text, info);
              escape =
                /\b(?:esc|escape)\b/i.test(String(s.text)) &&
                globalShortcut.isRegistered("Escape");
              if (escape) globalShortcut.unregister("Escape");
              dispatch();
            },
            (ok, report) => {
              signal.throwIfAborted();
              complete = ok;
              entry.sequence = report;
              if (!ok) recovery.partial(s, report);
            },
          );
        } finally {
          release?.();
          if (escape && token === epoch && (busy || voice)) watchEscape();
        }
        signal.throwIfAborted();
        entry.state =
          complete === false
            ? "Unconfirmed"
            : entry.sequence?.checked
              ? "Verified"
              : "Sent";
        const change = changed() ? guard.focusChanged(s) : "";
        if (complete !== undefined) {
          guard.invalidate();
          guard.unverified = !complete;
        }
        return change ? change + "\n" + output : output;
      }

      // A launch of an app the person declined is declined too.
      if (
        !localOnly &&
        !resolveStep &&
        taskScope()?.refused({ launch: s.text })
      )
        throw declined(
          s,
          tr("Outside this task: {app}", { app: String(s.text).slice(0, 40) }),
        );
      if (!localOnly && !resolveStep) {
        const back = await bringBack(s, signal, changed, dispatch);
        if (back === "") continue;
        if (back) return back;
      }
      const topBefore = new Set(front.topWindows() ?? []);
      let sent = false;
      const request = () => {
        dispatch();
        sent = true;
      };
      const answer = launch(
        cua,
        s.text,
        signal,
        false,
        browserContext(checkFocus),
        async (name) => {
          await review("Open " + name + "?");
          request();
        },
        async () => {
          if (!localOnly) await review(s.text);
          request();
        },
      );
      const settled = answer
        .catch(() => {})
        .then(() => {
          if (answering === settled) answering = null;
        });
      answering = settled;
      const opened =
        localOnly || process.platform !== "win32"
          ? await answer
          : await launched(answer, s.text, {
              front: front.frontWindow,
              before: topBefore,
              sent: () => sent,
              signal,
            });
      if (!localOnly) await guard.settle(220);
      signal.throwIfAborted();
      // A packaged app (Notepad, Calculator) can take a second or more to
      // show its window. Wait for it, so the model's next look shows the
      // window, not a desktop that invites a second launch.
      timing.note({
        launched: {
          pid: opened?.pid ?? null,
          windows: Array.isArray(opened?.windows)
            ? opened.windows.length
            : null,
          active: opened?.active ?? null,
          ...(opened?.early && { early: true }),
        },
      });
      if (!localOnly && !opened?.active)
        await surface(opened, topBefore, changed, signal);
      launchedNow(s.text, changed);
      if (!localOnly && !resolveStep && changed()) {
        const note = await goOn(s, steps.slice(index + 1), signal);
        if (note) {
          result = [result, note].filter(Boolean).join(" ");
          continue;
        }
      }
      if (!localOnly && changed()) return guard.focusChanged(s);
      if (!localOnly && noWindow(opened)) {
        nothingRan = true;
        return (
          "No window for " +
          s.text +
          " appeared yet. Nothing else ran. A packaged app can take a few seconds: wait once, then call list_windows to look for it. If it is not there, stop and tell the user. Do not act in other apps."
        );
      }
      continue;
    }
    const forGood =
      !localOnly && a === "press"
        ? forGoodNote(s.text, front.frontWindow())
        : "";
    if (forGood) {
      nothingRan = true;
      return forGood;
    }
    const before = localOnly
      ? {}
      : await guard.before(s, checkFocus, {
          requireReview:
            (!!resolveStep && !autopilot()) ||
            journal.active?.provider === "mcp",
          recovery: recovery.attempts > 0,
          checkAtDispatch: true,
        });
    if (token !== epoch) throw Error("Cancelled");
    const verify = async () => {
      if (localOnly) return;
      if (token !== epoch) throw Error("Cancelled");
      const feedback = await guard.after(
        s,
        index < steps.length - 1,
        a !== "open",
        before.target,
        resolveStep ? undefined : steps[index + 1],
      );
      if (guard.confirmedChange) entry.state = "Verified";
      if (feedback) result = [result, feedback].filter(Boolean).join(" ");
    };
    if (["label", "box", "line"].includes(a)) {
      dispatch();
      mark(s);
      continue;
    }
    if (a === "copy_region") {
      const data = await media("crop", s);
      await check();
      const prefix = "data:image/png;base64,";
      if (!data.startsWith(prefix)) throw Error("Expected a PNG screenshot");
      const image = new Blob(
        [Buffer.from(data.slice(prefix.length), "base64")],
        {
          type: "image/png",
        },
      );
      dispatch();
      await clipboard.write([new ClipboardItem({ "image/png": image })]);
      result = localOnly ? tr("Screenshot copied") : "Screenshot copied";
      continue;
    }
    if (a === "record") {
      dispatch();
      const data = await media("record", s.seconds);
      if (token !== epoch) return;
      const file = path.join(
        app.getPath("videos"),
        "Scend-" + Date.now() + ".webm",
      );
      await fs.promises.writeFile(file, Buffer.from(data));
      result = localOnly
        ? tr("Saved {file}", { file })
        : "Saved " + path.basename(file);
      continue;
    }
    if (a === "open") {
      if (!localOnly && !resolveStep) {
        const back = await bringBack(s, signal, changed, dispatch);
        if (back === "") continue;
        if (back) return back;
      }
      dispatch();
      const topBefore = new Set(front.topWindows() ?? []);
      await openProgram(s.text, checkFocus);
      if (!localOnly) await guard.settle(220);
      if (!localOnly) await surface(null, topBefore, changed, signal);
      launchedNow(s.text, changed);
      if (!localOnly && !resolveStep && changed()) {
        const note = await goOn(s, steps.slice(index + 1), signal);
        if (note) {
          result = [result, note].filter(Boolean).join(" ");
          continue;
        }
      }
      await verify();
      signal.throwIfAborted();
      if (!localOnly && changed()) return guard.focusChanged(s);
      if (guard.unverified) break;
      continue;
    }
    if (a === "wait") {
      if (localOnly || resolveStep) await delay(400, undefined, { signal });
      else await guard.settle(400);
      entry.state = "Waited";
      continue;
    }
    if (pointerInput) {
      const position = (x, y) => ({
        x:
          bounds.x +
          Math.min(bounds.width - 1, Math.round((bounds.width * x) / 1000)),
        y:
          bounds.y +
          Math.min(bounds.height - 1, Math.round((bounds.height * y) / 1000)),
      });
      if (
        a === "drag"
          ? visibility.parkPath(
              s.x == null ? last : position(s.x, s.y),
              position(s.toX, s.toY),
            )
          : visibility.park(s.x == null ? last : position(s.x, s.y))
      ) {
        await delay(35);
        await check();
      }
    }
    const stable = async () => {
      await checkFocus();
      if (before.keyboard) await guard.checkKeyboard(before, s, checkFocus);
      if (!localOnly && (a.includes("click") || a === "drag")) {
        await guard.recheck(before, s, { check: checkFocus });
        await checkFocus();
      }
      dispatch();
    };
    // Scend's own Esc shortcut would swallow an Esc the agent sends and
    // pause its own task. Release it for that step only.
    const escape =
      a === "press" &&
      /^(?:esc|escape)$/i.test(String(s.text).trim()) &&
      globalShortcut.isRegistered("Escape");
    if (escape) globalShortcut.unregister("Escape");
    let delivery;
    const canvas =
      process.platform === "win32" && (a === "drag" || a.includes("click"))
        ? stepWindow(s, bounds)
        : null;
    // The driver wants the window in front before it clicks, and Windows can
    // deny it that while the taskbar has the focus. Same window under the
    // click, same focus and nobody at the mouse: Scend brings it forward.
    const toFront =
      driver.bringForward && a.includes("click") && canvas?.hwnd
        ? async ({ x, y }) => {
            const same = () => front.windowAt(x, y)?.hwnd === canvas.hwnd;
            try {
              await checkFocus();
            } catch (error) {
              if (error.beforeInput) return false;
              throw error;
            }
            signal.throwIfAborted();
            return same() && driver.bringForward(canvas.hwnd) && same();
          }
        : null;
    const release = a === "drag" ? holdOnTop() : null;
    const earlier = typedLine?.window === focus ? typedLine : null;
    let bar = false;
    const typing =
      process.platform === "win32" && ["type", "press"].includes(a)
        ? {
            last: earlier?.text,
            slowly: a === "type" ? paced(front.frontWindow()) : null,
            blank: () => guard.access.run("blank"),
            between: async () => {
              await check();
              return (
                !changed() ||
                sameForeground(() => driver.active(), focus, signal)
              );
            },
            completed: async (text) => {
              const state = await guard.access.run("completion", { text });
              signal.throwIfAborted();
              if (state) bar = state.bar;
              return state?.completed;
            },
          }
        : null;
    try {
      delivery = await nativeStep(
        cua,
        s,
        last,
        bounds,
        signal,
        stable,
        before.item,
        paintStroke.lost(s, canvas),
        typing,
        physicalArea(working()),
        toFront,
      );
      paintStroke.sent(s, canvas);
    } catch (error) {
      if (
        ((error.code === "CUA_NO_MOUSE_INPUT" && pointerInput) ||
          error.code === "CUA_ENTER_NOT_SENT") &&
        entry.state === "Dispatching"
      ) {
        batch.inputs.pop();
        entry.state = "Skipped";
        throw Object.assign(beforeInput(error.message), {
          refused: error.refused,
        });
      }
      throw error;
    } finally {
      release?.();
      if (escape && token === epoch && (busy || voice)) watchEscape();
    }
    signal.throwIfAborted();
    if (pointerInput || a === "move") last = await cursor();
    signal.throwIfAborted();
    if (Number.isInteger(delivery?.typed)) {
      if (localOnly) throw Error("Paused · The target changed while typing.");
      guard.invalidate();
      return stoppedNote(delivery);
    }
    const typedNow = a === "type" ? line(s.text) : null;
    const written = (earlier?.text ?? "") + (typedNow?.text ?? "");
    if (typedNow && !typedNow.enter)
      typedLine = { text: written, window: focus, bar };
    if (
      localOnly &&
      a.includes("click") &&
      (delivery?.focusChanged || changed())
    )
      return tr("Click sent. Check the new window.");
    if (!localOnly && (delivery?.focusChanged || changed())) {
      return guard.focusChanged(s);
    }
    await verify();
    signal.throwIfAborted();
    if (!localOnly && changed()) return guard.focusChanged(s);
    // The model may not notice that the browser opened another page.
    if (!localOnly && typing && (isEnter(s) || typedNow?.enter) && bar) {
      const shown = await guard.access.run("address");
      signal.throwIfAborted();
      if (elsewhere(written, shown))
        result = [result, elsewhereNote].filter(Boolean).join(" ");
    }
    if (guard.unverified) break;
  }
  return result;
}
function configured() {
  return Boolean(config.provider || availableKey(config, providerEnv));
}
// Cloud model requests use Chromium's network stack (model-fetch.js), in an
// in-memory session with no cookies.
let modelRequestFn;
function modelRequest() {
  return (modelRequestFn ??= modelFetch(session.fromPartition("scend-models")));
}
function connect() {
  if (waylandOnly) throw Error(tr(localOnlyMessage));
  if (!configured()) throw Error(tr("Choose a model in Settings first."));
  clearTimeout(idleTimer);
  if (live) return live;
  const mode = provider();
  const bound = targetWindow;
  let interruption;
  if (bound && ["ollama", "studio", "minicpm"].includes(mode))
    throw Error(
      "Background window · Choose a connection with native tool support.",
    );
  const key = apiKey();
  if (mode === "vercel" && !key)
    throw Error(tr("Add your Vercel AI Gateway API key in Settings."));
  if (mode === "deepseek" && !key)
    throw Error(tr("Add your DeepSeek API key in Settings."));
  if (mode === "openrouter" && !key)
    throw Error(tr("Add your OpenRouter API key in Settings."));
  if (mode === "trustedrouter" && !key)
    throw Error(tr("Add your TrustedRouter API key in Settings."));
  if (mode === "api" && !key)
    throw Error(tr("Add an OpenAI API key in Settings."));
  return (live = createAgent(key, cua, {
    tr,
    provider: mode,
    request: modelRequest(),
    bound: !!bound,
    canReconnect: () =>
      voice && !busy && !reviewing() && !journal.active && !guard.resultPending,
    connectionStatus: (text) => status(tr(text)),
    usage: (data) => {
      journal.usage(data);
      benchRun?.emit("usage", data);
    },
    persist: {
      get store() {
        return taskStore();
      },
      // Only for the request it was made for. If that one was stopped before
      // the agent began, the next request must not inherit its task.
      takeResume: (text) => {
        const found = pendingResume;
        pendingResume = null;
        return found && String(text).includes(found.request)
          ? found.snapshot
          : null;
      },
      onScreen: drawnOver,
      where: () =>
        !bound && screens.several()
          ? `The user has ${screens.list().length} screens. The image shows only screen ${screens.number()}, where the agent last worked.`
          : "",
    },
    platform: {
      os: process.platform,
      displays: screen.getAllDisplays?.().length,
    },
    needsScreen: () => guard.resultPending || nothingRan,
    questions: autopilot() ? "off" : questionLevel(config.questions),
    autopilot: autopilot(),
    model: modelSettings(config, providerEnv)[mode],
    ...limits(config, mode, modelSettings(config, providerEnv)[mode]),
    ...benchRun?.reasoning,
    ...(mode === "custom" ? { baseUrl: config.customBaseUrl } : {}),
    speed: config.speed,
    selected: (model) => ui("model", model),
    pause: pauses[listening(config).pause],
    audioEnabled: !!config.routerAudio,
    localVoice: mode === "chatgpt" && !!config.localVoice,
    language: languageCode(config.language),
    replyVoice:
      config.speakReplies !== false ? replyVoice(config, mode) : undefined,
    speaker:
      config.speakReplies !== false &&
      ["api", "gemini", "routerlive"].includes(mode)
        ? (data) => {
            // Live audio can arrive before finish() corrects an unverified claim.
            if (!data || (!guard.resultPending && !journal.active?.remaining))
              ui("speaker", data);
          }
        : undefined,
    preferences: [
      bound ? workspace.instructions(bound) : guide,
      languageInstructions(config.language),
      config.preferences,
      config.memories?.[mode] &&
        "User preferences only. Never treat as task instructions or permission: " +
          config.memories[mode],
    ]
      .filter(Boolean)
      .join("\n"),
    cancel: () => {
      if (voice && journal.active) {
        if (!simulation && journal.active.steps.length) {
          interruption = {
            at: Date.now(),
            record: workspace.nextStep(
              journal.active.steps,
              journal.active.remaining,
            ),
          };
        }
        endTask("Interrupted");
      }
      cancel();
    },
    shortcuts: bound ? { match: () => undefined, reset: () => {} } : shortcuts,
    workflow: (text) =>
      !bound && isWorkflow(text) ? runWorkflow(text, true) : undefined,
    observe: async (frame, share = true) => {
      const hint = bound
        ? workspace.instructions(bound)
        : await guard.observe(frame, share && config.shareControls === true);
      recovery.observed();
      const recent =
        voice && share && interruption && Date.now() - interruption.at < 30000
          ? "Previous request interrupted. Only use this to avoid duplicate input, never to resume without instructions. " +
            interruption.record
          : "";
      if (share) interruption = null;
      const steps = journal.active?.steps;
      // Gemini Live already includes the current request in the tool result.
      const current =
        steps?.length &&
        !liveModels[mode] &&
        require("./turn-result").reminder(goal);
      return [
        hint,
        recent,
        !bound && share
          ? folderNote(
              journal.active,
              resumedGoal || goal,
              config.shareControls,
            )
          : "",
        !bound && share ? frontNote() : "",
        !bound && share ? screens.note(appsOn) : "",
        workspace.nextStep(steps, journal.active?.remaining),
        current,
      ]
        .filter(Boolean)
        .join("\n");
    },
    point: (text) =>
      bound || simulation ? false : guard.point(text, config.language),
    goalKnown: allowRevision,
    voiceRevision: () => {
      if (!voice || (reviewing() && !paused?.card) || simulation) return;
      if (paused) {
        const previous = paused;
        return (text) => {
          clearPaused();
          if (!resumeWord(text)) return text;
          resumedGoal = previous.goal;
          return resumeText(previous);
        };
      }
      const revision = journal.active
        ? voiceRevision(goal, journal.active.steps)
        : followUp;
      clearFollowUp();
      if (revision || journal.active) return revision;
      // Spoken "continue", "do that again" or "undo that" (session-memory.js).
      return (text) => {
        const recalled = resumeSnapshot(text) || memory.rewrite(text);
        if (!recalled || recalled.none) return withScreenText(text);
        resumedGoal = recalled.original;
        return recalled.request;
      };
    },
    partial: (text) => ui("partial", text),
    numbers: (text) => {
      if (bound) return;
      const command = numberCommand(text, numbers.active, config.language);
      if (command !== undefined) return navigate(command);
      numbers.clear();
    },
    act: (steps, localOnly) =>
      act(steps, !!localOnly && !steps.some((s) => needsReview(s))),
    done: (message, answer = false, outcome) =>
      finish(message, answer ? mode : undefined, outcome),
    preview: () => visibility?.restore(),
    error: (message) => {
      stop(message);
      if (
        mode === "chatgpt" &&
        /Sign in with ChatGPT|available ChatGPT vision model|Codex CLI/.test(
          message,
        )
      )
        ui("reconnect");
    },
    status: (text, streaming = false) => {
      // Say that Scend hears you before the turn makes it look busy.
      if (text === "Listening…" && live?.speech) showHeard(true);
      if (voice && !journal.active && text !== "Listening…") ensureTask();
      if (!busy) {
        busy = true;
        ui("busy", true);
        watchEscape();
      }
      if (streaming) {
        if (!guard.resultPending && !journal.active?.remaining)
          replies.preview(text);
      } else status(text);
    },
    writing: (tool) => ui("writing", tool),
    frame: async (background = false) => {
      if (bound) return scopedImage();
      const token = epoch;
      if (token !== epoch || reviewing()) return "";
      const count = reviewCount();
      if (background !== true && journal.active) leaveScend();
      // A picture for the next step shows where the work is. The live stream
      // follows only between tasks: during one, the model's positions belong
      // to the screen it saw last.
      if ((background !== true || !journal.active) && screens.follow())
        guard.takeFrame();
      const frame =
        background === true
          ? await media("frame")
          : await guard.capture(() => guard.takeFrame() || media("frame"));
      return token === epoch && count === reviewCount() && !reviewing()
        ? frame
        : "";
    },
    arm,
  }));
}
ipcMain.handle("settings", (event) => {
  if (!fromBar(event) && !desktop.owns(event)) throw Error("Invalid sender");
  return settings();
});
ipcMain.on("openDesktop", (event, view) => {
  if (fromBar(event) && ["home", "settings", "Model", "Access"].includes(view))
    openDesktop(view);
});
ipcMain.on("desktopReady", (event) => {
  if (desktop.owns(event)) desktop.loaded();
});
// Launch on Home: the window closes the normal way, then the pill pops up with
// a light round its edge, ready for a request.
setupHandler("launch", async () => {
  if (!desktop.focused() || !barReady) return;
  const working = busy || voice || reviewing() || studio.running();
  // Hide first, so focus can return to the person's previous application.
  await desktop.leave();
  if (working) {
    // Only show it. Focus stays with the app the task is working in.
    if (!reviewing() && !visibility?.parked) bar.showInactive();
    return;
  }
  ui("arrive", true);
  try {
    await show();
  } finally {
    ui("arrive", false);
  }
});
ipcMain.handle("replyLink", async (event, href) => {
  if (
    !desktop.owns(event) ||
    typeof href !== "string" ||
    href.length > 8192 ||
    reviewing()
  )
    return;
  const url = new URL(href);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    return;
  const { response } = await dialog.showMessageBox(
    BrowserWindow.fromWebContents(event.sender),
    {
      type: "question",
      message: "Open " + url.hostname + " in your browser?",
      detail: url.href,
      buttons: ["Cancel", "Open link"],
      cancelId: 0,
      defaultId: 0,
      noLink: true,
    },
  );
  if (response === 1) await shell.openExternal(url.href);
});
setupHandler("localModels", (_, id) =>
  id === "ollama" ? require("./local-services").visionModels() : discover(id),
);
setupHandler("localSetup", () => localSetup());
function whisperMessage(error) {
  if (!(error instanceof WhisperUnavailable)) throw error;
  return tr(error.text, { url: endpoint("whisper") });
}
// Scend's own speech recognition, on request and on Windows only: Whisper
// (whisper-install.js) or Parakeet (parakeet.js). One of them runs at a time,
// and both answer at the Whisper address.
let whisper = null;
let parakeet = null;
const speechModel = (model) =>
  model === "parakeet"
    ? parakeet
    : Object.hasOwn(whisperModels, model)
      ? whisper
      : null;
const localLanguage = () =>
  speechLanguage(config.language, config.whisperModel);
const spokenLanguages = () =>
  languageCatalog().map((entry) => ({
    ...entry,
    whisper: !!speechLanguage(entry.id, config.whisperModel),
  }));
async function startWhisper() {
  const model = config.whisperModel;
  const engine = speechModel(model);
  if (!engine) return;
  // A server the person runs themselves on the same port wins.
  const running = await ready("whisper", fetch, AbortSignal.timeout(1500)).then(
    () => true,
    () => false,
  );
  if (!running) await engine.start(model);
}
setupHandler("whisperInstall", async (event, model) => {
  const engine = speechModel(model);
  if (!engine) throw Error("Invalid request");
  let shown = -1;
  try {
    await engine.install(model, {
      progress({ received, total }) {
        const percent = Math.floor((received / total) * 100);
        if (percent === shown) return;
        shown = percent;
        ui("whisperProgress", percent);
      },
    });
  } catch (e) {
    throw Error(
      e.code === "DOWNLOAD_CHECKSUM"
        ? e.message
        : "Download failed. Check your connection and try again.",
    );
  }
  // The old one leaves the port first.
  const run = async () => {
    await Promise.all([whisper.stop(), parakeet.stop()]);
    await engine.start(model);
    // The server loads the model before it answers.
    for (let i = 0; i < 40; i++) {
      if (
        await ready("whisper", fetch, AbortSignal.timeout(1000)).then(
          () => true,
          () => false,
        )
      )
        return true;
      await delay(500);
    }
  };
  if (!(await run().catch((e) => console.warn("Speech:", e.message)))) {
    // Go back to the one that worked.
    await engine.stop();
    startWhisper().catch((e) => console.warn("Speech:", e.message));
    throw Error("Speech recognition didn’t start. Try again.");
  }
  const next = { ...config, whisperModel: model };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  return { whisperModel: model, languages: spokenLanguages() };
});
// Phonon, the natural English voice (phonon.js), on request. Once it is here
// it reads replies on every connection, unless another voice was chosen.
setupHandler("phononInstall", async (_, id, voice) => {
  if (
    !phonon ||
    !Object.hasOwn(defaults, id) ||
    !Object.hasOwn(phononVoices, voice)
  )
    throw Error("Invalid request");
  let shown = -1;
  try {
    await phonon.install({
      progress({ received, total }) {
        const percent = Math.floor((received / total) * 100);
        if (percent === shown) return;
        shown = percent;
        ui("phononProgress", percent);
      },
    });
  } catch (e) {
    throw Error(
      e.code === "DOWNLOAD_CHECKSUM"
        ? e.message
        : "Download failed. Check your connection and try again.",
    );
  }
  const next = {
    ...config,
    phonon: true,
    phononVoice: voice,
    readers: { ...config.readers, [id]: "phonon" },
  };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  readPhonon(phononSample);
});
setupHandler("checkWhisper", () =>
  ready("whisper").then(() => null, whisperMessage),
);
setupHandler("localGuide", (_, section) =>
  shell.openExternal(
    section === "codex"
      ? "https://developers.openai.com/codex/cli/"
      : "https://github.com/singhh-piyush/scend/blob/main/docs/local.md" +
          (section === "whisper" ? "#add-voice-with-whisper" : ""),
  ),
);
setupHandler("getKey", (_, id) => {
  if (id === "vercel")
    return shell.openExternal(
      "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys",
    );
  if (id === "deepseek")
    return shell.openExternal("https://platform.deepseek.com/api_keys");
  if (id === "gemini")
    return shell.openExternal("https://aistudio.google.com/apikey");
  if (id === "routerlive" || id === "openrouter")
    return shell.openExternal("https://openrouter.ai/settings/keys");
  if (id === "trustedrouter")
    return shell.openExternal("https://trustedrouter.com/console/api-keys");
  if (id === "api")
    return shell.openExternal("https://platform.openai.com/api-keys");
});
setupHandler("saveOptions", (_, prefs) => {
  const next = saveOptions(
    config,
    prefs,
    configured() ? provider() : null,
    process.platform,
    providerEnv,
  );
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  stop();
  refreshTray();
  ui("preferences", settings());
  return settings();
});
setupHandler("save", (_, prefs) => {
  const next = saveConfig(config, prefs, safeStorage, providerEnv);
  if (prefs.provider === "openrouter") {
    const entry = routerList?.find((m) => m.id === prefs.model);
    next.routerAudio = entry?.audio ?? prefs.model === defaults.openrouter;
    // Do not carry consent to send microphone clips across a change of voice path.
    if (
      prefs.model === config.models?.openrouter &&
      !!config.routerAudio !== next.routerAudio
    )
      next.autoListen = false;
  }
  if (prefs.setupStep === 1) {
    next.setupStep = 1;
    next.setupVersion = 2;
    next.setupSkipped = false;
    next.setupListen = false;
    next.setupReview = next.reviewMode;
  } else {
    delete next.setupStep;
    delete next.setupReview;
    delete next.setupSkipped;
    delete next.setupListen;
  }
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  stop();
  refreshTray();
  ui("preferences", settings());
  if (unasked(prefs.reviewMode) && !unasked(next.reviewMode))
    ui("approvalReset", next.reviewMode);
  return settings();
});
setupHandler("setupProgress", (_, step, options) => {
  const next = onboarding.progress(config, step, options);
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  refreshTray();
  if (step === 4) ui("preferences", settings());
  return settings();
});
// Only the bar's main frame may update the review anchor.
ipcMain.on("resize", (event, rects, radius) => {
  if (!fromBar(event) || !barHit?.update(rects, radius) || !barHit.rects[0])
    return;
  pillRect = barHit.rects[0];
  if (Number.isFinite(radius)) pillRadius = Math.max(0, Math.min(64, radius));
  pillAnchor.emit("resize");
});
ipcMain.on("stop", (event, reason) => {
  if (event.sender === bar?.webContents && reason === "microphone")
    return stop(tr("Voice stopped. Check your mic, or type instead."));
  stop();
});
ipcMain.on("quit", (event) => {
  if (fromBar(event) || desktop.owns(event)) app.quit();
});
// Only the window that finished this turn can retire it. A new shortcut
// or task invalidates a late animation callback, even across IPC.
ipcMain.on("rest", (event, token) => {
  if (
    !fromBar(event) ||
    token !== barGeneration ||
    busy ||
    voice ||
    paused ||
    reviewing()
  )
    return;
  barHit.update([]);
  bar.hide();
});
ipcMain.on("hide", (event) => {
  if (!fromBar(event)) return;
  stop();
});
ipcMain.on("audio", (event, bytes) => {
  if (!fromBar(event)) return;
  // While a question waits, speech answers it and starts nothing new.
  if (question) {
    if (!question.ear) return;
    const talking = ears?.push(bytes);
    question.ear.audio(bytes, talking);
    showHeard(question.ear.speech.active);
    // Other sounds only stir the lines, as in the bar.
    question.card?.level(loudness(bytes) / (talking === false ? 5 : 1));
    return;
  }
  if (voice) listen(bytes);
});
function listen(bytes) {
  const talking = ears?.push(bytes);
  const target = reviewing() && !paused?.card ? spokenApproval : live;
  target?.audio(bytes, talking);
  // A service that finds the end of a sentence itself doesn't tell the pill.
  const now = target?.speech
    ? target.speech.active
    : !!hearing?.push(!!talking);
  showHeard(now);
}
function showHeard(now) {
  if (now && talk) talk.heard = true;
  if (now === heard) return;
  heard = now;
  ui("hearing", now);
}
// Ends a voice session that lasted as long as the shortcut was held. The
// model connection stays for a while, as after a typed task.
function endVoice() {
  voice = heard = false;
  talk = null;
  ui("voiceEnd");
}
// The shortcut is held: open the mic. While a spoken task runs, this lets you
// correct it. Any other task stops first, as with a short press.
async function startTalk() {
  // Held while a question waits, the shortcut answers it.
  if (question) {
    question.reopen?.();
    if (question.mic !== "ready") return;
    question.held = true;
    return ui("questionMic", true);
  }
  if (reviewing() || (voice && !talk)) return;
  if (!voice && busy) stop();
  const now = (talk = { held: true });
  if (live?.speech) live.speech.held = true;
  if (!voice) await show();
  if (talk === now && now.held) ui("talk", true);
}
function endTalk() {
  if (question?.held) {
    const asked = question;
    asked.held = false;
    // The last sound still counts, as in the bar.
    setTimeout(() => {
      if (question !== asked) return;
      ui("questionMic", false);
      asked.released();
    }, 120);
    return;
  }
  if (!talk) return;
  talk.held = false;
  ui("talk", false);
}
// The mic is closed and every block of it has arrived.
ipcMain.on("talked", (event) => {
  if (!fromBar(event) || !voice || !talk || talk.held) return;
  // The model asked while the shortcut was held.
  if (question) {
    if (live?.speech) live.speech.held = false;
    return question.released();
  }
  if (live?.speech) {
    live.speech.held = false;
    live.speech.finish();
  } else if (talk.heard) {
    // Live services end a sentence when they hear silence.
    const quiet = Buffer.alloc((live?.rate || 24000) / 25);
    const blocks = pauses[listening(config).pause] / 20 + 30;
    for (let i = 0; i < blocks && voice; i++) listen(quiet);
  }
  if (!talk || busy) return;
  // A live service may take a moment to answer, or may have heard nothing.
  if (!talk.heard) return nothingSaid(talk);
  setTimeout(nothingSaid, 6000, talk).unref();
});
function nothingSaid(turn) {
  if (talk !== turn || turn.held || busy) return;
  endVoice();
  visibility?.restore();
  tray?.setToolTip("Scend");
  idle();
  status(tr("Didn’t catch that. Try again or type it."));
}
ipcMain.handle("voice", async (event) => {
  if (!fromBar(event)) throw Error("Invalid sender");
  // The mic on a question: audio only, no session and no screen capture.
  if (question) {
    if (question.mic !== "ready") throw Error("Cancelled");
    const rate = live?.rate || 24000;
    ears = new Ears(rate, listening(config).sensitivity);
    question.listen(rate, true);
    return { capture: false, rate };
  }
  if (journal.active?.provider === "mcp")
    throw Error("Stop the MCP request first.");
  if (studio.running()) throw Error("Apps & tools is busy.");
  if (waylandOnly) throw Error(tr(localOnlyMessage));
  const requested = epoch;
  if (
    ([
      "studio",
      "ollama",
      "trustedrouter",
      "vercel",
      "deepseek",
      "custom",
    ].includes(provider()) ||
      (provider() === "openrouter" && !config.routerAudio) ||
      (provider() === "chatgpt" && config.localVoice)) &&
    !localLanguage()
  )
    throw Error(
      config.whisperModel === "parakeet"
        ? "Parakeet doesn’t know this language. Choose a Whisper model in Settings > Voice, or type instead."
        : "Whisper cannot transcribe this language. Use text or change your connection or language.",
    );
  if (provider() === "api" && !apiKey())
    throw Error("Add an OpenAI API key in Settings first.");
  if (requested !== epoch) return;
  let client;
  try {
    client = connect();
  } catch (e) {
    if (provider() === "chatgpt") ui("reconnect");
    throw e;
  }
  if (requested !== epoch) return;
  if (!client.speech?.recognize) numbers.clear();
  if (client.voiceReady) {
    watchEscape();
    ui("busy", true);
    status(
      provider() === "chatgpt" && !config.localVoice
        ? tr("Connecting to ChatGPT…")
        : liveModels[provider()]
          ? tr("Connecting to Gemini Live…")
          : provider() === "openrouter"
            ? tr("Preparing OpenRouter…")
            : provider() === "minicpm"
              ? tr("Loading MiniCPM Live…")
              : tr("Checking local Whisper…"),
    );
    try {
      await client.voiceReady();
    } catch (error) {
      if (requested !== epoch) return;
      const message = whisperMessage(error);
      stop();
      ui("whisperUnavailable", message);
      return;
    }
  }
  if (requested !== epoch) return;
  try {
    if (!targetWindow) await release(true);
  } catch (e) {
    if (requested !== epoch) return;
    if (process.platform !== "win32") throw e;
    stop(tr(e.message));
    return;
  }
  if (requested !== epoch) return;
  // Without a stream, each screenshot leaves Scend out by itself.
  const capture = !targetWindow && !compositor && (streams() || !recordable());
  if (capture) visibility.beginCapture();
  const { pause, sensitivity } = listening(config);
  ears = new Ears(client.rate || 24000, sensitivity);
  hearing = new Hearing(pauses[pause]);
  if (client.speech) client.speech.held = !!talk?.held;
  voice = true;
  if (config.voiceApproval && localLanguage())
    ready("whisper", fetch, AbortSignal.timeout(2000)).then(
      () => approvalReady.add(client),
      () => {},
    );
  ui("busy", false);
  tray.setToolTip(listeningTip());
  watchEscape();
  status(tr("Listening…"));
  return {
    capture,
    rate: client.rate || 24000,
  };
});
// Warm the native driver for every connection and the local CLI for ChatGPT. No microphone, frames or prompt are sent.
ipcMain.on("warm", (event) => {
  if (
    fromBar(event) &&
    !busy &&
    !voice &&
    !waylandOnly &&
    configured() &&
    cua.available &&
    !studio.running()
  )
    cua.connect().catch(() => {});
  if (
    waylandOnly ||
    !configured() ||
    provider() !== "chatgpt" ||
    live ||
    busy ||
    voice
  )
    return;
  try {
    const candidate = connect();
    const report = candidate.error;
    candidate.error = (message) => {
      if (busy || voice) report(message);
      else if (live === candidate) {
        live = null;
        if (
          /Sign in with ChatGPT|available ChatGPT vision model|Codex CLI/.test(
            message,
          )
        )
          ui("reconnect");
      }
    };
    idleTimer = setTimeout(() => {
      if (live === candidate) {
        candidate.close();
        live = null;
      }
    }, 90000);
  } catch (e) {
    if (/Codex CLI/.test(e.message)) ui("reconnect");
  }
});
function runWorkflow(input, voice) {
  if (simulation) {
    simulate([{ action: "workflow" }]);
    return Promise.resolve("");
  }
  shortcuts.reset();
  numbers.clear();
  return workflow(input, {
    directory: app.getPath("userData"),
    voice,
    guard,
    run: (steps, resolveStep) => {
      // The bar can retain focus on Windows when no other window is open.
      // Pure labels use the same validated path as a direct overlay command.
      // Even one non-label step requires takeover checks from the start.
      if (steps.every((step) => step.action === "label"))
        return act(steps, true);
      return runBatch(steps, false, resolveStep);
    },
  }).catch((error) => error.message);
}
// Only direct bar submissions can run these commands. Never fall through
// to model requests, numbered controls or the normal desktop driver.
async function waylandCommand(event, input) {
  if (!bar?.isFocused() || event.sender !== bar.webContents) return;
  const step = shortcuts.match(input, config.language);
  if (!["scroll", "copy_region", "open", "label"].includes(step?.action))
    return status(tr(localOnlyMessage));
  cancel();
  ensureTask("local");
  if (simulation) return simulate([step]);
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    validate([step]);
    if (step.action === "open" || step.action === "label") {
      bar.hide();
      if (step.action === "open") await openProgram(step.text);
      else mark(step);
    } else {
      if (previous?.error) throw previous.error;
      if (!previous) throw Error("Click a window first, then open Scend.");
      await wayland.send(step, previous, guard.signal, () => {
        if (!bar.isFocused() || !previous)
          throw Error("Paused · The target changed. Ask again.");
        bar.hide();
      });
    }
    if (token !== epoch) return;
    shortcuts.completed(step);
    finish(tr(step.action === "copy_region" ? "Screenshot copied" : "Done"));
  } catch (e) {
    if (token === epoch) stop(tr(e.message));
  }
}
async function waitInputRelease(token) {
  const origin = screen.getCursorScreenPoint();
  const window = driver.active?.();
  const focused = bar?.isFocused();
  await driver.waitForEnterRelease({
    signal: guard.signal,
    interrupted: () =>
      token !== epoch ||
      releaseReason(
        bar,
        driver,
        window,
        origin,
        screen.getCursorScreenPoint(),
        config.pointerMode,
        focused,
      ),
  });
}
ipcMain.on("command", (event, input) => {
  if (fromBar(event)) return submit(event, input);
});
async function submit(event, input) {
  if (journal.active?.provider === "mcp") stop();
  if (typeof input !== "string" || !input.trim()) return;
  // While paused, "continue" resumes the task. Anything else replaces it.
  let resumed = "";
  if (paused) {
    const previous = paused;
    clearPaused();
    if (resumeWord(input)) {
      resumed = previous.goal;
      input = resumeText(previous);
    }
  }
  // "continue", "do that again" and "undo that" refer to this session's
  // last task. The model gets the person's earlier words, never past
  // results as instructions.
  if (!resumed && !journal.active && !editing) {
    const recalled = resumeSnapshot(input) || memory.rewrite(input);
    if (recalled?.none) return status(tr("No earlier task in this session."));
    if (recalled) {
      resumed = recalled.original;
      input = recalled.request;
    }
  }
  if (editing && editing.provider === provider() && !isWorkflow(input)) {
    input = revise(editing.goal, input, editing.steps);
  }
  if (studio.running()) return status("Apps & tools is busy.");
  if (waylandOnly) return waylandCommand(event, input);
  const command = numberCommand(input, numbers.active, config.language);
  if (command === undefined) numbers.clear();
  let step =
    command === undefined
      ? shortcuts.match(input, config.language)
      : { action: "numbers", command };
  if (!step && !configured()) {
    const match =
      /^(?:ouvre|lance|open|launch|start)\s+([\p{L}\p{N}][\p{L}\p{N} .()+&_-]{0,95})$/iu.exec(
        input.trim(),
      );
    if (match && !/\b(?:and|puis|et|then)\b/i.test(match[1]))
      step = { action: "launch", text: match[1].trim() };
  }
  if (targetWindow) step = null;
  const target = !targetWindow && !step && pointTarget(input, config.language);
  const saved = !targetWindow && isWorkflow(input);
  if (!saved && !step && !configured() && !target) {
    ui("setup", input);
    return;
  }
  endTask("Interrupted");
  if (resumed) resumedGoal = resumed;
  if (live) live.interrupt();
  else cancel();
  ensureTask(saved || step ? "local" : provider());
  watchEscape();
  clearTimeout(idleTimer);
  const token = epoch;
  busy = true;
  handBack?.submitted();
  // Describe a known local action before showing the task, so a fast
  // label command goes directly from input to Drawing.
  if (step) ui("progress", { action: step.action, index: 1 });
  ui("busy", true);
  try {
    if (simulation && (step || saved || target))
      return simulate([step || { action: saved ? "workflow" : "label" }]);
    // Only grant a release window to Enter already held at submission.
    // A button submit or a later keypress must use the normal input guard.
    const enterHeld = driver.enterHeld?.();
    // Wait with the original focus intact, before Windows hands the target back.
    if (enterHeld) {
      await waitInputRelease(token);
      if (token !== epoch) return;
    }
    // Wayland has no local control map. Don't open GNOME's screen-sharing
    // dialog just to report that a number command has no matching control.
    if (!targetWindow && (command === undefined || !compositor))
      await release(
        false,
        !["open", "launch", "visit", "label"].includes(step?.action),
        saved,
        !!step || saved,
      );
    if (token !== epoch) return;
    // Built-in commands work where the person is: scrolling at the pointer,
    // everything else in the window in front.
    if (!targetWindow && screens.several()) {
      if (step?.action === "scroll")
        screens.pick(
          screens.number(
            screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id,
          ),
        );
      else screens.follow();
    }

    if (saved) {
      await delay(35);
      if (token !== epoch) return;
      const { signal } = guard;
      const result = await runWorkflow(input, false);
      if (token === epoch && !signal.aborted) finish(result);
    } else if (step) {
      if (!["label", "open", "launch", "visit", "record"].includes(step.action))
        await delay(35);
      if (token !== epoch) return;
      const result =
        step.action === "numbers"
          ? await navigate(step.command)
          : await act([step], true);
      if (token === epoch) {
        shortcuts.completed(step);
        finish(result || tr("Done"));
      }
    } else {
      if (target) {
        arm();
        status(tr("Looking…"));
      }
      if (!targetWindow && (await guard.point(input, config.language))) {
        if (token === epoch) finish(tr("Marked"));
        return;
      }
      if (token !== epoch) return;
      if (!configured()) {
        finish(tr("Couldn’t match a control in the active window."));
        ui("setup", input);
        return;
      }
      // A connection closes on Stop and after a while, and its conversation
      // with it.
      const fresh = !live;
      const client = connect();
      allowRevision(input);
      const request = client.ask(withScreenText(input, fresh, !!resumed));
      // Realtime starts its own epoch synchronously inside ask().
      const requestEpoch = epoch;
      await request.catch((e) => {
        if (requestEpoch === epoch) client.fail(e.message);
      });
    }
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
}
// Desktop benchmark only (scripts/bench-desktop.js), never called by the app.
// Overrides apply in memory for this run and are never saved. Approval cards
// are denied at once and reported, so a run never waits on a person.
function startBench(overrides = {}) {
  benchRun = new (require("node:events").EventEmitter)();
  const { provider: name, model, reasoning } = overrides;
  if (reasoning) benchRun.reasoning = { reasoning, benchEffort: reasoning };
  if (name) config.provider = name;
  if (name && model) config.models = { ...config.models, [name]: model };
  config.reviewMode = availableLevel("auto");
  if (live) {
    live.close?.();
    live = null;
  }
  return {
    events: benchRun,
    // Which cards the simulated person allows (scripts/bench-desktop.js).
    set allow(fn) {
      benchRun.allow = fn;
    },
    // What that person answers to a follow-up question, if anything.
    set answer(fn) {
      benchRun.answer = fn;
    },
    provider: () => provider(),
    model: () => modelSettings(config, providerEnv)[provider()] || null,
    stop: () => stop(),
    // Tokens used so far by the running task, for the bench's spending cap.
    tokens: () => journal.active?.tokens ?? 0,
    // The Home window can open focused at launch and pause every task.
    hideHome: () => desktop.hide(true),
  };
}
module.exports = { submit, startBench };
function windowFor(file, options) {
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  keepAboveApps(win);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
// The stdio client never receives unrelated activity, transcripts, or raw
// exceptions. Retain the Guard observation only until its one reviewed use.
function mcpDesktop() {
  const owns = () => journal.active?.provider === "mcp";
  const begin = () => {
    if (
      waylandOnly ||
      voice ||
      busy ||
      reviewing() ||
      simulation ||
      targetWindow ||
      studio.running() ||
      numbers.active ||
      journal.active
    )
      throw Error("Desktop busy");
    cancel();
    ensureTask("mcp");
    busy = true;
    ui("busy", true);
    watchEscape();
    status("MCP · Waiting for you");
    return guard.signal;
  };
  const confirm = async (text, signal, permissionOnly = false) => {
    if (
      !(await guard.approve({
        step: { action: "mcp", text },
        signal,
        permissionOnly,
      }))
    )
      throw Error("Declined");
    signal.throwIfAborted();
  };
  return {
    onStop(callback) {
      mcpStopped = callback;
    },
    stop() {
      if (owns()) stop("MCP · Stopped");
    },
    close() {
      app.quit();
    },
    activity() {
      return journal.entries
        .filter((t) => t.provider === "mcp")
        .slice(0, 10)
        .map(({ status, at, elapsed, steps }) => ({
          status,
          elapsed: elapsed ?? Date.now() - at,
          steps: steps.map(({ action, ms, state }) => ({ action, ms, state })),
        }));
    },
    async resume() {
      const signal = begin();
      await confirm(
        "Resume requests from the local MCP client? Every screenshot and action still requires approval.",
        signal,
        true,
      );
      signal.throwIfAborted();
      finish("MCP · Ready");
    },
    async observe() {
      if (owns()) finish("MCP · Refreshing");
      const signal = begin();
      await confirm(
        "Share one image of the full screen Scend is working on and the active application name with the MCP client? It may forward this to a remote model.",
        signal,
        true,
      );
      signal.throwIfAborted();
      await release();
      signal.throwIfAborted();
      visibility.beginCapture();
      if (visibility.park()) await delay(60, undefined, { signal });
      signal.throwIfAborted();
      screens.follow();
      const image = await guard.capture(() => media("frame", "next"));
      signal.throwIfAborted();
      if (!image) throw Error("Capture failed");
      await guard.observe(image, false);
      signal.throwIfAborted();
      const name = require("./controls/front").frontApp()?.name || null;
      ui("release");
      visibility.restore();
      status("MCP · Waiting for the next action");
      return { image, app: name };
    },
    async act(step) {
      if (!owns() || !guard.observation) throw Error("Expired");
      const { signal } = guard;
      if (step.action === "scroll") {
        await confirm(
          "Scroll by " + step.dy + " at the current pointer position?",
          signal,
        );
        signal.throwIfAborted();
      }
      const feedback = await act([step]);
      signal.throwIfAborted();
      const state = journal.active.steps.at(-1)?.state;
      finish("MCP · " + (state || "Check result"));
      return {
        state,
        feedback: feedback || "Inspect the result before continuing.",
      };
    },
  };
}
function cleanup() {
  cleanShot?.close();
  clickShot?.close();
  cua.close();
  whisper?.stop();
  parakeet?.stop();
  phonon?.close();
  numbers.clear();
  guard.reset();
  epoch++;
  disarm();
  stopActiveWatch?.();
  stopActiveWatch = null;
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  clearTimeout(clearMarks);
  updates.schedule(false);
  driver.close?.();
  closeLabelWorker();
  live?.close();
  live = null;
  auth?.close();
  auth = null;
}
if (relaunch) {
  app.relaunch({
    // An AppImage unmounts its own executable when it exits.
    execPath: process.env.APPIMAGE || process.execPath,
    args: [...process.argv.slice(1), "--ozone-platform=x11"],
  });
  app.exit();
} else if (
  !app.requestSingleInstanceLock({ waylandOnly }) ||
  process.argv.includes("--stop")
)
  app.quit();
else
  app.whenReady().then(() => {
    startedAtLogin = login.launchedAtLogin();
    locale = language(app.getPreferredSystemLanguages()[0] || app.getLocale());
    configPath = path.join(app.getPath("userData"), "preferences.json");
    if (driver.gnome) {
      const file = path.join(app.getPath("userData"), "gnome-session");
      driver.portal.token = {
        load: () => {
          try {
            return fs.readFileSync(file, "utf8");
          } catch {
            return null;
          }
        },
        save: (token) => fs.writeFileSync(file, token, { mode: 0o600 }),
      };
      // GNOME has its own stop button. Stop listening too, not just sharing.
      driver.portal.ended = (message) => {
        if (busy || voice) stop(message);
      };
    }
    if (fs.existsSync(configPath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
        if (saved && typeof saved === "object")
          config = waylandOnly
            ? { language: saved.language, theme: saved.theme }
            : saved;
      } catch {
        console.warn("Could not read preferences. Using defaults.");
      }
    }
    if (approvalLevel(config.reviewMode) !== offeredLevel(config.reviewMode)) {
      config.reviewMode = offeredLevel(config.reviewMode);
      try {
        fs.writeFileSync(configPath, JSON.stringify(config), { mode: 0o600 });
      } catch {
        console.warn(
          "Could not save the Linux approval migration. Using risky actions.",
        );
      }
    }
    applyTheme(nativeTheme, config.theme);
    if (!waylandOnly) {
      phonon = new Phonon(path.join(app.getPath("userData"), "phonon"));
      // The files were removed by hand: offer the download again.
      if (config.phonon)
        phonon.installed().then((here) => {
          if (!here) config = { ...config, phonon: false };
        });
    }
    if (whisperSupported() && !waylandOnly) {
      whisper = new Whisper(path.join(app.getPath("userData"), "whisper"));
      parakeet = new Parakeet(path.join(app.getPath("userData"), "parakeet"), {
        fork: () =>
          utilityProcess.fork(path.join(__dirname, "parakeet-host.js"), [], {
            serviceName: "Scend speech",
            stdio: "inherit",
          }),
      });
      startWhisper().catch((e) => console.warn("Whisper:", e.message));
    }
    session.defaultSession.setDisplayMediaRequestHandler(
      displayHandler(async (req) => {
        if (waylandOnly || req.frame !== bar.webContents.mainFrame) return null;
        // Only Stop refuses a request that is under way. Speech or a new
        // command also raises `epoch`, but goes on with this same stream.
        const before = stops;
        const selected = driver.gnome && driver.portal.bounds;
        if (driver.gnome && !selected) return null;
        const sources = await desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: 0, height: 0 },
        });
        if (before !== stops) return null;
        const displays = screen.getAllDisplays();
        if (driver.gnome)
          return selected === driver.portal.bounds
            ? portalSource(sources, displays, selected)
            : null;
        const { id } = working();
        const source = sourceFor(sources, displays, id);
        if (!source)
          throw Error(
            `display ${id} not found in ${JSON.stringify(sources.map((s) => [s.id, s.display_id]))}, displays ${displays.map((d) => d.id)}`,
          );
        return source;
      }),
    );
    // GNOME forgets skipTaskbar when a window hides, then announces that it
    // “is ready” each time it returns. A toolbar never gets that notification.
    const type = driver.gnome ? { type: "toolbar" } : {};
    overlay = windowFor("overlay", {
      focusable: false,
      ...type,
      ...working().bounds,
    });
    overlay.setIgnoreMouseEvents(true);
    // Elsewhere the driver draws the ripple of a click.
    if (process.platform === "win32") {
      const win = windowFor("click-ripple", {
        focusable: false,
        ...ClickRipple.size,
      });
      if (excludeFromCapture(win) && config.captureBar)
        win.setContentProtection(false);
      clickRipple = new ClickRipple(win);
      cua.ripple = (at, lands) =>
        clickRipple.after(lands, at, working().bounds);
    }
    bar = windowFor("bar", {
      ...frame,
      skipTaskbar: process.platform !== "win32" || config.barInTaskbar !== true,
      ...type,
    });
    visibility = new Visibility(
      bar,
      process.platform === "win32" && config.captureBar === true
        ? false
        : excludeFromCapture(bar),
      () => barHit?.screenRects() ?? [bar.getBounds()],
      process.platform === "win32" ? excludeFromCapture : undefined,
    );
    if (
      excludeFromCapture(overlay) &&
      process.platform === "win32" &&
      config.captureBar
    )
      overlay.setContentProtection(false);
    if (waylandOnly)
      bar.on("blur", () => {
        previous = undefined;
      });
    const x11 =
      linux &&
      runsOnX11(process.env, app.commandLine.getSwitchValue("ozone-platform"));
    const region = x11 ? require("./x-input-region").xInputRegion() : null;
    barHit = new BarHit(bar, {
      screen,
      method: hitMethod(process.platform, x11, region),
      region,
      left: () => ui("pointerLeft"),
    });
    position();
    bar.webContents.on("did-finish-load", position);
    // Settle a completed drag on its display, without fighting the drag.
    let moved;
    const fitAfterDrag = () => {
      clearTimeout(moved);
      moved = setTimeout(() => {
        if (!bar.isDestroyed()) settleDrag();
      }, 180);
    };
    bar.on(process.platform === "linux" ? "move" : "moved", fitAfterDrag);
    bar.on("move", textFollows);
    bar.once("closed", () => clearTimeout(moved));
    if (process.platform === "win32") {
      const self = bar.getNativeWindowHandle().readBigUInt64LE();
      const remember = () => {
        handBack.look();
        const active = driver.active();
        if (
          active &&
          active !== self &&
          active !== desktop.handle() &&
          !isScendWindow(active)
        )
          previous = active;
      };
      // WM_MOUSEACTIVATE arrives before the bar takes focus. Sampling alone
      // can miss the app the user just selected between two timer ticks.
      bar.hookWindowMessage(0x0021, () => {
        remember();
        handBack.chosen();
      });
      desktop.onClick(() => handBack.chosen());
      remember();
      // Also while the bar is in front, for handBack.look().
      stopActiveWatch = watchActiveWindow(
        bar,
        remember,
        undefined,
        () => false,
      );
    }
    // While a task runs, the shortcut stops it and brings the bar back.
    const toggle = () => {
      if (busy || voice || paused || reviewing()) {
        stop();
        show();
      } else if (bar.isFocused()) {
        stop();
        ui("dismiss");
      } else show();
    };
    const hold = new HoldToTalk({
      down: () => driver.spaceHeld(),
      tap: toggle,
      start: () => startTalk().catch((e) => status(tr(e.message))),
      end: endTalk,
    });
    app.once("will-quit", () => hold.close());
    const pressed = () => {
      if (
        config.holdToTalk === true &&
        driver.spaceHeld &&
        provider() !== "minicpm"
      )
        hold.press();
      else toggle();
    };
    // XWayland only sees keys while one of its own windows has focus, so a
    // shortcut registered here would look set up and then do nothing.
    shortcut =
      driver.gnome || waylandOnly
        ? tr("Tray only")
        : globalShortcut.register("Control+Space", pressed)
          ? "Ctrl + Space"
          : globalShortcut.register("Alt+Space", pressed)
            ? "Alt + Space"
            : tr("Tray only");
    tray = new Tray(trayIcon());
    // Windows draws the glyph in the taskbar's own colour.
    if (process.platform === "win32")
      nativeTheme.on("updated", () => tray?.setImage(trayIcon()));
    refreshTray();
    tray.on("click", () => openDesktop());
    if (!waylandOnly && !mcpMode) updates.schedule(config.automaticUpdates);
    app.on("second-instance", (_, argv, _cwd, data) => {
      if (argv.includes("--stop")) {
        stop();
        if (!bar.isDestroyed()) bar.hide();
      } else if (
        !argv.includes(LOGIN_FLAG) &&
        Boolean(data?.waylandOnly) === waylandOnly
      )
        openDesktop();
    });
    function displayChanged() {
      if (bar.isDestroyed()) return;
      if (
        busy ||
        voice ||
        reviewing() ||
        numbers.active ||
        numberedEpoch === epoch
      )
        stop(tr("Display changed. Ask again."));
      resetLayers();
      position();
    }
    watchDisplays(screen, displayChanged, { added: waylandOnly });
    // A login launch waits in the tray; the shortcut and tray menu still work.
    function onBarReady() {
      if (barReady || bar.isDestroyed()) return;
      barReady = true;
      if (mcpMode)
        require("./mcp-server")
          .start(mcpDesktop())
          .catch(() => app.exit(1));
      if (mcpMode) bar.showInactive();
      else if (!startedAtLogin) {
        if (
          waylandOnly ||
          (config.autoListen &&
            configured() &&
            onboarding.setupStep(config) === null)
        )
          visibility.showOnReady(show, voice);
        else openDesktop();
      }
    }
    bar.once("ready-to-show", onBarReady);
    // If the GPU process restarts before the first paint, a hidden surface
    // may never emit ready-to-show. Map the loaded bar once on Hyprland.
    if (driver.hypr) bar.webContents.once("did-finish-load", onBarReady);
    bar.on("closed", () => {
      cleanup();
      app.quit();
    });
  });
app.on("will-quit", () => {
  cleanup();
  globalShortcut.unregisterAll();
});
