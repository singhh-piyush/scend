// When Scend asks before acting, and how it names the action in plain words.
// Settings › Access › Approvals has these levels:
//   everything  every action that changes something asks
//   risky       (default) only payments, sending, deleting and other costly
//               or uncertain actions ask (controls/cost.js decides)
//   auto        "Ask when it matters", hidden for now: terminal commands ask, and
//               so does leaving the task's apps (controls/scope.js)
//   autopilot   only terminal commands ask. A step that can't be undone
//               waits a few seconds first (pauseKind), so Esc can stop it
// Reading the screen or a window never asks.
const { cost, runsCommand, named, looksSecret } = require("./controls/cost");

const levels = ["everything", "risky", "auto", "autopilot"];
// "Ask when it matters" (once Auto) is hidden for now: nobody can pick it, and
// a saved one becomes the default, which asks more. The benchmark still runs in
// it. To bring it back, take it out here and add it to desktop.html.
const hidden = ["auto"];
const levelNames = {
  everything: "Ask for everything",
  risky: "Ask for risky actions",
  auto: "Ask when it matters",
  autopilot: "Autopilot",
};
// Levels chosen for one model, and only where Scend can tell apps apart.
const unasked = (level) => level === "auto" || level === "autopilot";
const defaultLevel = "risky";
// Earlier versions stored four modes. An update never asks less than the
// saved choice did: "all" asked for every action, and "clicks" asked for
// every click, which "risky" would not, so both become "everything".
const legacy = {
  __proto__: null,
  all: "everything",
  clicks: "everything",
  matters: "risky",
  never: "auto",
};
function approvalLevel(value) {
  if (levels.includes(value)) return value;
  return legacy[value] || defaultLevel;
}

// Linux has no task-scope check yet. Apply this at every boundary, even
// when preferences have been edited outside Settings.
function availableLevel(value, platform = process.platform) {
  const mode = approvalLevel(value);
  return platform === "linux" && unasked(mode) ? defaultLevel : mode;
}

// Native tools that only read. They never ask, at any level.
const readTools = new Set([
  "tools",
  "describe",
  "list_windows",
  "list_apps",
  "get_window_state",
  "get_browser_state",
  "verify_state",
  "get_screen_size",
  "get_cursor_position",
  "get_agent_cursor_state",
  "check_permissions",
]);
const reads = (tool) => readTools.has(tool);

// The level a saved or chosen value stands for in the app.
function offeredLevel(value, platform = process.platform) {
  const mode = availableLevel(value, platform);
  return hidden.includes(mode) ? defaultLevel : mode;
}

// Whether a step that could change something should ask.
// `kind` is cost.js's reason ("pay", "send", "unknown"…) or null.
// Two requests ask at every level, Autopilot included:
// - `external`: another app driving Scend through its MCP server
// - `command`: a step that can run a command in a terminal
// Two more ask at every level but Autopilot:
// - `numbered`: a numbered selection (SECURITY.md promises a preview)
// - `replay`: a saved sequence replayed outside the request that made it
// `recovery` (a retry after a failed or unconfirmed step) asks at the first two.
function asks(
  level,
  { kind = null, numbered, replay, external, command, recovery },
) {
  if (external || command) return true;
  level = approvalLevel(level);
  if (level === "autopilot") return false;
  if (numbered || replay) return true;
  if (level === "auto") return false;
  if (level === "everything" || recovery) return true;
  return !!kind;
}

// Autopilot asks nothing here, but a mistake in one of these would last: money,
// deletion, anything that reaches someone else, permissions, and turning the
// computer off. The step waits a few seconds first, with a countdown in the
// pill. Returns the kind, or null for a step that needs no wait.
// `pressed`: a key or typed text. Enter in a browser also starts a search or
// opens an address, so a key that may submit a form doesn't wait.
const lastingKinds = ["pay", "delete", "send", "submit", "agree"];
const powers =
  /^(?:update and )?(?:shut ?down|restart|sign out|log ?(?:out|off)|hibernate)(?![\p{L}\p{N}])/iu;
function pauseKind(kind, { name, pressed = false } = {}) {
  if (!pressed && powers.test(String(name || "").trim())) return "power";
  if (kind === "submit" && pressed) return null;
  return lastingKinds.includes(kind) ? kind : null;
}

// Cua addresses an element by token. A token Scend has seen in a recent
// read resolves to that element's label; anything else is uncertain.
function clickKind(args, label) {
  const name = args.name || label?.(args.element_token);
  if (!name) return "unknown";
  return named(name);
}
const chord = (keys) =>
  (Array.isArray(keys) ? keys : [keys])
    .filter((k) => typeof k === "string")
    .map((k) =>
      k.toLowerCase().replace(/^(?:cmd|command|ctrl|control)$/, "primary"),
    )
    .join("+");
// The keys of a press_key or hotkey call. press_key can hold modifiers too.
const pressed = (args = {}) =>
  [args.modifiers, args.keys ?? args.key].flat().filter(Boolean);
// `app`: the app the keys go to, where known. Enter sends in a messenger.
function cuaStepKind(tool, args = {}, label, app = null) {
  if (reads(tool)) return null;
  switch (tool) {
    case "click":
    case "double_click":
      return clickKind(args, label);
    // As on the desktop, a right-click or a drag always counts as uncertain.
    case "right_click":
      return clickKind(args, label) || "unknown";
    case "drag":
      return "unknown";
    case "browser_click":
      return args.name ? named(args.name) : "unknown";
    case "type_text":
    case "set_value":
    case "browser_type": {
      const text = String(args.text ?? args.value ?? "");
      if (looksSecret(text)) return "secret";
      return /[\r\n]/.test(text)
        ? cost({ action: "type", text }, { app }) || "unknown"
        : null;
    }
    case "press_key":
    case "hotkey": {
      const text = chord(pressed(args));
      return text ? cost({ action: "press", text }, { app }) : "unknown";
    }
    case "browser_select":
      return named(args.label ?? args.value);
    case "scroll":
    case "move_cursor":
    case "browser_navigate":
      return null;
    default:
      return "unknown";
  }
}
// The most expensive reason across a whole native call.
const order = [
  "pay",
  "delete",
  "run",
  "secret",
  "send",
  "submit",
  "record",
  "move",
  "agree",
];
function cuaKind(tool, args = {}, label) {
  if (tool !== "run_steps") return cuaStepKind(tool, args, label);
  const steps = Array.isArray(args.steps) ? args.steps : [];
  if (!steps.length) return "unknown";
  const found = steps.map((s) => cuaStepKind(s?.tool, s?.args || {}, label));
  return (
    order.find((k) => found.includes(k)) ||
    (found.includes("unknown") ? "unknown" : null)
  );
}
// The first step of a native call that Autopilot waits before, or null.
// `appOf` names the app a call's arguments point at.
function cuaPauseKind(tool, args = {}, label, appOf = () => null) {
  if (tool === "run_steps") {
    const { steps, ...shared } = args;
    for (const s of Array.isArray(steps) ? steps : []) {
      if (s?.tool === "run_steps") continue;
      const found = cuaPauseKind(
        s?.tool,
        { ...shared, ...s?.args },
        label,
        appOf,
      );
      if (found) return found;
    }
    return null;
  }
  if (reads(tool)) return null;
  return pauseKind(cuaStepKind(tool, args, label, appOf(args) || null), {
    name: args.name || label?.(args.element_token),
    pressed: !String(tool).includes("click"),
  });
}
// Whether a native call can run a command in a terminal. `appOf` names the
// app a call's arguments point at.
function cuaRunsCommand(tool, args = {}, appOf) {
  if (tool === "run_steps") {
    const { steps, ...shared } = args;
    return (Array.isArray(steps) ? steps : []).some(
      (s) =>
        s?.tool !== "run_steps" &&
        cuaRunsCommand(s?.tool, { ...shared, ...s?.args }, appOf),
    );
  }
  const step = ["type_text", "set_value"].includes(tool)
    ? { action: "type", text: String(args.text ?? args.value ?? "") }
    : ["press_key", "hotkey"].includes(tool)
      ? { action: "press", text: chord(pressed(args)) }
      : ["click", "double_click", "right_click"].includes(tool)
        ? { action: args.button === "right" ? "right_click" : tool }
        : null;
  return !!step && runsCommand(step, appOf(args));
}

// Plain words for keys: "primary+shift+s" → "Ctrl+Shift+S".
const keyNames = {
  primary: "Ctrl",
  ctrl: "Ctrl",
  control: "Ctrl",
  cmd: "Cmd",
  command: "Command",
  alt: "Alt",
  option: "Option",
  shift: "Shift",
  enter: "Enter",
  return: "Enter",
  escape: "Esc",
  esc: "Esc",
  space: "Space",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Delete",
  pageup: "Page Up",
  pagedown: "Page Down",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
};
function keys(text) {
  return String(text || "")
    .split("+")
    .filter(Boolean)
    .map((k) => keyNames[k.toLowerCase()] || k.toUpperCase())
    .join("+");
}
// Text from other apps or the model is quoted, kept to one line and short.
function quote(text, max = 48) {
  const clean = [
    ...String(text ?? "")
      .replace(/\s+/g, " ")
      .trim(),
  ];
  if (!clean.length) return "";
  return (
    "“" +
    (clean.length > max
      ? clean.slice(0, max - 1).join("") + "…"
      : clean.join("")) +
    "”"
  );
}
function site(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
const clickWords = {
  click: ["Click {target}", "Click the marked spot"],
  double_click: ["Double-click {target}", "Double-click the marked spot"],
  right_click: ["Right-click {target}", "Right-click the marked spot"],
  browser_click: ["Click {target}", "Click in the browser"],
};

// The approval card's main line for a desktop step.
// `item` is the control under a click, if Scend could name it.
function describeStep(step, { item, kind } = {}, translate) {
  const tr = filled(translate);
  const a = step.action;
  if (clickWords[a]) {
    const target = quote(item?.name, 60);
    return target ? tr(clickWords[a][0], { target }) : tr(clickWords[a][1]);
  }
  // A password or code stays off the card's main line; Details shows it.
  if (a === "type" && kind === "secret")
    return tr("Type {text}", { text: "“••••••”" });
  if (a === "type") return tr("Type {text}", { text: quote(step.text) });
  if (a === "press") return tr("Press {keys}", { keys: keys(step.text) });
  if (a === "drag") return tr("Drag on the screen");
  if (a === "record")
    return tr("Record the screen for {seconds} s", { seconds: step.seconds });
  if (a === "copy_region") return tr("Copy part of the screen");
  if (a === "visit") {
    const host = site(step.text);
    return host ? tr("Open {site}", { site: host }) : tr("Open a website");
  }
  if (a === "launch") {
    const name = String(step.text || "")
      .replace(/^Open (.+)\?$/, "$1")
      .trim();
    return name ? tr("Open {app}", { app: name }) : tr("Open an app");
  }
  if (a === "mcp") return tr("Use a tool for another app");
  return tr("Use a tool");
}

function describeCuaStep(tool, args = {}, label, tr) {
  if (clickWords[tool]) {
    const target = quote(args.name || label?.(args.element_token), 60);
    return target
      ? tr(clickWords[tool][0], { target })
      : tr(clickWords[tool][1]);
  }
  switch (tool) {
    case "type_text":
    case "set_value":
      return tr("Type {text}", { text: quote(args.text ?? args.value) });
    case "browser_type":
      return tr("Type {text}", { text: quote(args.text) });
    case "press_key":
    case "hotkey":
      return tr("Press {keys}", { keys: keys(chord(pressed(args))) });
    case "scroll":
      return args.direction === "up" ? tr("Scroll up") : tr("Scroll down");
    case "drag":
      return tr("Drag on the screen");
    case "move_cursor":
      return tr("Move the pointer");
    case "browser_navigate": {
      const host = site(args.url);
      return host ? tr("Open {site}", { site: host }) : tr("Open a website");
    }
    case "browser_select":
      return tr("Choose {option}", {
        option: quote(args.label ?? args.value),
      });
    default:
      if (!tool) return tr("Use a tool");
      return tr("Use {tool}", {
        tool: String(tool || "").replaceAll("_", " "),
      });
  }
}
// The approval card's main line for a native Cua call.
function describeCua(tool, args = {}, label, translate) {
  const tr = filled(translate);
  if (tool !== "run_steps") return describeCuaStep(tool, args, label, tr);
  const steps = (Array.isArray(args.steps) ? args.steps : []).map((s) =>
    describeCuaStep(s?.tool, s?.args || {}, label, tr),
  );
  if (!steps.length) return tr("Use a tool");
  const shown = steps.slice(0, 2).join(tr(", then "));
  return steps.length > 2
    ? tr("{steps} and {count} more", { steps: shown, count: steps.length - 2 })
    : shown;
}

// The bar's step line while acting. It never includes typed text: the bar
// can appear in screenshots, the approval card can't.
function stepLabel(step, app, translate) {
  const tr = filled(translate);
  const name = app ? app.charAt(0).toUpperCase() + app.slice(1) : "";
  const a = step.action;
  if (a === "cua") {
    let q;
    try {
      q = JSON.parse(step.text);
    } catch {
      q = {};
    }
    const tool = q?.tool;
    if (tool === "get_window_state")
      return name
        ? tr("Read {app}’s window", { app: name })
        : tr("Read the window");
    if (tool === "list_windows" || tool === "list_apps")
      return tr("Find windows");
    if (tool === "get_browser_state") return tr("Read the browser");
    if (tool === "verify_state")
      return name ? tr("Check {app}", { app: name }) : tr("Check the result");
    if (tool === "run_steps") {
      const count = Array.isArray(q.arguments?.steps)
        ? q.arguments.steps.length
        : 0;
      return name
        ? tr("Run {count} steps in {app}", { count, app: name })
        : tr("Run {count} steps", { count });
    }
    if (reads(tool)) return tr("Read the screen");
    return describeCuaStep(tool, {}, null, tr);
  }
  const where = (base, withApp) =>
    name ? tr(withApp, { app: name }) : tr(base);
  if (a.includes("click")) return where("Click", "Click in {app}");
  if (a === "type") return where("Type", "Type in {app}");
  if (a === "press") return tr("Press {keys}", { keys: keys(step.text) });
  if (a === "scroll") return where("Scroll", "Scroll in {app}");
  if (a === "drag") return where("Drag", "Drag in {app}");
  if (["visit", "launch", "open"].includes(a)) {
    const host = a === "visit" ? site(step.text) : "";
    const target = host || String(step.text || "").trim();
    return target ? tr("Open {app}", { app: target }) : tr("Open an app");
  }
  if (a === "ask") return tr("Waiting for you");
  if (a === "record") return tr("Record the screen");
  if (a === "copy_region") return tr("Copy part of the screen");
  // Nothing happens in the app: it only waits, or draws over it.
  if (a === "wait") return tr("Looking at the screen");
  if (["annotate", "label", "box", "line"].includes(a)) return tr("Drawing");
  return tr("Working");
}

// The translator gets only the template; values are filled in here, once,
// so a name from another app can't add or expand a placeholder.
function filled(translate) {
  return (text, values) => fill(translate ? translate(text) : text, values);
}
function fill(text, values = {}) {
  return text.replace(/\{([a-z]+)\}/g, (token, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : token,
  );
}

module.exports = {
  levels,
  levelNames,
  unasked,
  pauseKind,
  cuaPauseKind,
  defaultLevel,
  approvalLevel,
  availableLevel,
  offeredLevel,
  readTools,
  reads,
  asks,
  cuaKind,
  cuaRunsCommand,
  describeStep,
  describeCua,
  stepLabel,
  chord,
  pressed,
  keys,
  site,
};
