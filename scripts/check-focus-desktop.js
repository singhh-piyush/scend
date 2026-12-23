// A task closes the window in front and goes on. Scend must not take the
// focus Windows then gives its bar for the person switching to Scend.
// Scend runs with an empty profile and a stand-in model on 127.0.0.1, and only
// clicks in this check's own windows. It moves the mouse: do not use the
// computer while it runs.
//   node scripts/start.js scripts/check-focus-desktop.js [rounds]
// The first round after a start is the one that failed before the fix.
const { app, BrowserWindow, screen } = require("electron");
const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const isPage = process.env.SCEND_CHECK_PAGE === "1";

// The other app: two windows, and the one in front closes on a click.
async function runPage() {
  app.setPath("userData", process.env.SCEND_CHECK_DATA);
  await app.whenReady();
  app.on("window-all-closed", () => {});
  let windows = {};
  const open = async (name, script) => {
    const win = new BrowserWindow({
      ...screen.getPrimaryDisplay().workArea,
      autoHideMenuBar: true,
    });
    await win.loadURL(
      "data:text/html," +
        encodeURIComponent(
          `<title>${name}</title><body style="background:#f4f6fa"><h1>${name}</h1><script>${script}</script>`,
        ),
    );
    return (windows[name] = win);
  };
  process.on("message", async (m) => {
    let reply;
    if (m.do === "open") {
      for (const win of Object.values(windows))
        if (!win.isDestroyed()) win.destroy();
      windows = {};
      await open("Second window", "");
      const first = await open("First window", "onclick=()=>window.close()");
      first.moveTop();
      first.focus();
      await wait(400);
      reply = first.isFocused();
    } else
      reply = {
        closed: windows["First window"].isDestroyed(),
        front: windows["Second window"].isFocused(),
      };
    process.send({ id: m.id, reply });
  });
  process.on("disconnect", () => app.exit(0));
  process.send({ ready: true });
}

async function run() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "scend-focus-"));
  let failed = false;
  const report = (name, ok, detail = "") => {
    failed ||= !ok;
    console.log(
      (ok ? "PASS " : "FAIL ") + name + (detail ? " · " + detail : ""),
    );
  };
  let queue = [];
  const server = http.createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text || "{}");
    let message = { role: "assistant", content: "Finished." };
    if (!body.tools)
      message.content = JSON.stringify({
        verdicts: [{ met: true, evidence: "stand-in" }],
      });
    else if (queue.length) {
      // A real model takes a while, and the focus is watched meanwhile.
      await wait(1200);
      const [name, input] = queue.shift();
      message = {
        role: "assistant",
        tool_calls: [
          {
            id: "call-" + queue.length,
            type: "function",
            function: { name, arguments: JSON.stringify(input) },
          },
        ],
      };
    }
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: message.tool_calls ? "tool_calls" : "stop",
            message,
          },
        ],
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const root = "http://127.0.0.1:" + server.address().port + "/v1";
  process.env.SCEND_CUSTOM_API_KEY = "stand-in";
  process.env.SCEND_CUSTOM_BASE_URL = root;
  const profile = path.join(data, "scend");
  fs.mkdirSync(profile);
  fs.writeFileSync(
    path.join(profile, "preferences.json"),
    JSON.stringify({
      provider: "custom",
      customBaseUrl: root,
      models: { custom: "stand-in" },
      onboarded: true,
      automaticUpdates: false,
    }),
  );
  app.setPath("userData", profile);
  const { submit, startBench } = require("../app/main");
  await app.whenReady();
  await wait(4000);
  const bench = startBench();
  bench.allow = () => true;

  const child = spawn(process.execPath, [__filename], {
    env: {
      ...process.env,
      SCEND_CHECK_PAGE: "1",
      SCEND_CHECK_DATA: path.join(data, "page"),
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const waiting = new Map();
  let id = 0;
  const ready = new Promise((resolve) =>
    child.on("message", (m) => {
      if (m.ready) return resolve();
      waiting.get(m.id)?.(m.reply);
      waiting.delete(m.id);
    }),
  );
  const ask = (what) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      child.send({ id, do: what });
    });
  await ready;
  const pageOf = (file) =>
    BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL().endsWith(file),
    );
  const rounds = Number(process.argv[2]) || 3;
  for (let round = 1; round <= rounds; round++) {
    const name = "round " + round + ": ";
    pageOf("desktop.html")?.hide();
    let shown = false;
    for (let i = 0; i < 10 && !shown; i++) {
      for (const w of BrowserWindow.getAllWindows())
        if (!w.isDestroyed() && w.isFocused()) w.blur();
      shown = await ask("open");
    }
    if (!shown) throw Error("The test window could not come to the front.");
    // As a person does it: the request is typed in the bar.
    const bar = pageOf("bar.html");
    await wait(400);
    bar.show();
    bar.focus();
    await wait(300);
    queue = [
      ["desktop", { steps: [{ action: "click", x: 500, y: 600 }] }],
      ["desktop", { steps: [{ action: "wait", ms: 300 }] }],
      ["desktop", { steps: [{ action: "wait", ms: 300 }] }],
    ];
    const answer = new Promise((resolve) =>
      bench.events.once("answer", resolve),
    );
    submit(null, "Close First window, then look at Second window");
    const said = await Promise.race([
      answer,
      wait(40000).then(() => "timed out"),
    ]);
    const after = await ask("state");
    report(name + "the first window closed", after.closed);
    report(name + "the task went on", !queue.length, said);
    report(name + "the second window is in front", after.front);
    await wait(1000);
  }
  server.close();
  app.exit(failed ? 1 : 0);
}

const stop = (error) => {
  console.error("FAIL " + (error?.stack || error));
  app.exit(1);
};
process.on("uncaughtException", stop);
if (isPage) runPage().catch(stop);
else if (process.platform !== "win32") {
  console.log("Windows only.");
  app.exit(0);
} else {
  setTimeout(() => stop("Timed out"), 180000).unref();
  run().catch(stop);
}
