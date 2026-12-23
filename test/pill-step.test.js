const test = require("node:test");
const assert = require("node:assert/strict");
const { pillStep, titled } = require("../app/pill-step");
const { StepLine } = require("../app/bar-state");
const { translate } = require("../app/i18n");

const cua = (tool, args = {}) => ({
  action: "cua",
  text: JSON.stringify({ tool, arguments: args }),
});
const says = (step, app) => pillStep(step, app)?.text;

test("the pill names the website, app or keys of a step", () => {
  assert.deepEqual(
    pillStep({ action: "visit", text: "https://www.youtube.com/watch?v=a" }),
    { sign: "web", text: "Going to youtube.com" },
  );
  assert.equal(
    says(cua("browser_navigate", { url: "https://a.org/?token=x" })),
    "Going to a.org",
  );
  assert.equal(says({ action: "launch", text: "notepad" }), "Opening Notepad");
  assert.equal(
    says({ action: "launch", text: "C:\\Users\\me\\private.txt" }),
    "Opening an app",
  );
  assert.equal(
    says({ action: "click", x: 1, y: 2 }, "msedge"),
    "Clicking in Edge",
  );
  assert.equal(says({ action: "double_click" }, ""), "Clicking");
  assert.equal(
    says(cua("scroll"), "explorer.exe"),
    "Scrolling in File Explorer",
  );
  assert.equal(
    says(cua("run_steps", { steps: [{}] }), "chrome"),
    "Working in Chrome",
  );
});

test("a window named by its title gives the app, unless two apps have it", () => {
  const win = (id, title) => ({ app: { id, name: id }, title });
  const windows = () => [
    win("claude", "Claude"),
    null,
    { app: null, title: "Untitled - Notepad" },
    win("notepad", "Untitled - Notepad"),
    win("notepad", "horses - Notepad"),
    win("chrome", "How to use Paint"),
    win("mspaint", "Untitled - Paint"),
  ];
  assert.equal(titled("notepad", windows).app.id, "notepad");
  assert.equal(titled("Paint", windows), null);
  assert.equal(titled("Excel", windows), null);
  for (const none of [undefined, " ", 3])
    assert.equal(titled(none, windows), null);
});

test("the pill never shows typed text, also when it is typed key by key", () => {
  for (const step of [
    { action: "type", text: "hunter2" },
    cua("type_text", { text: "hunter2" }),
    cua("set_value", { value: "hunter2" }),
    cua("browser_type", { text: "hunter2" }),
    cua("run_steps", {
      steps: [{ tool: "type_text", args: { text: "hunter2" } }],
    }),
  ])
    assert.doesNotMatch(JSON.stringify(pillStep(step, "notepad")), /hunter2/);
  for (const text of ["h", "7", "H", "shift+h", "alt+h", "hunter2", ""])
    assert.equal(says({ action: "press", text }), "Pressing keys", text);
  assert.equal(says(cua("press_key", { key: "h" })), "Pressing keys");
  assert.equal(says({ action: "press", text: "enter" }), "Pressing Enter");
  assert.equal(says({ action: "press", text: "primary+s" }), "Pressing Ctrl+S");
  assert.equal(
    says({ action: "press", text: "shift+tab" }),
    "Pressing Shift+Tab",
  );
});

test("looking says so and names no app", () => {
  for (const tool of ["get_window_state", "get_browser_state", "verify_state"])
    assert.equal(
      says(cua(tool, { pid: 1 }), "claude"),
      "Looking at the screen",
    );
});
test("waiting, lists and pointing are not steps to show", () => {
  for (const step of [
    cua("list_windows"),
    { action: "cua", text: "{" },
    { action: "wait" },
    { action: "annotate" },
    { action: "ask" },
    undefined,
  ])
    assert.equal(pillStep(step, "chrome"), null);
});

test("every step has Korean and Chinese words", () => {
  const source = require("node:fs").readFileSync(
    require.resolve("../app/pill-step.js"),
    "utf8",
  );
  const words = [
    ...source
      .replace(/^\s*\/\/.*$/gm, "")
      .matchAll(/"([A-Z][a-z]+ing\b[^"]*)"/g),
  ].map((m) => m[1]);
  assert(words.length >= 16, String(words.length));
  for (const text of words)
    for (const locale of ["ko", "zh-Hans", "zh-Hant"])
      assert.notEqual(translate(locale, text), text, locale + ": " + text);
});

test("a step stays while it runs, then for the next one, and goes when it is old", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const line = new StepLine(() => {});
  const text = () => line.now?.text;
  const look = { sign: "", text: "Looking at the screen", look: true };
  line.set({ sign: "keys", text: "Typing" });
  // Typing a long text takes a while.
  t.mock.timers.tick(20000);
  assert.equal(text(), "Typing");
  line.rest();
  t.mock.timers.tick(3000);
  // Looking in between is not news, and does not keep old words up.
  line.set(look);
  line.rest();
  assert.equal(text(), "Typing");
  t.mock.timers.tick(StepLine.most - 3000);
  assert.equal(line.now, null);
  line.set(look);
  assert.equal(text(), "Looking at the screen");
  line.set({ sign: "point", text: "Clicking" });
  assert.equal(text(), "Clicking");
  line.rest();
  // The next step starts over.
  line.set({ sign: "point", text: "Clicking" });
  t.mock.timers.tick(9000);
  assert.equal(text(), "Clicking");
  line.clear();
  assert.equal(line.now, null);
});
