const test = require("node:test");
const assert = require("node:assert/strict");
const { pillStep } = require("../app/pill-step");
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

test("looking, waiting and pointing are not steps to show", () => {
  for (const step of [
    cua("get_window_state", { pid: 1 }),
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

test("a step stays for the next one, never flickers, and goes when it is old", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const seen = [];
  const line = new StepLine(() => seen.push(line.now?.text ?? null));
  const step = (text) => line.set({ sign: "point", text });
  step("a");
  t.mock.timers.tick(100);
  step("b");
  t.mock.timers.tick(100);
  step("c");
  assert.deepEqual(seen, ["a"]);
  t.mock.timers.tick(500);
  assert.deepEqual(seen, ["a", "c"]);
  t.mock.timers.tick(5000);
  assert.equal(line.now.text, "c");
  // The same step again keeps it up.
  step("c");
  t.mock.timers.tick(5900);
  assert.equal(line.now.text, "c");
  t.mock.timers.tick(200);
  assert.equal(line.now, null);
  step("d");
  step("e");
  line.clear();
  t.mock.timers.tick(9000);
  assert.equal(seen.at(-1), "d");
  assert.equal(line.now, null);
});
