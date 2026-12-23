const test = require("node:test");
const assert = require("node:assert/strict");
const { modelTool } = require("../app/cua-actions");
const { cuaRunsCommand } = require("../app/approvals");
const { toolWindow } = require("../app/controls/target");

const CHROME = { pid: 10, window_id: 100 };
const SHELL = { pid: 20, window_id: 200 };
const windows = [
  {
    ...CHROME,
    app_name: "chrome.exe",
    title: "How to use PowerShell - Chrome",
  },
  { ...SHELL, app_name: "powershell.exe", title: "Windows PowerShell" },
  { pid: 30, window_id: 300, app_name: "notepad.exe", title: "a - Notepad" },
  { pid: 30, window_id: 301, app_name: "notepad.exe", title: "b - Notepad" },
];
// Chrome is in front.
const info = (id) => {
  const w = windows.find((w) => w.window_id === id);
  return w && { hwnd: id, title: w.title, app: { id: w.app_name, pid: w.pid } };
};
const front = {
  windowInfo: (id) => info(id) ?? null,
  windowsOf: (pid) =>
    windows.filter((w) => w.pid === pid).map((w) => w.window_id),
  frontWindow: () => info(100),
};
const point = { type: "object", properties: {} };
const tools = new Map(
  ["click", "type_text", "press_key", "hotkey", "get_window_state"].map((n) => [
    n,
    { inputSchema: point },
  ]),
);
tools.set("run_steps", {
  inputSchema: {
    properties: {
      steps: {
        items: {
          properties: { tool: { enum: ["click", "type_text", "press_key"] } },
        },
      },
    },
  },
});
function driver() {
  const sent = [];
  return {
    sent,
    connect: async () => tools,
    async call(tool, args) {
      if (tool === "list_windows") return { windows };
      if (tool === "get_window_state")
        // As the driver answers a short read: rows, and no list of elements.
        return { ...args, snapshot_id: "s0000002a", tree_markdown: "- [1] x" };
      sent.push([tool, args]);
      return {
        executed: args.steps?.length,
        ok: true,
        observation: { snapshot_id: "s0000002b" },
      };
    },
  };
}
// Runs a call as Scend does. Says whether it asks as a terminal command.
async function run(cua, tool, args) {
  let asks;
  await modelTool(
    cua,
    { text: JSON.stringify({ tool, arguments: args }) },
    new AbortController().signal,
    async (text, info) => {
      asks = cuaRunsCommand(
        info.tool,
        info.args,
        (target) => toolWindow(front, target)?.app,
      );
    },
    () => {},
  );
  return asks;
}
const dir = [
  { tool: "type_text", args: { text: "dir" } },
  { tool: "press_key", args: { key: "enter" } },
];

test("a terminal command asks, however the call names the terminal's window", async () => {
  const cua = driver();
  await run(cua, "get_window_state", { ...SHELL });
  const element_token = "s0000002a:1";
  for (const [tool, args] of [
    ["run_steps", { ...SHELL, steps: dir }],
    ["run_steps", { window: "Windows PowerShell", steps: dir }],
    ["run_steps", { app: "PowerShell", steps: dir }],
    ["run_steps", { app: "powershell", window: "windows power", steps: dir }],
    ["press_key", { target: { kind: "window", ...SHELL }, key: "enter" }],
    ["press_key", { element_token, key: "enter" }],
    // The read that came back with the first batch.
    ["press_key", { element_token: "s0000002b:4", key: "enter" }],
    ["type_text", { element_token, text: "dir\n" }],
    ["press_key", { ...SHELL, key: "v", modifiers: ["ctrl"] }],
    ["click", { ...SHELL, x: 5, y: 5, button: "right" }],
  ]) {
    const name = tool + " " + JSON.stringify(args);
    assert.equal(await run(cua, tool, args), true, name);
    // What was judged is what gets the input.
    const [, sent] = cua.sent.at(-1);
    assert.equal(sent.window_id, 200, name);
    assert.equal(sent.pid, 20, name);
    assert(!("window" in sent || "app" in sent || "target" in sent), name);
  }
});

test("other apps don't ask, with a terminal in the background or in front", async () => {
  const cua = driver();
  const order = front.frontWindow;
  try {
    for (const id of [100, 200]) {
      front.frontWindow = () => info(id);
      for (const args of [
        { app: "Google Chrome", steps: dir },
        { window: "a - notepad", steps: dir },
        { app: "Notepad", steps: dir },
      ])
        assert.equal(await run(cua, "run_steps", args), false);
    }
  } finally {
    front.frontWindow = order;
  }
});

test("a call that names no single window sends nothing and never falls back", async () => {
  const cua = driver();
  await run(cua, "get_window_state", { ...SHELL });
  for (const [tool, args] of [
    ["run_steps", { window: "PowerShell", steps: dir }],
    ["run_steps", { window: "Notepad", steps: dir }],
    ["run_steps", { window: "Terminal", steps: dir }],
    ["run_steps", { app: "Excel", steps: dir }],
    ["press_key", { element_token: "s000000ff:1", key: "enter" }],
    ["press_key", { ...CHROME, element_token: "s0000002a:1", key: "enter" }],
    [
      "press_key",
      { ...CHROME, target: { kind: "window", ...SHELL }, key: "enter" },
    ],
    [
      "run_steps",
      {
        ...CHROME,
        steps: [{ tool: "click", args: { element_token: "s0000002a:1" } }],
      },
    ],
    ["click", { scope: "desktop", x: 5, y: 5 }],
  ])
    await assert.rejects(
      run(cua, tool, args),
      { code: "CALL_REJECTED" },
      tool + " " + JSON.stringify(args),
    );
  assert.deepEqual(cua.sent, []);
});
