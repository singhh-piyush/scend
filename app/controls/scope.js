// Which apps a task may act in without asking.
//
// "Ask when it matters" skips the card for each action, but it must stay in
// the apps the person pointed it at:
//   - the app in front when the task started
//   - apps the request names ("in Calculator", "open Word")
//   - apps the task itself opened
// Input to any other app asks once for that app, at every approval level but
// Autopilot, which gives the model one second look instead (doubt).
// So do system-wide shortcuts (Win+D, Alt+Tab), which act outside any app.
//
// Without this, a model that loses its window clicks whatever is in front:
// on 19 Dec 2026 a failed File Explorer launch led to clicks in Chrome,
// Firefox and Word, and Win+D, with no card.

// Process names (lowercase, no .exe) and the words people use for them.
const spoken = {
  __proto__: null,
  calculatorapp: ["calculator", "calc"],
  calculator: ["calculator", "calc"],
  explorer: ["file explorer", "explorer", "this pc"],
  // The new File Explorer app on recent Windows 11 builds.
  fileexplorer: ["file explorer", "explorer", "this pc"],
  winword: ["word"],
  excel: ["excel"],
  powerpnt: ["powerpoint"],
  onenote: ["onenote"],
  outlook: ["outlook", "mail", "email"],
  olk: ["outlook", "mail", "email"],
  msedge: ["edge", "browser"],
  chrome: ["chrome", "browser"],
  firefox: ["firefox", "browser"],
  brave: ["brave", "browser"],
  opera: ["opera", "browser"],
  notepad: ["notepad", "notes", "text editor"],
  mspaint: ["paint"],
  code: ["vs code", "vscode", "visual studio code", "code"],
  "ms-teams": ["teams"],
  windowsterminal: ["terminal"],
  cmd: ["command prompt", "cmd", "terminal"],
  powershell: ["powershell", "terminal"],
  snippingtool: ["snipping tool"],
  systemsettings: ["settings"],
};

const key = (name) =>
  String(name || "")
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/\.(?:exe|app)$/u, "")
    .replace(/\s+/gu, " ");

// Whole words only, so "word" does not match "password" or "wordpad".
function mentions(text, name) {
  const n = key(name);
  if (n.length < 3) return false;
  const escaped = n.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    "u",
  ).test(text);
}

// Every name an app goes by: its id, its shown name and the spoken names.
function names(app) {
  if (!app) return [];
  const out = new Set();
  for (const n of [app.id, app.name]) {
    const k = key(n);
    if (!k) continue;
    out.add(k);
    const last = k.split(".").at(-1);
    if (last) out.add(last);
    for (const s of spoken[k] || spoken[last] || []) out.add(s);
  }
  return [...out];
}

// The frame around every Store app (front.js looks inside it). Allowing it
// would allow all of them.
const frame = (app) =>
  [app?.id, app?.name].some((n) => key(n) === "applicationframehost");

// Shell parts: a click or key here acts on the whole desktop.
const shellIds = new Set([
  "taskbar",
  "desktop",
  "shellexperiencehost",
  "startmenuexperiencehost",
  "searchhost",
  "searchapp",
]);
const isShell = (app) => shellIds.has(key(app?.id).replace(/\.exe$/u, ""));

// Keys that close a window or a tab: Alt+F4, Ctrl+W, Ctrl+F4, Ctrl+Shift+W.
function closeShortcut(keys, platform = process.platform) {
  const parts = (Array.isArray(keys) ? keys : String(keys || "").split("+"))
    .map((k) => key(k))
    .filter(Boolean);
  const has = (...k) => parts.some((p) => k.includes(p));
  const primary = has("ctrl", "control", "primary");
  if (has("alt") && has("f4")) return true;
  return primary && (has("w") || has("f4"));
}

// Paths and file names the request names, lowercased: each path in full
// and by its last part (File Explorer titles show a folder by its name),
// and each file name ("note.txt"). Quoted paths may hold spaces.
const quoted =
  /["'`\u201c\u201d\u2018\u2019]((?:[a-z]:|~|%[^%\s]+%)[\\/][^"'`\u201c\u201d\u2018\u2019\r\n]*)["'`\u201c\u201d\u2018\u2019]/giu;
function namedPaths(goal) {
  const out = new Set();
  const add = (p) => {
    const k = key(p).replace(/[\\/]+$/u, "");
    if (!k) return;
    out.add(k);
    const last = k.split(/[\\/]/u).at(-1);
    if (last && last !== k && !/^[a-z]:$/u.test(last)) out.add(last);
  };
  const text = String(goal || "");
  for (const m of text.matchAll(quoted)) add(m[1]);
  const rest = text.replace(quoted, " ");
  for (const m of rest.matchAll(/(?:[a-z]:|~|%[^%\s]+%)[\\/][^\s"'<>|*?]*/giu))
    add(m[0].replace(/[.,;:!?)\]]+$/u, ""));
  for (const m of rest.matchAll(
    /(?<![\p{L}\p{N}_.\\/-])[\p{L}\p{N}_][\p{L}\p{N}_.-]*\.\p{L}[\p{L}\p{N}]{0,7}(?![\p{L}\p{N}_])/gu,
  ))
    add(m[0]);
  return out;
}

// The file or folder name a window's title shows: "note.txt" in
// "*note.txt - Notepad", "scend-bench" in "scend-bench and 2 more tabs -
// File Explorer".
function titleName(title) {
  let t = String(title || "")
    .replace(/^\*+/u, "")
    .trim();
  const cut = t.lastIndexOf(" - ");
  if (cut > 0) t = t.slice(0, cut);
  return key(t.replace(/\s+and \d+ more tabs?$/iu, ""));
}

const explorerIds = new Set(["explorer", "fileexplorer"]);

// A request that opens an app ("Open Calculator and …") wants a window of
// its own, not one the person already had open.
const opening = /(?<![\p{L}\p{N}])(?:open|launch|start|run)(?![\p{L}\p{N}])/u;

class TaskApps {
  // `before`: handles of the windows open when the task started, or
  // undefined where Scend can't list windows (then only apps count).
  constructor(goal = "", before) {
    this.goal = key(goal);
    this.paths = namedPaths(this.goal);
    this.allowed = new Set();
    this.opened = new Set();
    this.before = before ? new Set(before) : null;
    // Open-before windows the task may use anyway (the launch brought one
    // up, or the person allowed it on a card).
    this.windows = new Set();
    // The window each launch of this task brought up, by launch name.
    this.launches = new Map();
    // What the person declined. Another route to it is declined too.
    this.declined = { apps: new Set(), windows: new Set(), closes: new Set() };
    this.declinedSystem = false;
    // Windows Autopilot already sent back to the model once.
    this.doubted = new Set();
  }
  // Autopilot shows no card for a window that was open before the task and
  // that the request doesn't name. The model gets one second look instead.
  // True the first time for this window and kind of step.
  doubt(kind, hwnd) {
    const id = kind + " " + hwnd;
    if (this.doubted.has(id)) return false;
    this.doubted.add(id);
    return true;
  }
  setGoal(goal) {
    this.goal = key(goal);
    this.paths = namedPaths(this.goal);
  }
  // Was this window open before the task? Unknown counts as no: the app
  // check still applies.
  existed(hwnd) {
    return !!this.before && Number.isSafeInteger(hwnd) && this.before.has(hwnd);
  }
  // A part of the window's title the request names, other than its app.
  titled(app, title) {
    const own = new Set(names(app));
    for (const part of String(title || "")
      .replace(/^\*+/u, "")
      .split(/\s+[-–—|]\s+/u)) {
      const k = key(part);
      if (k.length >= 3 && !own.has(k) && mentions(this.goal, k)) return true;
    }
    return false;
  }
  // A window whose title shows, exactly, a path or file name the request
  // names ("in C:\\…\\scend-bench", "note.txt"). Only File Explorer
  // windows and windows that appeared during the task: a folder the
  // request names doesn't open up another app's window that shares its
  // name. Unknown open-before windows don't count as new.
  pathWindow(win) {
    const { hwnd, app, title } = win;
    if (!app || frame(app) || isShell(app)) return false;
    const explorer = [app.id, app.name].some((n) => explorerIds.has(key(n)));
    const appeared =
      !!this.before && Number.isSafeInteger(hwnd) && !this.before.has(hwnd);
    if (!explorer && !appeared) return false;
    const name = titleName(title);
    return !!name && this.paths.has(name);
  }
  // The request names a window that was already open: by a part of its
  // title ("scend-bench", "note.txt"), or by its app when it doesn't ask to
  // open that app ("Close Notepad", not "Open File Explorer and …").
  names(app, title) {
    if (this.titled(app, title)) return true;
    const own = new Set(names(app));
    return (
      !opening.test(this.goal) && [...own].some((n) => mentions(this.goal, n))
    );
  }
  // A window by handle: { hwnd, app, title } (front.js).
  allowsWindow(win) {
    if (!win) return false;
    const { hwnd, app, title } = win;
    if (app?.self) return true;
    if (!this.allows(app)) return this.pathWindow(win);
    if (!this.existed(hwnd) || this.windows.has(hwnd)) return true;
    return this.names(app, title);
  }
  // Allow one open-before window for the rest of the task.
  allowWindow(win) {
    if (Number.isSafeInteger(win?.hwnd)) this.windows.add(win.hwnd);
    if (win?.app) this.allow(win.app);
  }
  // The person said no on a card. `kind`: "outside" (an app), "window"
  // (one open-before window of an app the task may use), "system" or "close".
  decline(kind, win) {
    if (kind === "system") this.declinedSystem = true;
    else if (kind === "close") {
      if (Number.isSafeInteger(win?.hwnd)) this.declined.closes.add(win.hwnd);
    } else if (kind === "window") {
      if (Number.isSafeInteger(win?.hwnd)) this.declined.windows.add(win.hwnd);
    } else {
      if (Number.isSafeInteger(win?.hwnd)) this.declined.windows.add(win.hwnd);
      if (win?.app && !frame(win.app)) this.declined.apps.add(win.app);
    }
  }
  // Whether a step reaches something already declined, by any route: the
  // same window, another window of the same app, a launch of that app, any
  // system shortcut or shell part after a declined system shortcut, or any
  // close of a window whose close was declined. Returns the kind, or null.
  refused({ win, system = false, close = false, launch } = {}) {
    if (this.declinedSystem && (system || isShell(win?.app))) return "system";
    if (close && this.declined.closes.has(win?.hwnd)) return "close";
    const own = (app) => [app?.id, app?.name].map(key).filter(Boolean);
    const mine = own(win?.app);
    for (const app of this.declined.apps) {
      if (own(app).some((n) => mine.includes(n))) return "outside";
      // A launch of that app, by any name it goes by.
      const k = key(launch);
      if (k && names(app).some((n) => n === k || mentions(k, n)))
        return "outside";
    }
    if (Number.isSafeInteger(win?.hwnd) && this.declined.windows.has(win.hwnd))
      return "window";
    return null;
  }
  // The app in front when the task started. Scend's own windows don't count.
  start(app) {
    if (app && !app.self) this.allow(app);
  }
  // A launch step: the name the model asked for, and the window that came
  // up. A launch can bring up a window that was already open (Calculator
  // has one window): the task asked for it, so it may use it.
  launched(name, app, win) {
    const k = key(name);
    if (k) this.opened.add(k);
    if (app && !app.self) this.allow(app);
    if (win?.app && !win.app.self && !frame(win.app) && !isShell(win.app)) {
      this.allowWindow(win);
      if (k && Number.isSafeInteger(win.hwnd) && !this.existed(win.hwnd))
        this.launches.set(k, win.hwnd);
    }
  }
  // The window an earlier launch of the same name opened in this task.
  // Never one the person had open before the task.
  launchedWindow(name) {
    return this.launches.get(key(name)) ?? null;
  }
  allow(app) {
    if (frame(app)) return;
    for (const n of [app?.id, app?.name]) if (key(n)) this.allowed.add(key(n));
  }
  // Null means the app is unknown, and asks.
  allows(app) {
    if (!app || frame(app)) return false;
    if (app.self) return true;
    const all = names(app);
    return all.some(
      (n) =>
        this.allowed.has(n) ||
        mentions(this.goal, n) ||
        [...this.opened].some((o) => o === n || mentions(o, n)),
    );
  }
}

// Shortcuts that act on the whole desktop rather than inside one app.
function systemShortcut(keys, platform = process.platform) {
  const parts = (Array.isArray(keys) ? keys : String(keys || "").split("+"))
    .map((k) => key(k))
    .filter(Boolean);
  const has = (...k) => parts.some((p) => k.includes(p));
  // The Windows key alone opens Start; with any key it is a system shortcut.
  if (has("meta", "win", "windows", "super")) return true;
  if (has("alt") && has("tab", "esc", "escape", "f4")) return true;
  if (has("ctrl", "control") && has("alt") && has("delete", "del")) return true;
  if (has("ctrl", "control") && has("esc", "escape") && parts.length === 2)
    return true;
  return false;
}

// Windows-key shortcuts that only open one app. When the task names that
// app, the shortcut is a launch, not a system shortcut.
const launchKeys = {
  __proto__: null,
  e: { id: "explorer", name: "File Explorer" },
  i: { id: "systemsettings", name: "Settings" },
};
function launchShortcut(keys, platform = process.platform) {
  if (platform !== "win32") return null;
  const parts = (Array.isArray(keys) ? keys : String(keys || "").split("+"))
    .map((k) => key(k))
    .filter(Boolean);
  if (parts.length !== 2) return null;
  const win = parts.findIndex((p) =>
    ["meta", "win", "windows", "super"].includes(p),
  );
  if (win < 0) return null;
  return launchKeys[parts[1 - win]] ?? null;
}

// The app a taskbar button stands for: "File Explorer - 2 running
// windows pinned" is File Explorer. Null for other taskbar controls.
function taskbarApp(name) {
  const n = String(name || "")
    .replace(/\s+pinned$/u, "")
    .replace(/\s+-\s+\d+ running windows?$/u, "")
    .trim();
  if (!n || n === String(name || "").trim()) return null;
  return { name: n };
}

// Cua reports a launch that started no window: no windows, none active.
function noWindow(result) {
  return (
    !!result &&
    typeof result === "object" &&
    Array.isArray(result.windows) &&
    !result.windows.length &&
    !result.active
  );
}

// The name a card shows for an app: "Word", not "WINWORD".
const shown = {
  __proto__: null,
  calculatorapp: "Calculator",
  explorer: "File Explorer",
  fileexplorer: "File Explorer",
  winword: "Word",
  powerpnt: "PowerPoint",
  olk: "Outlook",
  msedge: "Edge",
  mspaint: "Paint",
  code: "VS Code",
  "ms-teams": "Teams",
  windowsterminal: "Terminal",
  cmd: "Command Prompt",
  powershell: "PowerShell",
  snippingtool: "Snipping Tool",
  systemsettings: "Settings",
  shellexperiencehost: "Windows shell",
  startmenuexperiencehost: "Start menu",
  searchhost: "Windows Search",
};
function appName(app) {
  if (frame(app)) return "";
  const raw = String(app?.name || app?.id || "")
    .replace(/\.(?:exe|app)$/iu, "")
    .slice(0, 40);
  if (!raw) return "";
  const named = shown[key(raw)];
  if (named) return named;
  // Lowercase file names read better capitalised: "chrome" -> "Chrome".
  return raw === raw.toLowerCase() ? raw[0].toUpperCase() + raw.slice(1) : raw;
}

// A shortcut as people write it: "Win+D", "Alt+Tab", "Ctrl+W".
function shortcutName(keys, platform = process.platform) {
  const parts = Array.isArray(keys) ? keys : String(keys || "").split("+");
  const meta = "Win";
  const known = {
    __proto__: null,
    meta,
    win: meta,
    windows: meta,
    super: meta,
    cmd: meta,
    command: meta,
    ctrl: "Ctrl",
    control: "Ctrl",
    alt: "Alt",
    option: "Option",
    shift: "Shift",
    esc: "Esc",
    escape: "Esc",
    tab: "Tab",
    del: "Del",
    delete: "Del",
    space: "Space",
    enter: "Enter",
    return: "Enter",
  };
  return parts
    .map((k) => String(k || "").trim())
    .filter(Boolean)
    .map(
      (k) =>
        known[k.toLowerCase()] ||
        (k.length === 1 || /^f\d+$/iu.test(k)
          ? k.toUpperCase()
          : k[0].toUpperCase() + k.slice(1)),
    )
    .join("+");
}

module.exports = {
  TaskApps,
  systemShortcut,
  launchShortcut,
  taskbarApp,
  closeShortcut,
  isShell,
  noWindow,
  names,
  mentions,
  key,
  appName,
  shortcutName,
};
