// What the pill says while Scend acts, such as "Going to youtube.com", and the
// sign beside it. It comes from the action itself, so it costs no tokens. It
// never holds typed text: the pill can appear in screenshots and recordings.
const { chord, keys, reads, site } = require("./approvals");

// Windows names a program by its file. These are the names people know.
const programs = {
  __proto__: null,
  calculatorapp: "Calculator",
  code: "VS Code",
  excel: "Excel",
  explorer: "File Explorer",
  msedge: "Edge",
  mspaint: "Paint",
  olk: "Outlook",
  powerpnt: "PowerPoint",
  systemsettings: "Settings",
  windowsterminal: "Terminal",
  winword: "Word",
};
function appName(name) {
  const text = String(name || "")
    .replace(/\.exe$/i, "")
    .trim();
  // A path or a package id is not a name.
  if (!text || text.length > 32 || /[\\/:!]/.test(text)) return "";
  return (
    programs[text.toLowerCase()] || text.charAt(0).toUpperCase() + text.slice(1)
  );
}

// Keys that write nothing may be named. Anything else could spell a password.
const plainKey =
  /^(?:enter|return|esc|escape|tab|backspace|delete|home|end|page ?up|page ?down|up|down|left|right|f\d{1,2})$/i;
const shortcut = /^(?:(?:primary|ctrl|control|cmd|command|shift)\+)+[^+]+$/i;
const namedKeys = (text) =>
  plainKey.test(text) ||
  (shortcut.test(text) &&
    (plainKey.test(text.split("+").at(-1)) || !/^shift\+[^+]+$/i.test(text)));

const point = ["Clicking", "Clicking in {app}", "point"];
const drag = ["Dragging", "Dragging in {app}", "point"];
const scroll = ["Scrolling", "Scrolling in {app}", "point"];
const type = ["Typing", "Typing in {app}", "keys"];
const record = ["Recording the screen", "Recording the screen", "app"];
const work = ["Working", "Working in {app}", "app"];
const kinds = {
  __proto__: null,
  click: point,
  double_click: point,
  right_click: point,
  browser_click: point,
  browser_select: point,
  drag,
  scroll,
  type,
  type_text: type,
  set_value: type,
  browser_type: type,
  run_steps: work,
  record,
};

// Tools that only look at a window or the screen. Others that read, such as
// the list of tools, don't look at anything.
const looks = /^(?:get_window_state|get_browser_state|verify_state)$/;

// app: the program the action goes to, if known. Null for a step that isn't
// worth showing, such as waiting. Looking names no app: with a name it reads as
// if Scend changed something there.
function pillStep(step, app, tr = (text) => text) {
  let action = step?.action;
  let args = step || {};
  if (action === "cua") {
    try {
      const call = JSON.parse(step.text);
      action = call.tool;
      args = call.arguments || {};
    } catch {
      return null;
    }
    if (reads(action))
      return looks.test(action)
        ? { sign: "", text: tr("Looking at the screen"), look: true }
        : null;
  }
  const say = (sign, text, values = {}) => ({
    sign,
    text: tr(text).replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all),
  });
  if (["visit", "browser_navigate"].includes(action)) {
    const host = site(action === "visit" ? args.text : args.url);
    return host
      ? say("web", "Going to {site}", { site: host })
      : say("web", "Opening a website");
  }
  if (["open", "launch"].includes(action)) {
    const name = appName(args.text);
    return name
      ? say("app", "Opening {app}", { app: name })
      : say("app", "Opening an app");
  }
  if (["press", "press_key", "hotkey"].includes(action)) {
    const text =
      action === "press" ? String(args.text) : chord(args.keys ?? args.key);
    return namedKeys(text)
      ? say("keys", "Pressing {keys}", { keys: keys(text) })
      : say("keys", "Pressing keys");
  }
  const kind = kinds[action];
  if (!kind) return null;
  const name = appName(app);
  return name ? say(kind[2], kind[1], { app: name }) : say(kind[2], kind[0]);
}

// The window with this title, or a part of it. Null if windows of more than one
// app have it: then it isn't certain which one is meant.
function titled(title, windows) {
  const wanted = typeof title === "string" ? title.trim().toLowerCase() : "";
  if (!wanted) return null;
  const found = windows().filter(
    (win) => win?.app && win.title.toLowerCase().includes(wanted),
  );
  return new Set(found.map((win) => win.app.id)).size === 1 ? found[0] : null;
}

module.exports = { pillStep, titled };
