// The only allowed destination is this process's own fixture HWND.
// Use background delivery and fail closed if the target or route changes.
const assert = require("node:assert/strict");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { app, BrowserWindow } = require("electron");
const { Cua } = require("../app/cua");
const { confirmTarget, restricted } = require("../app/workspace");
const { Recovery } = require("../app/tasks");
const { actions, definitions } = require("../app/driver-tools");
const { modelTool } = require("../app/cua-actions");
const { cuaRunsCommand } = require("../app/approvals");
const { toolWindow } = require("../app/controls/target");
const front = require("../app/controls/front");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");

// A call that names a terminal by its title or by an element, with this
// process's own window in front. Scend must see that it is a terminal, so that
// it asks. Every call is refused at that point, so nothing is typed.
async function checkTerminal(driver, win) {
  const name = "Scend terminal check " + process.pid;
  // Each terminal closes by itself once its file is gone. Never end one by the
  // process of its window: Windows Terminal shares it with every other terminal,
  // the one this check runs in included.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-terminal-"));
  const files = [1, 2].map((n) => path.join(dir, String(n)));
  for (const file of files) {
    fs.writeFileSync(file, "");
    spawn(
      "cmd.exe",
      [
        "/d",
        "/c",
        `start "${name}" powershell.exe -NoProfile -Command "while (Test-Path '${file}') { Start-Sleep -Milliseconds 200 }"`,
      ],
      { windowsVerbatimArguments: true, stdio: "ignore" },
    );
    await wait(300);
  }
  const listed = async () =>
    (await driver.call("list_windows", { on_screen_only: true })).windows;
  const titled = async () =>
    (await listed()).filter((w) => w.title?.includes(name));
  let found = [];
  for (let i = 0; i < 40 && found.length < 2; i++) {
    await wait(250);
    found = await titled();
  }
  try {
    console.log("Terminals", JSON.stringify(found));
    assert.equal(found.length, 2);
    win.show();
    await driver.call("bring_to_front", {
      pid: process.pid,
      window_id: Number(win.getNativeWindowHandle().readBigUInt64LE()),
    });
    await wait(400);
    // Judged by the app in front, the calls below wouldn't ask.
    const ahead = front.frontWindow()?.app;
    console.log("In front", ahead?.name);
    assert.equal(ahead?.pid, process.pid);
    const refuse = async (tool, args) => {
      let app, asks, bound;
      await assert.rejects(
        modelTool(
          driver,
          { text: JSON.stringify({ tool, arguments: args }) },
          AbortSignal.timeout(15000),
          (text, info) => {
            bound = info.args;
            app = toolWindow(front, info.args)?.app;
            asks = cuaRunsCommand(
              info.tool,
              info.args,
              (at) => toolWindow(front, at)?.app,
            );
            throw Error("Not allowed here");
          },
        ),
        (error) => {
          if (!bound) throw error;
          return error.message === "Not allowed here";
        },
      );
      console.log("Bound", tool, bound.window_id, app?.name, "asks", asks);
      assert.equal(asks, true);
      return bound;
    };
    const steps = [
      { tool: "type_text", args: { text: "echo scend" } },
      { tool: "press_key", args: { key: "enter" } },
    ];
    // Two windows with this title: it isn't clear which one is meant.
    await assert.rejects(
      modelTool(
        driver,
        {
          text: JSON.stringify({
            tool: "run_steps",
            arguments: { window: name, steps },
          }),
        },
        AbortSignal.timeout(15000),
        assert.fail,
      ),
      { code: "CALL_REJECTED" },
    );
    // Leave one of them open, and read that one.
    fs.rmSync(files[1]);
    for (let i = 0; i < 40 && found.length > 1; i++) {
      await wait(250);
      found = await titled();
    }
    assert.equal(found.length, 1);
    const [one] = found;
    const state = await modelTool(
      driver,
      {
        text: JSON.stringify({
          tool: "get_window_state",
          arguments: { pid: one.pid, window_id: one.window_id },
        }),
      },
      AbortSignal.timeout(15000),
      () => {},
    );
    // As a model does: the snapshot and a row of it.
    const id = /"snapshot_id":"(s[0-9a-f]{8})"/.exec(state)?.[1];
    assert(id, state.slice(0, 600));
    const byToken = await refuse("press_key", {
      element_token: id + ":0",
      key: "enter",
    });
    assert.equal(byToken.window_id, one.window_id);
    const byTitle = await refuse("run_steps", { window: name, steps });
    assert.equal(byTitle.window_id, one.window_id);
    assert.equal(byTitle.pid, one.pid);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
async function run() {
  assert.equal(process.platform, "win32");
  app.setAccessibilitySupportEnabled(true);
  const driver = new Cua(
    path.join(__dirname, "../vendor/win32-" + process.arch),
    path.join(__dirname, "../packaging/cua/scend.cua-theme"),
    () => ({ showCursor: false }),
  );
  const win = new BrowserWindow({
    width: 540,
    height: 320,
    frame: false,
    show: false,
    webPreferences: { backgroundThrottling: false, sandbox: true },
  });
  try {
    const target = {
      pid: process.pid,
      window_id: Number(win.getNativeWindowHandle().readBigUInt64LE()),
    };
    const tools = definitions(await driver.connect());
    const fixture = `<title>Sample sequence test</title>
<button onclick="window.first++;this.textContent='Ready'">Prepare</button>
<button onclick="window.second++;this.textContent='Complete'">Review</button>
<script>window.first=window.second=0</script>`;
    for (const partial of [true, false]) {
      await win.loadURL("data:text/html," + encodeURIComponent(fixture));
      win.showInactive();
      await wait(320);
      const windows = await driver.call("list_windows", {
        pid: target.pid,
        on_screen_only: true,
      });
      const binding = windows.windows.find(
        (w) => w.window_id === target.window_id,
      );
      assert(binding?.app_name);
      const [step] = actions(tools, "run_steps", {
        ...target,
        steps: [
          {
            tool: "click",
            args: { role: "button", name: "Prepare" },
            expect: [
              {
                name: partial ? "Missing fixture control" : "Ready",
                timeout_ms: 1200,
              },
            ],
          },
          {
            tool: "click",
            args: { role: "button", name: "Review" },
            wait_for: { name: "Ready", timeout_ms: 1200 },
            expect: [{ name: "Complete", timeout_ms: 1200 }],
          },
        ],
      });
      const recovery = new Recovery();
      const started = performance.now();
      let reviews = 0,
        ok;
      const out = await modelTool(
        driver,
        restricted(step, binding),
        AbortSignal.timeout(15000),
        async (text) => {
          const request = JSON.parse(text.slice(text.indexOf("\n") + 1));
          assert.equal(request.pid, process.pid);
          assert.equal(request.window_id, target.window_id);
          assert.equal(request.delivery_mode, "background");
          assert(!win.isDestroyed());
          await confirmTarget(driver, binding, AbortSignal.timeout(3000));
          reviews++;
        },
        (complete, report) => {
          ok = complete;
          assert.equal(report.checked, !partial);
          if (!complete) recovery.partial(step, report);
        },
      );
      if (partial) {
        assert.match(out, /Not run: click/);
        const [remaining] = actions(tools, "run_steps", {
          ...target,
          steps: [{ tool: "click", args: { name: "Review", role: "button" } }],
        });
        recovery.assertFresh(remaining);
        const [retry] = actions(tools, "run_steps", {
          ...target,
          steps: [{ tool: "click", args: { name: "Prepare", role: "button" } }],
        });
        assert.throws(() => recovery.assertFresh(retry), {
          code: "ALREADY_SENT",
        });
      }
      console.log(
        "Reviewed sequence time (ms)",
        Math.round(performance.now() - started),
      );
      assert.equal(ok, !partial);
      assert.equal(reviews, 1);
      assert.equal(out.includes("Never replay"), partial);
      const counts = await win.webContents.executeJavaScript(
        "[window.first,window.second]",
      );
      assert.deepEqual(counts, partial ? [1, 0] : [1, 1]);
      console.log(
        "Native sequence",
        partial ? "stopped at failed check" : "finished",
        counts,
      );
    }
    // The same fixture, named by its title only.
    await win.loadURL("data:text/html," + encodeURIComponent(fixture));
    await wait(320);
    let sent;
    await modelTool(
      driver,
      {
        text: JSON.stringify({
          tool: "run_steps",
          arguments: {
            window: "sample sequence",
            steps: [
              { tool: "click", args: { role: "button", name: "Prepare" } },
            ],
          },
        }),
      },
      AbortSignal.timeout(15000),
      (text, { args }) => (sent = args),
      (complete) => assert(complete),
    );
    assert.equal(sent.window_id, target.window_id);
    assert.equal(await win.webContents.executeJavaScript("window.first"), 1);
    await checkTerminal(driver, win);
  } finally {
    await driver.close();
    win.destroy();
  }
}
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
