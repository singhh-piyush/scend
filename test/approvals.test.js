const test = require("node:test");
const assert = require("node:assert/strict");
const { translate } = require("../app/i18n");
const {
  levels,
  availableLevel,
  pauseKind,
  cuaPauseKind,
  approvalLevel,
  asks,
  reads,
  cuaKind,
  cuaRunsCommand,
  describeStep,
  describeCua,
  stepLabel,
} = require("../app/approvals");

test("four approval levels, risky by default, older modes migrate", () => {
  assert.deepEqual(levels, ["everything", "risky", "auto", "autopilot"]);
  for (const level of levels) assert.equal(approvalLevel(level), level);
  assert.equal(approvalLevel(undefined), "risky");
  assert.equal(approvalLevel("bogus"), "risky");
  assert.equal(approvalLevel("__proto__"), "risky");
  assert.equal(approvalLevel("all"), "everything");
  assert.equal(approvalLevel("matters"), "risky");
  assert.equal(approvalLevel("clicks"), "everything");
  assert.equal(approvalLevel("never"), "auto");
});

test("Ask for everything asks for every change", () => {
  assert.equal(asks("everything", { kind: null }), true);
  assert.equal(asks("everything", { kind: "send" }), true);
});

test("Ask for risky actions asks only when something could cost", () => {
  assert.equal(asks("risky", { kind: null }), false);
  for (const kind of ["pay", "send", "delete", "unknown", "run", "agree"])
    assert.equal(asks("risky", { kind }), true, kind);
  // A retry after a failed step asks again.
  assert.equal(asks("risky", { kind: null, recovery: true }), true);
});

test("Autopilot asks only for terminal commands and other apps' calls", () => {
  for (const kind of [null, "pay", "send", "delete", "unknown", "secret"])
    for (const more of [{}, { recovery: true }, { numbered: true }])
      assert.equal(asks("autopilot", { kind, ...more }), false, String(kind));
  assert.equal(asks("autopilot", { kind: "pay", replay: true }), false);
  assert.equal(asks("autopilot", { command: true }), true);
  assert.equal(asks("autopilot", { external: true }), true);
  // The level that was called Auto keeps its cards, and Linux has neither.
  assert.equal(asks("auto", { numbered: true }), true);
  assert.equal(approvalLevel("never"), "auto");
  assert.equal(availableLevel("autopilot", "linux"), "risky");
  assert.equal(availableLevel("autopilot", "win32"), "autopilot");
});

test("Autopilot waits before what can't be undone, and only then", () => {
  for (const kind of ["pay", "delete", "send", "submit", "agree"])
    assert.equal(pauseKind(kind, { name: "x" }), kind);
  for (const kind of [null, "unknown", "move", "record", "secret", "run"])
    assert.equal(pauseKind(kind, { name: "Search" }), null, String(kind));
  // Enter in a browser is usually a search.
  assert.equal(pauseKind("submit", { pressed: true }), null);
  assert.equal(pauseKind("send", { pressed: true }), "send");
  for (const name of ["Shut down", "Restart", "Update and restart", "Sign out"])
    assert.equal(pauseKind(null, { name }), "power", name);
  assert.equal(pauseKind(null, { name: "Restarting tips" }), null);

  const apps = { 1: { id: "slack.exe" }, 2: { id: "notepad.exe" } };
  const appOf = (args) => apps[args.pid];
  const label = (token) => ({ a: "Send", b: "Bold" })[token];
  const kind = (tool, args) => cuaPauseKind(tool, args, label, appOf);
  assert.equal(kind("click", { element_token: "a" }), "send");
  assert.equal(kind("click", { element_token: "b" }), null);
  assert.equal(kind("press_key", { pid: 1, key: "enter" }), "send");
  assert.equal(kind("press_key", { pid: 2, key: "enter" }), null);
  assert.equal(kind("type_text", { pid: 1, text: "hi\n" }), "send");
  assert.equal(kind("get_window_state", { pid: 1 }), null);
  // A series counts as its first such step, with the window it names once.
  assert.equal(
    kind("run_steps", {
      pid: 1,
      steps: [
        { tool: "click", args: { element_token: "b" } },
        { tool: "press_key", args: { key: "enter" } },
      ],
    }),
    "send",
  );
});

test("Auto mode never asks for the user’s own requests", () => {
  for (const kind of [null, "pay", "send", "delete", "unknown"])
    assert.equal(asks("auto", { kind }), false, String(kind));
  assert.equal(asks("auto", { kind: "pay", recovery: true }), false);
  assert.equal(asks("never", { kind: "pay" }), false);
});

test("a native call that can run a terminal command is found in any app reference", () => {
  const appOf = ({ pid }) =>
    ({
      1: { id: "WindowsTerminal.exe" },
      2: { id: "notepad.exe" },
      3: { id: "explorer.exe", box: true },
    })[pid];
  const runs = (tool, args) => cuaRunsCommand(tool, args, appOf);
  assert.equal(runs("press_key", { pid: 1, key: "return" }), true);
  assert.equal(runs("hotkey", { pid: 1, keys: ["ctrl", "v"] }), true);
  assert.equal(runs("type_text", { pid: 1, text: "dir\n" }), true);
  assert.equal(runs("type_text", { pid: 1, text: "dir" }), false);
  assert.equal(runs("right_click", { pid: 1 }), true);
  assert.equal(runs("right_click", { pid: 2 }), false);
  assert.equal(runs("click", { pid: 3, name: "OK" }), true);
  assert.equal(runs("press_key", { pid: 3, key: "enter" }), true);
  assert.equal(runs("click", { pid: 1 }), false);
  assert.equal(runs("press_key", { pid: 2, key: "enter" }), false);
  assert.equal(runs("press_key", { pid: 9, key: "enter" }), false);
  const steps = [
    { tool: "type_text", args: { text: "dir" } },
    { tool: "press_key", args: { key: "enter" } },
  ];
  assert.equal(runs("run_steps", { pid: 1, steps }), true);
  assert.equal(runs("run_steps", { pid: 2, steps }), false);
  assert.equal(runs("get_window_state", { pid: 1 }), false);
  assert.equal(runs("run_steps", {}), false);
});

test("terminal commands ask at every level", () => {
  for (const level of levels)
    assert.equal(asks(level, { kind: "delete", command: true }), true, level);
});

test("numbered selections and saved replays ask at all levels but Autopilot", () => {
  for (const level of levels.filter((level) => level !== "autopilot"))
    for (const floor of ["numbered", "replay", "external"])
      assert.equal(asks(level, { kind: null, [floor]: true }), true, floor);
});

test("reading a window or the screen never asks", () => {
  for (const tool of [
    "get_window_state",
    "list_windows",
    "get_browser_state",
    "verify_state",
    "get_screen_size",
  ])
    assert.equal(reads(tool), true, tool);
  for (const tool of ["click", "type_text", "run_steps", "browser_click"])
    assert.equal(reads(tool), false, tool);
  assert.equal(cuaKind("get_window_state", { pid: 1 }), null);
});

test("native clicks name their target or count as uncertain", () => {
  assert.equal(cuaKind("click", { name: "Send", role: "button" }), "send");
  assert.equal(cuaKind("click", { name: "Next", role: "button" }), null);
  assert.equal(cuaKind("click", { element_token: "s1:4" }), "unknown");
  const label = (token) => ({ "s1:4": "Delete" })[token];
  assert.equal(cuaKind("click", { element_token: "s1:4" }, label), "delete");
  assert.equal(cuaKind("click", { element_token: "s1:9" }, label), "unknown");
  assert.equal(cuaKind("right_click", { name: "Next" }), "unknown");
  assert.equal(cuaKind("drag", {}), "unknown");
  assert.equal(cuaKind("browser_click", { ref: "e12" }), "unknown");
  assert.equal(cuaKind("browser_navigate", { url: "https://a.org" }), null);
  assert.equal(cuaKind("mystery_tool", {}), "unknown");
});

test("native typing and keys ask only when they submit or delete", () => {
  assert.equal(cuaKind("type_text", { text: "hello" }), null);
  assert.equal(cuaKind("type_text", { text: "hello\n" }), "unknown");
  assert.equal(cuaKind("hotkey", { keys: ["cmd", "c"] }), null);
  assert.equal(cuaKind("press_key", { key: "enter" }), "unknown");
  assert.equal(cuaKind("hotkey", { keys: ["ctrl", "enter"] }), "send");
});

test("a batch asks about its most expensive step", () => {
  const steps = (...list) => ({ steps: list });
  assert.equal(
    cuaKind(
      "run_steps",
      steps(
        { tool: "click", args: { name: "Compose" } },
        { tool: "type_text", args: { text: "Hi" } },
      ),
    ),
    null,
  );
  assert.equal(
    cuaKind(
      "run_steps",
      steps(
        { tool: "type_text", args: { text: "Hi" } },
        { tool: "click", args: { element_token: "x" } },
        { tool: "click", args: { name: "Pay now" } },
      ),
    ),
    "pay",
  );
  assert.equal(cuaKind("run_steps", {}), "unknown");
});

test("approvals describe actions in plain words, not tool names", () => {
  assert.equal(
    describeStep({ action: "click" }, { item: { name: "Save" } }),
    "Click “Save”",
  );
  assert.equal(describeStep({ action: "click" }), "Click the marked spot");
  assert.equal(
    describeStep({ action: "type", text: "hello\nworld" }),
    "Type “hello world”",
  );
  assert.equal(
    describeStep({ action: "press", text: "primary+s" }),
    "Press Ctrl+S",
  );
  assert.equal(
    describeStep({ action: "visit", text: "https://www.example.com/a" }),
    "Open example.com",
  );
  assert.equal(
    describeStep({ action: "launch", text: "Open Firefox?" }),
    "Open Firefox",
  );
  assert.equal(
    describeCua("click", { name: "Save", role: "button" }),
    "Click “Save”",
  );
  assert.equal(describeCua("type_text", { text: "cats" }, null), "Type “cats”");
  assert.equal(
    describeCua("run_steps", {
      steps: [
        { tool: "click", args: { name: "Search" } },
        { tool: "type_text", args: { text: "cats" } },
        { tool: "press_key", args: { key: "enter" } },
      ],
    }),
    "Click “Search”, then Type “cats” and 1 more",
  );
  const long = "x".repeat(200);
  assert.ok(describeStep({ action: "type", text: long }).length < 60);
});

test("the bar’s step line is plain and never shows typed text", () => {
  const cua = (tool, args) => ({
    action: "cua",
    text: JSON.stringify({ tool, arguments: args }),
  });
  assert.equal(
    stepLabel(cua("get_window_state", { pid: 3 }), "firefox"),
    "Read Firefox’s window",
  );
  assert.equal(stepLabel(cua("list_windows", {}), ""), "Find windows");
  assert.equal(
    stepLabel(cua("run_steps", { steps: [{}, {}] }), "Notes"),
    "Run 2 steps in Notes",
  );
  assert.equal(
    stepLabel({ action: "type", text: "my password" }, "Firefox"),
    "Type in Firefox",
  );
  assert.equal(stepLabel({ action: "click", x: 1, y: 2 }, ""), "Click");
  // Only an action in the app names it.
  for (const action of ["wait", "annotate", "narrate", "screen"])
    assert.doesNotMatch(stepLabel({ action }, "claude"), /claude/i, action);
  assert.equal(
    stepLabel({ action: "visit", text: "https://news.example.org/x" }, ""),
    "Open news.example.org",
  );
  assert.equal(stepLabel({ action: "cua", text: "{" }, ""), "Use a tool");
});

test("every new approval string has Korean and Chinese text", () => {
  const { translate } = require("../app/i18n");
  const source = require("node:fs").readFileSync(
    require.resolve("../app/approvals.js"),
    "utf8",
  );
  const strings = [
    ...source.matchAll(/tr\(\s*(?:clickWords\[\w+\]\[\d\]|"([^"]+)")/g),
  ]
    .map((m) => m[1])
    .filter(Boolean);
  const clicks = [...source.matchAll(/\["([^"]+\{target\})", "([^"]+)"\]/g)];
  for (const [, a, b] of clicks) strings.push(a, b);
  const withApp = [...source.matchAll(/where\("([^"]+)", "([^"]+)"\)/g)];
  for (const [, a, b] of withApp) strings.push(a, b);
  assert.ok(strings.length > 30, String(strings.length));
  for (const text of new Set(strings))
    for (const locale of ["ko", "zh-Hans", "zh-Hant"])
      assert.notEqual(translate(locale, text), text, locale + ": " + text);
});

test("placeholders are filled once, whatever the translator does", () => {
  const plain = (text) => text;
  assert.equal(
    describeStep(
      { action: "click", x: 1, y: 1 },
      { item: { name: "Save" } },
      plain,
    ),
    "Click “Save”",
  );
  // A name from another app can't expand into another placeholder.
  assert.equal(
    describeStep({ action: "type", text: "a {text} b" }, {}, (text, values) =>
      translate("en", text, values),
    ),
    "Type “a {text} b”",
  );
});

test("a password or code is masked on the card and asks on native calls", () => {
  const step = { action: "type", text: "hunter2" };
  assert.doesNotMatch(describeStep(step, { kind: "secret" }), /hunter2/);
  assert.match(describeStep(step, {}), /hunter2/);
  assert.equal(cuaKind("type_text", { text: "482913" }), "secret");
  assert.equal(cuaKind("type_text", { text: "hello" }), null);
  assert.equal(
    cuaKind("run_steps", {
      steps: [
        { tool: "type_text", args: { text: "sk-abcdefghijklmnopqrstu" } },
        { tool: "click", args: { name: "Send" } },
      ],
    }),
    "secret",
  );
});
