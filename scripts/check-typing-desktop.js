// Typing where Windows or a browser suggests something, on a real desktop.
// Scend runs with an empty profile and a stand-in model on 127.0.0.1 that
// gives fixed steps. It opens Open and Save windows, Notepad, Chrome and Edge
// with empty profiles, whose every address leads to this script.
// Do not use the computer while it runs.
//   node scripts/start.js scripts/check-typing-desktop.js [part...]
// Parts: dialogs, notepad, chrome, msedge. All of them if none is named.
const { app, BrowserWindow } = require("electron");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs"),
  http = require("node:http"),
  https = require("node:https"),
  os = require("node:os"),
  path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const front = require("../app/controls/front");
const helper = require("../app/controls/windows");

const parts = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const wanted = (part) => !parts.length || parts.includes(part);
const said = (content) => ({ role: "assistant", content });
const desktop = (...steps) => ["desktop", { steps }];
const type = (text) => ({ action: "type", text });
const press = (text) => ({ action: "press", text });

// An Open or Save window of a program that prints the file it was given and
// stays open.
const dialog = (kind, folder) => `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$f = New-Object System.Windows.Forms.Form
$f.Text = 'Scend check'; $f.TopMost = $true; $f.Show(); $f.Activate()
$d = New-Object System.Windows.Forms.${kind}FileDialog
$d.InitialDirectory = '${folder}'
if ($d.ShowDialog($f) -eq 'OK') { [Console]::WriteLine('FILE ' + $d.FileName) }
[System.Windows.Forms.Application]::Run($f)`;

async function run() {
  // The whole path, not a short one such as RUNNER~1.
  const data = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), "scend-typing-")),
  );
  let failed = false;
  const report = (name, ok, detail = "") => {
    failed ||= !ok;
    console.log((ok ? "PASS " : "FAIL ") + name + " · " + detail);
  };

  let queue = [],
    results = [];
  const server = http.createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text || "{}");
    let message;
    if (!body.tools)
      message = said(
        JSON.stringify({ verdicts: [{ met: true, evidence: "stand-in" }] }),
      );
    else {
      const last = body.messages.filter((m) => m.role === "tool").at(-1);
      if (last) results.push(String(last.content));
      const call = queue.shift();
      message = call
        ? {
            role: "assistant",
            tool_calls: [
              {
                id: "call-" + results.length,
                type: "function",
                function: { name: call[0], arguments: JSON.stringify(call[1]) },
              },
            ],
          }
        : said("Finished.");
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
  for (const w of BrowserWindow.getAllWindows())
    if (/(desktop|studio)\.html/.test(w.webContents.getURL())) w.hide();

  // Gives Scend a request and the steps its model answers with.
  const task = async (request, ...calls) => {
    queue = [
      ["plan", { conditions: ["It is done"], todo: ["Do it"] }],
      ...calls,
    ];
    results = [];
    const answer = new Promise((resolve) =>
      bench.events.once("answer", resolve),
    );
    submit(null, request);
    const message = await Promise.race([
      answer,
      wait(20000).then(() => "timed out"),
    ]);
    const told = results.slice(1).join(" | ");
    console.log("  " + request + " · " + message + " · " + told.slice(0, 900));
    return { message, told };
  };
  const inFront = async (test, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const win = front.frontWindow();
      if (win && test(win)) return win;
      await wait(100);
    }
    throw Error("In front: " + JSON.stringify(front.frontWindow()));
  };

  // Open and Save windows suggest files while a path is typed.
  const folder = path.join(data, "files");
  fs.mkdirSync(folder);
  for (const name of ["report-one.txt", "report-two.txt", "notes.txt"])
    fs.writeFileSync(path.join(folder, name), "Scend check");
  for (const [kind, file, steps] of [
    [
      "Open",
      "report-one.txt",
      (f) => [desktop(type(f)), desktop(press("enter"))],
    ],
    ["Open", "report-two.txt", (f) => [desktop(type(f), press("enter"))]],
    ["Save", "report-new.txt", (f) => [desktop(type(f + "\n"))]],
  ]) {
    if (!wanted("dialogs")) break;
    const target = path.join(folder, file);
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-Sta", "-Command", dialog(kind, folder)],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    let printed = "";
    child.stdout.on("data", (chunk) => (printed += chunk));
    await inFront(
      (w) =>
        w.app?.name === "powershell" &&
        w.title !== "" &&
        !/^Scend/.test(w.title),
    );
    await wait(1000);
    await task(`choose ${file} in this ${kind} window`, ...steps(target));
    await wait(700);
    report(
      `a full path in the ${kind} window`,
      printed.trim() === "FILE " + target,
      printed.trim(),
    );
    child.kill();
    await wait(500);
  }

  // A longer text arrives whole, also across the pieces it is sent in.
  if (wanted("notepad")) {
    const line =
      "The quick brown fox jumps over the lazy dog. Été, 你好 and 🌊🌊🌊.\r\n";
    const words = line.repeat(6);
    const notepad = spawn("notepad.exe", { stdio: "ignore" });
    const editor = await inFront((w) => /^notepad$/i.test(w.app?.name || ""));
    await wait(800);
    const started = performance.now();
    // The second part lands in a document that already has text.
    await task("write this in Notepad", desktop(type(line.repeat(4))));
    await wait(1000);
    await task("write more in Notepad", desktop(type(line.repeat(2))));
    const spent = Math.round(performance.now() - started);
    const koffi = require("koffi");
    const user = koffi.load("user32.dll");
    const child = user.func(
      "uintptr_t FindWindowExW(uintptr_t, uintptr_t, str16, str16)",
    );
    const read = user.func("SendMessageW", "intptr_t", [
      "uintptr_t",
      "uint32_t",
      "uintptr_t",
      "void *",
    ]);
    // Windows 11 nests the editor in its own Notepad.
    const box = child(editor.hwnd, 0, "NotepadTextBox", null);
    const field =
      child(editor.hwnd, 0, "Edit", null) ||
      (box && child(box, 0, "RichEditD2DPT", null));
    const buffer = Buffer.alloc(8192);
    const size = field ? Number(read(field, 0x000d, 4096, buffer)) : 0;
    const written = buffer.toString("utf16le", 0, size * 2);
    report(
      "a long text",
      written.replace(/\r\n?/g, "\n") === words.replace(/\r\n/g, "\n"),
      `${written.length} of ${words.length} characters, whole task ${spent} ms`,
    );
    notepad.kill();
  }

  // Browsers complete an address with a page from the history.
  const git = "C:\\Program Files\\Git\\";
  const key = path.join(data, "key.pem"),
    cert = path.join(data, "cert.pem");
  execFileSync(
    git + "usr\\bin\\openssl.exe",
    `req -x509 -newkey rsa:2048 -nodes -days 3 -subj /CN=www.scend-check.com`
      .split(" ")
      .concat("-keyout", key, "-out", cert),
    {
      stdio: "ignore",
      env: { ...process.env, OPENSSL_CONF: git + "usr\\ssl\\openssl.cnf" },
    },
  );
  // A site each: once its first page was visited, that is what a browser offers.
  const site = (n) => `www.scend-check-${n}.com`;
  let pages = [];
  const web = https.createServer(
    { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
    (request, response) => {
      if (
        /^www\.scend-check-/.test(request.headers.host) &&
        !/favicon/.test(request.url)
      )
        pages.push(request.url);
      response.setHeader("Content-Type", "text/html");
      response.end(
        `<title>Page ${request.url}</title><h1>${request.url}</h1><input aria-label=Search>`,
      );
    },
  );
  await new Promise((resolve) => web.listen(0, "127.0.0.1", resolve));
  for (const [name, file] of [
    ["chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"],
    [
      "msedge",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    ],
  ]) {
    if (!wanted(name)) continue;
    const browser = spawn(
      file,
      [
        "--user-data-dir=" + path.join(data, name),
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-sync",
        "--ignore-certificate-errors",
        "--host-resolver-rules=MAP * 127.0.0.1:" + web.address().port,
        "--start-maximized",
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    const window = await inFront((w) => w.app?.name?.toLowerCase() === name);
    await wait(4000);
    const visit = async (request, ...calls) => {
      pages = [];
      const { message, told } = await task(request, ...calls);
      await wait(1500);
      return {
        message,
        told,
        page: pages[0],
        title: front.frontWindow()?.title,
      };
    };
    const bar = press("primary+l"),
      enter = press("enter");
    // How to type an address and open it, and whether Scend sees completions.
    const { completion } = helper;
    for (const [n, [how, sees, steps]] of [
      ["one call each", true, (a) => [desktop(type(a)), desktop(enter)]],
      ["one call", true, (a) => [desktop(type(a), enter)]],
      ["Enter in the text", true, (a) => [desktop(type(a + "\n"))]],
      ["one call", false, (a) => [desktop(type(a), enter)]],
    ].entries()) {
      const video = site(n) + "/watch?v=abc123";
      for (let i = 0; i < 2; i++)
        await visit(
          "open the video in this browser",
          desktop(bar, type(video), enter),
        );
      if (!sees)
        helper.completion = async (options) => {
          const state = await completion(options);
          return state && { ...state, completed: false };
        };
      const seen = await visit(
        "open the site in this browser",
        desktop(bar),
        ...steps(site(n)),
      );
      helper.completion = completion;
      const noticed = /not at the address/.test(seen.told);
      if (sees)
        report(
          `${name} opens the typed address, ${how}`,
          seen.page === "/" && !noticed,
          `${seen.page} · ${seen.title}`,
        );
      else
        report(
          `${name}: a wrong page is noticed`,
          seen.page !== "/" && noticed,
          `${seen.page} · ${seen.told.slice(-300)}`,
        );
    }
    try {
      execFileSync("taskkill", ["/F", "/T", "/PID", String(browser.pid)], {
        stdio: "ignore",
      });
    } catch {}
    await wait(1500);
  }
  app.exit(failed ? 1 : 0);
}

const stop = (error) => {
  console.error("FAIL " + (error?.stack || error));
  app.exit(1);
};
process.on("uncaughtException", stop);
setTimeout(() => stop("Timed out"), 420000).unref();
if (process.platform !== "win32") stop("This check is for Windows.");
else run().catch(stop);
