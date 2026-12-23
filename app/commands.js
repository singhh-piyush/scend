const { quickCommand } = require("./languages");
const { shortcut } = require("./shortcuts");
const { windowsApps } = require("./windows-apps");
const { website, webCommand } = require("./websites");
const folders = ["desktop", "downloads", "documents", "pictures", "videos"];
const programs = {
  calendar: "outlookcal:",
  mail: "mailto:",
  calculator: "calc.exe",
  notes: "notepad.exe",
  files: "explorer.exe",
  browser: "https://www.google.com",
  settings: "ms-settings:",
  music: "spotify:",
  camera: "microsoft.windows.camera:",
  spotify: "spotify:",
  chrome: "chrome.exe",
  slack: "slack:",
  textedit: "notepad.exe",
  notepad: "notepad.exe",
};
const appNames = [...Object.keys(programs), ...folders];
if (process.platform === "win32")
  appNames.push(...windowsApps.filter((name) => !appNames.includes(name)));
// Names models often use for the same programs.
const aliases = {
  safari: "browser",
  "web browser": "browser",
  "default browser": "browser",
  "google chrome": "chrome",
  "microsoft edge": "edge",
  "microsoft word": "word",
  "microsoft excel": "excel",
  "microsoft teams": "teams",
  "visual studio code": "vscode",
  "vs code": "vscode",
  finder: "files",
  "file explorer": "files",
  "system settings": "settings",
  "system preferences": "settings",
  "photo booth": "camera",
  "apple music": "music",
};
// "Chrome", "Google Chrome.app" and "Safari" mean listed programs.
function appName(text) {
  const name = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\.app$/, "");
  return Object.hasOwn(aliases, name) ? aliases[name] : name;
}
// Every desktop driver accepts these chords.
const chordPattern =
  "(?:(?:primary|ctrl|alt|shift|meta)\\s*\\+\\s*){0,4}(?:[a-z0-9,./=[\\]-]|space|enter|tab|escape|backspace|delete|insert|home|end|left|right|up|down|pageup|pagedown|printscreen|f(?:1[0-2]|[1-9])|primary|ctrl|alt|shift|meta)";
const chordOnly = new RegExp("^" + chordPattern + "$", "i");
// Models and people spell the same keys many ways. Map every alias onto a
// canonical chord the drivers and chordPattern already accept.
const aliasKeys = {
  control: "ctrl",
  ctl: "ctrl",
  cmd: "primary",
  command: "primary",
  win: "meta",
  windows: "meta",
  "win key": "meta",
  "windows key": "meta",
  win_key: "meta",
  windows_key: "meta",
  "meta key": "meta",
  meta_key: "meta",
  "super key": "meta",
  super_key: "meta",
  super: "meta",
  os: "meta",
  gui: "meta",
  option: "alt",
  opt: "alt",
  return: "enter",
  cr: "enter",
  esc: "escape",
  del: "delete",
  ins: "insert",
  bs: "backspace",
  spacebar: "space",
  "space bar": "space",
  arrowup: "up",
  arrow_up: "up",
  "arrow up": "up",
  arrowdown: "down",
  arrow_down: "down",
  "arrow down": "down",
  arrowleft: "left",
  arrow_left: "left",
  "arrow left": "left",
  arrowright: "right",
  arrow_right: "right",
  "arrow right": "right",
  pgup: "pageup",
  page_up: "pageup",
  "page up": "pageup",
  prior: "pageup",
  pgdn: "pagedown",
  page_down: "pagedown",
  "page down": "pagedown",
  next: "pagedown",
  prtsc: "printscreen",
  prtscn: "printscreen",
  print: "printscreen",
  print_screen: "printscreen",
  equal: "=",
  equals: "=",
  minus: "-",
  dash: "-",
  hyphen: "-",
  comma: ",",
  period: ".",
  dot: ".",
  slash: "/",
  forwardslash: "/",
  bracketleft: "[",
  leftbracket: "[",
  bracketright: "]",
  rightbracket: "]",
};
// Empty components stay in the result so chordOnly and the drivers reject
// "+delete", "ctrl++a" and "ctrl+enter+" instead of dropping them. A literal
// plus stays unsupported: unshifted "=" types "=" on a US layout.
function normalizeShortcut(value) {
  return value
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .split("+")
    .map((part) => part.trim())
    .map((part) => (Object.hasOwn(aliasKeys, part) ? aliasKeys[part] : part))
    .join("+");
}

// Workflows also accept these prefixes but their values are case-sensitive.
function withoutCommandPrefix(input) {
  return input
    .replace(/^(?:hey,?\s+)?scend,?\s+/i, "")
    .replace(/^(?:please,?\s+)?(?:can|could)\s+you\s+/i, "")
    .replace(/^please,?\s+/i, "");
}
// Scan a transcript once from the end, including when punctuation is followed
// by ordinary text. Values inside the request must stay intact.
function trimSentence(input, punctuation = ".!?") {
  const text = input.trim();
  let end = text.length;
  while (end && punctuation.includes(text[end - 1])) end--;
  return text.slice(0, end).trimEnd();
}
function spoken(input) {
  const text = trimSentence(input).toLowerCase().replace(/\s+/g, " ");
  return withoutCommandPrefix(text).replace(/,? please$/, "");
}
const chineseCommands = (language = "auto") =>
  ["auto", "zh", "zh-Hans", "zh-Hant"].includes(language);
const arrows = { 左: "left", 右: "right", 上: "up", 下: "down" };

function local(input, language, platform = process.platform) {
  const typed = /^type ([\s\S]+)$/i.exec(input.trimStart());
  if (typed && typed[1].trim()) return { action: "type", text: typed[1] };
  // "Label the parts of this page" asks for labels: that is for the model.
  const label =
    /^label (?!(?:the|this|that|these|those|my|its?|them|each|every|all|both|what|where|everything|some|any|on|in|with|for) )([\s\S]+)$/i.exec(
      input.trim(),
    );
  if (label) return { action: "label", text: label[1], x: 500, y: 400 };
  if (chineseCommands(language)) {
    if (
      /^(?:打开|打開|开启|開啟) *(?:Google +)?Chrome[。！.!]?$/i.test(
        input.trim(),
      )
    )
      return { action: "open", text: "chrome" };
    const arrow = /^按下?向([左右上下])[键鍵][。！.!]?$/.exec(input.trim());
    if (arrow) return { action: "press", text: arrows[arrow[1]] };
  }
  const text = spoken(input);
  const site = webCommand(text);
  if (site) return site;
  // "Open up Safari", "open the calculator app" and "open my pictures folder".
  const open =
    /^open (?:up )?(?:(?:my|the) )?([a-z ]+?)(?: (app|folder))?$/.exec(text);
  if (open) {
    const name = appName(open[1]);
    const kind = open[2];
    if (
      (kind !== "app" && folders.includes(name)) ||
      (kind !== "folder" &&
        (Object.hasOwn(programs, name) ||
          (platform === "win32" && windowsApps.includes(name))))
    )
      return { action: "open", text: name };
  }
  const step = shortcut(text, platform);
  if (step) return step;
  // Keep punctuation keys (press primary+.) intact and accept key aliases.
  // Normalize and validate each candidate in order: the raw text, then
  // prefixes stripped with the literal period kept, then the spoken form.
  // An invalid candidate falls through, so negations and added actions that
  // merely contain "press ..." stay rejected.
  const key = /^press ([\s\S]+)$/i;
  const spaced = input.trim().replace(/\s+/g, " ");
  for (const candidate of [input.trim(), withoutCommandPrefix(spaced), text]) {
    const chord = key.exec(candidate);
    if (!chord) continue;
    const press = normalizeShortcut(chord[1]);
    if (chordOnly.test(press)) return { action: "press", text: press };
  }
  if (text === "click") return { action: "click" };
  const record = /^record (\d+)(?: seconds?)?$/.exec(text);
  if (record) return { action: "record", seconds: +record[1] };
  return quickCommand(input, language);
}

// Resolve a short follow-up only after a successful local scroll. Never infer
// clicks, target coordinates, or a direction from a model's previous actions.
class LocalCommands {
  constructor(now = () => performance.now()) {
    this.now = now;
  }
  reset() {
    this.previous = null;
  }
  match(input, language = "auto") {
    const previous = this.previous;
    this.reset();
    if (this.drawn?.() && clearsScreen(withoutCommandPrefix(input)))
      return { action: "annotate", marks: [{ kind: "clear" }], asked: true };
    if (
      previous &&
      this.now() - previous.at < 15000 &&
      (/^(?:a little more|a bit more|scroll a little more)$/.test(
        spoken(input),
      ) ||
        (chineseCommands(language) &&
          /^(?:再滚动一点|再滾動一點|再捲動一點)[。！？.!?]?$/.test(
            input.trim(),
          )))
    )
      return { action: "scroll", dy: previous.direction * 200 };
    return local(input, language);
  }
  completed(step) {
    if (step.action === "scroll" && step.dy)
      this.previous = { at: this.now(), direction: Math.sign(step.dy) };
  }
}
const actions = [
  "open",
  "launch",
  "visit",
  "cua",
  "move",
  "drag",
  "click",
  "double_click",
  "right_click",
  "scroll",
  "press",
  "type",
  "label",
  "box",
  "line",
  "copy_region",
  "record",
  "wait",
  "screen",
  ...require("./narrate").ACTIONS,
];
// Drawing has a tool of its own (app/annotate.js) and is not offered here.
const { annotateTool, clearsScreen } = require("./annotate");
// So have follow-up questions (app/question.js).
const known = [...actions, "annotate", "ask"];
const number = { type: "number", minimum: 0, maximum: 1000 };
const maxSteps = 8;
const tool = {
  type: "function",
  name: "desktop",
  description: `Perform 1–${maxSteps} ordered actions per call, including waits. All positions and dimensions use 0 to 1000 on each axis. Inspect the new screen before the next batch.`,
  parameters: {
    type: "object",
    required: ["steps"],
    properties: {
      steps: {
        type: "array",
        minItems: 1,
        maxItems: maxSteps,
        items: {
          type: "object",
          required: ["action"],
          properties: {
            action: { type: "string", enum: actions },
            effect: {
              type: "string",
              enum: require("./controls/cost").effects,
              description: "Effect of this action if known.",
            },
            x: number,
            y: number,
            toX: number,
            toY: number,
            w: number,
            h: number,
            text: {
              type: "string",
              description:
                "For visit, use a public HTTPS homepage. For launch, use an installed app name. Otherwise type literal text, a label, shortcut or open alias: " +
                appNames.join(", "),
            },
            id: {
              type: "string",
              description: "Narration block id, for narrate actions.",
            },
            dy: {
              type: "integer",
              description: "Scroll amount. Positive down.",
            },
            seconds: {
              type: "number",
              description: "Recording length, 1–15 seconds",
            },
            screen: {
              type: "integer",
              minimum: 1,
              description:
                "For screen: the number of the screen to look at and use next. Only when the user has more than one.",
            },
          },
        },
      },
    },
  },
};
// Narration has its own tool too: models find it far more readily by name
// than as one more desktop action. Its calls become narrate steps.
const narrateOps = {
  show: "narrate",
  move: "narrate_move",
  resize: "narrate_resize",
  remove: "narrate_remove",
  clear: "narrate_clear",
};
const narrateTool = {
  type: "function",
  name: "narrate",
  description:
    "Show, change or remove a short text block on the user's screen, placed near what it is about. A block that would cover other text moves to the nearest free spot, and the result says where it is. Use it whenever the user asks you to write, show, display or put text on the screen (rather than in an app), and to narrate what you are doing while you work. Text only, at most 3 blocks. Blocks stay on screen, also after the task, until you remove them or the person closes them. They never appear in your screenshots: each result lists the ids showing. Positions and width use 0 to 1000 on each axis.",
  parameters: {
    type: "object",
    required: ["op"],
    properties: {
      op: {
        type: "string",
        enum: Object.keys(narrateOps),
        description:
          "show adds a block (needs text, x and y) or replaces the text of an existing one; move needs x,y; resize needs w (width) or size (text size); remove takes one away; clear removes all.",
      },
      id: {
        type: "string",
        description: "Short name for the block, such as note or step-1.",
      },
      text: {
        type: "string",
        description: "The words, up to 240 characters. Keep it short.",
      },
      x: { ...number, description: "Left edge of the block." },
      y: { ...number, description: "Top edge of the block." },
      w: {
        ...number,
        description:
          "Optional: the widest the block may be. It is never wider than its words.",
      },
      size: {
        type: "number",
        minimum: 12,
        maximum: 72,
        description: "Optional text size in pixels. Normal is 17.",
      },
      color: {
        type: "string",
        description:
          "Optional text color: red, orange, yellow, green, blue, purple, white, black or #RRGGBB.",
      },
    },
  },
};
function narrateSteps(args) {
  const action = narrateOps[args?.op];
  if (!action) throw Error("Use op show, move, resize, remove or clear.");
  const { op: _, ...rest } = args;
  return [{ ...rest, action }];
}
// A model may correct a call that broke a rule this many times in a row.
// Nothing ran, and the same checks apply to the corrected call.
const REJECTIONS = 2;
// What the model is told. Of the step, only its numbers are quoted.
function rejection(error) {
  return (
    "Rejected, nothing ran: " +
    String(error?.message).replace(/\.$/, "") +
    (error?.at ? " (" + error.at + ")" : "") +
    ". Correct it and send one valid tool call."
  );
}
function where(step, index) {
  const given = ["x", "y", "w", "h", "toX", "toY"]
    .filter((key) => step[key] != null)
    .map((key) =>
      typeof step[key] === "number"
        ? key + " " + step[key]
        : key + " is not a number",
    );
  return (
    ["step " + (index + 1), step.action, ...given].join(", ") +
    "; positions need both x and y, from 0 to 1000 across the screen"
  );
}
function validate(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps)
    throw Error(`Expected 1–${maxSteps} actions`);
  for (const [index, step] of steps.entries()) {
    try {
      validateStep(step, steps);
    } catch (error) {
      if (/^Invalid (?:position|region|drag)/.test(error.message))
        error.at = where(step, index);
      throw error;
    }
  }
  return steps;
}
function validateStep(s, steps) {
  if (!s || !known.includes(s.action)) throw Error("Unsupported action");
  require("./narrate").check(s);
  require("./annotate").check(s);
  require("./question").check(s, steps.length);
  const { action: a, x, y, w, h } = s;
  if (
    ["open", "type", "press", "label", "launch", "cua"].includes(a) &&
    (typeof s.text !== "string" ||
      !s.text ||
      s.text.length > (a === "cua" ? 32000 : 5000))
  )
    throw Error("Invalid text");
  if (a === "visit") {
    const site = website(s.text);
    if (!site)
      throw Object.assign(
        Error("Use a website homepage with a valid public HTTPS address."),
        { code: "INVALID_DESTINATION" },
      );
    s.text = site.text;
  }
  if (a === "cua") {
    if (steps.length !== 1) throw Error("Use one native tool at a time");
    require("./cua-actions").parseTool(s.text);
  }
  if (
    a === "launch" &&
    (!/^[\p{L}\p{N}][\p{L}\p{N} .()+&_-]{0,95}$/u.test(s.text) ||
      /\.exe$/i.test(s.text) ||
      s.text.includes("&&"))
  )
    throw Object.assign(Error("Use an installed app name"), {
      code: "INVALID_DESTINATION",
    });
  if (a === "open") {
    const name = appName(s.text);
    if (!appNames.includes(name)) throw Error("Unsupported app");
    s.text = name;
  }
  if (a === "press") {
    s.text = normalizeShortcut(s.text);
    if (!chordOnly.test(s.text)) throw Error("Unsupported shortcut");
  }
  if (a === "scroll" && (!Number.isInteger(s.dy) || Math.abs(s.dy) > 3000))
    throw Error("Invalid scroll amount");
  if (a === "screen") {
    if (!Number.isInteger(s.screen) || s.screen < 1)
      throw Error("Give the number of a screen");
    if (steps.at(-1) !== s)
      throw Error("A change of screen must be the last step");
  }
  if (
    a === "record" &&
    (!Number.isInteger(s.seconds) || s.seconds < 1 || s.seconds > 15)
  )
    throw Error("Record 1–15 seconds");
  if (
    ["move", "drag", "label", "line", "box", "copy_region"].includes(a) ||
    x != null ||
    y != null
  ) {
    if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000))
      throw Error("Invalid position");
  }
  if (
    a === "drag" &&
    (![s.toX, s.toY].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000) ||
      (x === s.toX && y === s.toY))
  )
    throw Error("Invalid drag destination");
  if (
    ["box", "line", "copy_region"].includes(a) &&
    (![w, h].every((n) => Number.isFinite(n) && n > 0) ||
      x + w > 1000 ||
      y + h > 1000)
  )
    throw Error("Invalid region");
}
// Model adapters sometimes use open or launch for a web destination.
// Keep the command validator for saved workflows and local aliases strict.
function modelSteps(steps) {
  if (!Array.isArray(steps) || steps.length > maxSteps) return validate(steps);
  return validate(
    steps.map((step) => {
      if (
        !["open", "launch"].includes(step?.action) ||
        typeof step.text !== "string"
      )
        return step;
      const site = website(step.text);
      if (site) return site;
      if (step.action === "open" && !appNames.includes(appName(step.text))) {
        return { ...step, action: "launch" };
      }
      return step;
    }),
  );
}
// A spoken text that is a whole command by itself, so Scend needn't wait to
// hear whether more follows. "Open Chrome" often goes on, so it isn't one.
function instant(text, language) {
  return ["scroll", "press"].includes(local(text, language)?.action);
}
module.exports = {
  instant,
  modelSteps,
  rejection,
  REJECTIONS,
  chineseCommands,
  spoken,
  trimSentence,
  withoutCommandPrefix,
  local,
  normalizeShortcut,
  LocalCommands,
  programs,
  folders,
  validate,
  tool,
  narrateTool,
  narrateSteps,
  annotateTool,
  localTools: [tool, narrateTool, annotateTool],
  maxSteps,
};
