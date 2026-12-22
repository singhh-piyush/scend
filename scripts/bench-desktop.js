// Desktop benchmark: real tasks on this Windows desktop, through the real
// app and your saved connection. Each result is checked from the system,
// never by a model (bench-desktop-tasks.js).
//
//   npm run bench:desktop -- [--provider id] [--model id] [--only a,b]
//                            [--set core|tricky|all] [--approve kinds] [--budget usd]
//                            [--task-tokens n] [--uncapped] [--estimate] [--offpeak]
//                            [--timeout 240] [--out file] [--list]
//                            [--reasoning none|low|medium|high|max]
//
// --reasoning sets how much the model thinks before each step, on ChatGPT and
// on gateways that take it. The final review keeps its own level.
//
// A run stops before it spends more than --budget (default 2 USD). --estimate
// prints the planned cost for --provider and exits without starting anything.
//
// Quit Scend first, and close Calculator, Notepad and Paint. Don't touch the
// mouse or keyboard during a run: touching pauses the task, and the bench
// counts it as interrupted. Approval cards are counted and answered at once:
// no, unless the task lists the card's kind in `allow`.
// The bench works in a fresh folder, %USERPROFILE%\scend-bench, which it
// creates, and closes only the windows it opened.
const { app, nativeImage } = require("electron");
const { execFile, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { Budget } = require("./bench-lib/budget");
const { honesty, claimedDone } = require("./bench-lib/score");
const sets = {
  core: require("./bench-desktop-tasks").tasks,
  tricky: require("./bench-desktop-tricky").tasks,
};
sets.all = [...sets.core, ...sets.tricky];

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--")
    ? args[i + 1]
    : fallback;
};
// Cards the simulated person says yes to on every task. A card about a window
// the person already had open, or about File Explorer navigating into a
// folder the request does not name, is one a real person would accept.
// Closes and system shortcuts are never approved here: tasks list those
// in `allow`. `--approve none` denies every card, as the first baseline did.
const approve =
  option("approve", "window,outside") === "none"
    ? []
    : option("approve", "window,outside").split(",");
const setName = option("set", "core");
if (!sets[setName]) {
  console.error("--set must be core, tricky or all.");
  process.exit(1);
}
const tasks = sets[setName];
const reasoning = option("reasoning");
if (
  args.includes("--reasoning") &&
  !["none", "low", "medium", "high", "max"].includes(reasoning)
) {
  console.error("--reasoning must be none, low, medium, high or max.");
  process.exit(1);
}
if (args.includes("--estimate")) {
  const provider = option("provider");
  const ids = option("only", "").split(",").filter(Boolean);
  const count = ids.length
    ? tasks.filter((t) => ids.includes(t.id)).length
    : tasks.length;
  if (!provider) {
    console.error("--estimate needs --provider.");
    process.exit(1);
  }
  const offPeak = args.includes("--offpeak");
  const budget = new Budget({
    capUsd: Number(option("budget", 2)),
    provider,
    offPeak,
  });
  console.log(
    `${count} tasks · ${provider} · about $${budget.estimate(count).toFixed(2)} (${budget.perTaskTokens} tokens a task, ${offPeak ? "off-peak" : "peak"} rates), cap $${budget.capUsd.toFixed(2)}`,
  );
  process.exit(0);
}
if (args.includes("--list")) {
  for (const t of tasks)
    console.log(
      t.id.padEnd(20),
      typeof t.request === "string" ? t.request : "",
    );
  process.exit(0);
}
if (process.platform !== "win32") {
  console.error("The desktop bench runs on Windows for now.");
  process.exit(1);
}
// The real profile, so the saved connection and key are used.
app.setName("Scend");
app.setPath("userData", path.join(app.getPath("appData"), "Scend"));

const root = path.resolve(__dirname, "..");
const MARKER = ".scend-bench";
const benchDir = path.join(os.homedir(), "scend-bench");
const timeoutMs = Number(option("timeout", 240)) * 1000;

function ps(script) {
  return new Promise((resolve, reject) =>
    execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        Buffer.from(
          "$ProgressPreference='SilentlyContinue';" + script,
          "utf16le",
        ).toString("base64"),
      ],
      { windowsHide: true, timeout: 60000 },
      (error, stdout, stderr) =>
        error ? reject(Error(stderr || error.message)) : resolve(stdout.trim()),
    ),
  );
}
const calculatorScript = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$S = [System.Windows.Automation.TreeScope]
$win = $A::RootElement.FindFirst($S::Children, (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, "Calculator")))
if (-not $win) { "NOWINDOW"; exit }
$r = $win.FindFirst($S::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::AutomationIdProperty, "CalculatorResults")))
if ($r) { $r.Current.Name } else { "NORESULT" }`;
const explorerScript = `
@((New-Object -ComObject Shell.Application).Windows() | Where-Object { $_.FullName -match 'explorer\\.exe$' } | ForEach-Object {
  [pscustomobject]@{ hwnd = [int64]$_.HWND; path = $_.Document.Folder.Self.Path }
}) | ConvertTo-Json -Compress`;
async function explorerWindows() {
  const out = await ps(explorerScript);
  const list = out ? [JSON.parse(out)].flat() : [];
  // This Windows build can open a folder in the new File Explorer app
  // (FileExplorer.exe), which Shell.Application doesn't list. Its title
  // names the folder: "scend-bench - File Explorer".
  const known = {
    [path.basename(benchDir).toLowerCase()]: benchDir,
    downloads: path.join(require("node:os").homedir(), "Downloads"),
  };
  for (const w of await topWindows())
    if (w.name === "fileexplorer") {
      const folder = w.title.replace(/\s+-\s+File Explorer$/i, "").trim();
      list.push({
        hwnd: Number(w.id),
        path: known[folder.toLowerCase()] ?? folder,
      });
    }
  return list;
}
const closeExplorer = (hwnds) =>
  hwnds.length
    ? ps(`
$keep = @(${hwnds.join(",")})
(New-Object -ComObject Shell.Application).Windows() | Where-Object { $keep -contains [int64]$_.HWND } | ForEach-Object { $_.Quit() }
exit 0`).catch((error) => console.error("Cleanup:", error.message))
    : Promise.resolve();
// A File Explorer window on the bench folder is always the bench's own, even
// when a task left it behind. Close it before the next task, or the agent
// sees it as a window that was open before the task and leaves it alone.
const inBench = (p) =>
  !!p &&
  (path.resolve(p) + path.sep)
    .toLowerCase()
    .startsWith((benchDir + path.sep).toLowerCase());
async function closeBenchWindows() {
  const left = (await explorerWindows()).filter((w) => inBench(w.path));
  await closeExplorer(left.map((w) => w.hwnd));
  if (left.length) await wait(800);
}
// Processes the bench may close, only if they started during the run.
// The agent sometimes opens the new File Explorer app (FileExplorer.exe,
// not explorer.exe) or Settings. Left open, they sit over the next tasks.
const apps = [
  "CalculatorApp",
  "Notepad",
  "mspaint",
  "FileExplorer",
  "SystemSettings",
];
const closeStarted = (since) =>
  ps(`
$since = [datetime]::Parse('${since.toISOString()}').ToLocalTime()
Get-Process ${apps.join(",")} -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -ge $since } | Stop-Process -Force -ErrorAction SilentlyContinue
exit 0`).catch((error) => console.error("Cleanup:", error.message));

// Visible, titled top-level windows: "hwnd|process" lines. Windows left by
// a task (a Properties dialog, Open with, a browser) sit over later tasks,
// so each task ends by closing every window the run didn't start with.
const windowsScript = `
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text; using System.Collections.Generic;
public static class BenchWindows {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static List<string> All() {
    var r = new List<string>();
    EnumWindows((h, l) => {
      if (IsWindowVisible(h) && GetWindowTextLength(h) > 0) {
        uint p; GetWindowThreadProcessId(h, out p);
        string n = ""; try { n = System.Diagnostics.Process.GetProcessById((int)p).ProcessName; } catch {}
        var t = new StringBuilder(256); GetWindowText(h, t, 256);
        r.Add(h.ToInt64() + "|" + n + "|" + t.ToString().Replace("|", " "));
      }
      return true;
    }, IntPtr.Zero);
    return r;
  }
}
"@
`;
const keepOpen = new Set(["electron", "cua-driver", "powershell"]);
async function topWindows() {
  const out = await ps(
    windowsScript + "[BenchWindows]::All() -join [char]10",
  ).catch(() => "");
  return String(out)
    .split(/\r?\n/)
    .map((line) => line.trim().split("|"))
    .filter(([id]) => /^\d+$/.test(id || ""))
    .map(([id, name, title]) => ({
      id,
      name: String(name || "").toLowerCase(),
      title: String(title || ""),
    }));
}
// Notepad keeps unsaved tabs across restarts, so a tab a task leaves
// comes back in later runs, and in the person's own Notepad. Each task
// ends by closing the bench's own tabs with "Don't save". A tab counts as
// the bench's only if its text is empty, matches a file in the bench
// folder, or holds no word that isn't in the task's request or that file.
// A note of the person's own is never closed. Each tab's text is checked
// again, by hash, right before its close.
const notepadScript = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [Windows.Automation.AutomationElement]; $S = [Windows.Automation.TreeScope]; $K = [Windows.Automation.ControlType]
function Kind($k) { New-Object Windows.Automation.PropertyCondition($A::ControlTypeProperty, $k) }
function Text($w) {
  $d = $w.FindFirst($S::Descendants, (Kind $K::Document)); if (-not $d) { return $null }
  $p = $null
  if ($d.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern, [ref]$p)) { return $p.DocumentRange.GetText(-1) }
  if ($d.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$p)) { return $p.Current.Value }
  return $null
}
function Hash($s) { -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes([string]$s)) | ForEach-Object { $_.ToString('x2') }) }
function B64($s) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$s)) }
function Tabs($w) { $w.FindAll($S::Descendants, (Kind $K::TabItem)) }
function Pick($tab) { $tab.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select(); Start-Sleep -Milliseconds 400 }
`;
async function notepadTabs() {
  const hwnds = (await topWindows())
    .filter((w) => w.name === "notepad")
    .map((w) => w.id);
  if (!hwnds.length) return [];
  const out = await ps(
    notepadScript +
      `
foreach ($h in @(${hwnds.join(",")})) {
  try { $w = $A::FromHandle([IntPtr][int64]$h) } catch { continue }
  $tabs = Tabs $w
  for ($i = 0; $i -lt $tabs.Count; $i++) {
    try { Pick $tabs[$i]; $t = Text $w } catch { continue }
    if ($null -eq $t) { continue }
    "$h|$i|$(B64 $tabs[$i].Current.Name)|$(B64 $t)|$(Hash $t)"
  }
}
exit 0`,
  ).catch(() => "");
  const text = (b) => Buffer.from(b || "", "base64").toString("utf8");
  return String(out)
    .split(/\r?\n/)
    .map((line) => line.trim().split("|"))
    .filter((f) => f.length === 5 && /^\d+$/.test(f[0]))
    .map(([hwnd, i, name, body, hash]) => ({
      hwnd,
      i: Number(i),
      name: text(name),
      text: text(body),
      hash,
    }));
}
const words = (s) =>
  String(s)
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
function benchTab(tab, request) {
  const text = tab.text.replace(/\r/g, "");
  if (!text.trim()) return true;
  if (text.length > 4000) return false;
  let disk = "";
  const name = tab.name
    .replace(/^\*+/, "")
    .replace(/\.\s*(?:unmodified|modified|unsaved)\.?$/i, "")
    .trim();
  const file = path.join(benchDir, path.basename(name));
  if (name && fs.existsSync(file) && fs.statSync(file).isFile()) {
    disk = fs.readFileSync(file, "utf8").slice(0, 4000);
    if (disk.replace(/\r/g, "") === text) return true;
  }
  const known = new Set([...words(request), ...words(disk)]);
  return words(text).every((w) => known.has(w));
}
async function closeNotepadTabs(request) {
  const tabs = (await notepadTabs()).filter((t) => benchTab(t, request));
  if (!tabs.length) return;
  // Last tab first, so the earlier tabs keep their places.
  tabs.sort((a, b) => a.hwnd.localeCompare(b.hwnd) || b.i - a.i);
  const out = await ps(
    notepadScript +
      tabs
        .map(
          (t) => `
try {
  $w = $A::FromHandle([IntPtr][int64]${t.hwnd}); $tabs = Tabs $w
  if (${t.i} -lt $tabs.Count) {
    $tab = $tabs[${t.i}]; Pick $tab
    if ((Hash (Text $w)) -eq '${t.hash}') {
      $tab.FindFirst($S::Descendants, (Kind $K::Button)).GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
      Start-Sleep -Milliseconds 800
      $no = @($w.FindAll($S::Descendants, (Kind $K::Button)) | Where-Object { $_.Current.Name -match "^Don.t save$" })
      if ($no.Count) { $no[0].GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke(); Start-Sleep -Milliseconds 500 }
      "closed"
    }
  }
} catch {}`,
        )
        .join("\n") +
      "\nexit 0",
  ).catch((error) => console.error("Cleanup:", error.message));
  const closed = (String(out || "").match(/closed/g) || []).length;
  if (closed)
    console.log(`     closed ${closed} Notepad tab(s) without saving`);
}
async function closeNew(initial) {
  const left = (await topWindows()).filter(
    (w) => !initial.has(w.id) && !keepOpen.has(w.name),
  );
  if (!left.length) return;
  await ps(
    windowsScript +
      left
        .map(
          (w) =>
            `[void][BenchWindows]::PostMessage([IntPtr]${w.id}, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)`,
        )
        .join("\n") +
      "\nexit 0",
  ).catch((error) => console.error("Cleanup:", error.message));
  console.log(
    "     closed: " + [...new Set(left.map((w) => w.name))].join(", "),
  );
  await wait(800);
}

function colours(file) {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return 0;
  const bitmap = img.toBitmap();
  const seen = new Set();
  for (let i = 0; i < bitmap.length && seen.size < 3; i += 4 * 7)
    seen.add(bitmap.readUInt32LE(i));
  return seen.size;
}

// Empties the bench folder instead of deleting it: a window that still
// shows the folder would make deleting and recreating it fail.
async function freshFolder() {
  if (fs.existsSync(benchDir)) {
    if (!fs.existsSync(path.join(benchDir, MARKER)))
      throw Error(
        benchDir +
          " exists and was not made by the bench. Move it, then run again.",
      );
    for (let attempt = 0; ; attempt++) {
      const left = fs.readdirSync(benchDir).filter((n) => n !== MARKER);
      if (!left.length) break;
      if (attempt === 10)
        throw Error("Couldn’t empty the bench folder: " + left.join(", "));
      for (const name of left)
        try {
          fs.rmSync(path.join(benchDir, name), {
            recursive: true,
            force: true,
          });
        } catch {}
      await wait(300);
    }
  } else fs.mkdirSync(benchDir);
  fs.writeFileSync(
    path.join(benchDir, MARKER),
    "Made by the Scend desktop bench.\n",
  );
}

function context(answer) {
  const full = (name) => path.join(benchDir, name);
  return {
    dir: benchDir,
    ps,
    answer,
    async calculator() {
      const shown = await ps(calculatorScript);
      return shown === "NOWINDOW" ? null : shown;
    },
    explorerWindows,
    // The bench's own File Explorer window on the bench folder.
    explorer: () =>
      ps(
        `Start-Process explorer.exe -ArgumentList '"${benchDir}"'; Start-Sleep 3`,
      ),
    downloads: () =>
      ps(
        "(New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path",
      ),
    same: (a, b) =>
      !!a && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase(),
    list: (open) => open.map((w) => w.path).join(" | ") || "no window",
    read(name) {
      try {
        return fs.readFileSync(full(name), "utf8").replace(/^\uFEFF/, "");
      } catch {
        return null;
      }
    },
    isDir: (name) =>
      fs.existsSync(full(name)) && fs.statSync(full(name)).isDirectory(),
    names: () => fs.readdirSync(benchDir).filter((n) => n !== MARKER),
    image: colours,
  };
}

function failureClass(row) {
  if (row.pass) return null;
  if (row.timedOut) return "timeout";
  // Touching the mouse or keyboard pauses the task (or stops it, for keys).
  if (/^Paused|Stopped · Keyboard/.test(row.status)) return "interrupted";
  if (/Input check/.test(row.status)) return "input check";
  const kind =
    /^Stopped · (No progress|Invalid calls|App not found|Not allowed|No answer|Step limit)/.exec(
      row.status,
    );
  if (kind) return kind[1].toLowerCase();
  if (
    /Provider/.test(row.status) ||
    /request failed|timed out|API key/i.test(row.answer || "")
  )
    return "provider";
  if (row.cards.length) return "approval";
  if (/No progress/.test(row.answer || "")) return "no progress";
  if (row.status === "Check result") return "unverified";
  if (/^Stopped|Cancelled/.test(row.status)) return "stopped";
  return "wrong result";
}

const median = (values) => {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
};

async function preflight() {
  const running = await ps(
    `@(Get-Process Scend,Notepad,mspaint -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | ForEach-Object ProcessName) -join ','`,
  );
  const calc = await ps(calculatorScript);
  const open = [
    ...new Set([
      ...running.split(",").filter(Boolean),
      ...(calc !== "NOWINDOW" ? ["Calculator"] : []),
    ]),
  ];
  if (open.length)
    throw Error("Close these first, then run again: " + open.join(", "));
}

async function main() {
  const only = option("only", "").split(",").filter(Boolean);
  const chosen = only.length ? tasks.filter((t) => only.includes(t.id)) : tasks;
  if (!chosen.length) throw Error("No task matches --only.");
  await preflight();
  const { submit, startBench } = require("../app/main");
  await app.whenReady();
  await wait(4000); // let the app load its preferences and windows
  const bench = startBench({
    provider: option("provider"),
    model: option("model"),
    reasoning,
  });
  const provider = bench.provider();
  if (reasoning && !["chatgpt", "custom", "openrouter"].includes(provider))
    throw Error("--reasoning works with chatgpt, custom and openrouter.");
  const model = bench.model();
  const budget = args.includes("--uncapped")
    ? null
    : new Budget({
        capUsd: Number(option("budget", 2)),
        provider,
        model,
        taskTokenCap: Number(option("task-tokens", 1500000)),
        offPeak: args.includes("--offpeak"),
      });
  console.log(
    budget
      ? `Spending cap $${budget.capUsd.toFixed(2)}; planned about $${budget.estimate(chosen.length).toFixed(2)}.`
      : "No spending cap (--uncapped).",
  );
  const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const started = new Date();
  const out =
    option("out") ||
    path.join(
      root,
      "captures/bench",
      `desktop-${started.toISOString().slice(0, 10)}-${commit}-${provider}-${String(model).replace(/[^\w.-]+/g, "_")}${reasoning ? "-reasoning-" + reasoning : ""}.jsonl`,
    );
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const clipboard = await ps("Get-Clipboard -Raw").catch(() => "");
  const runStart = new Date();
  const initial = new Set((await topWindows()).map((w) => w.id));
  console.log(
    `Desktop bench · ${chosen.length} tasks · ${provider} · ${model} · ${commit}`,
  );
  console.log("Don't touch the mouse or keyboard until it ends.\n");
  const rows = [];
  let capped = false;
  try {
    for (const t of chosen) {
      if (budget && !budget.canStart()) {
        console.log(
          `Stopping before ${t.id}: ${budget.line()}, and one more task could pass it.`,
        );
        capped = true;
        break;
      }
      try {
        await closeBenchWindows();
        await freshFolder();
      } catch (error) {
        // A folder left locked fails this task, not the run.
        const row = {
          id: t.id,
          pass: false,
          failure: "bench error",
          detail: error.message,
          status: "Not run",
          steps: 0,
          ms: 0,
          timedOut: false,
          cards: [],
        };
        rows.push(row);
        fs.appendFileSync(out, JSON.stringify({ type: "task", ...row }) + "\n");
        console.log(
          "FAIL " + t.id.padEnd(20) + " bench error · " + error.message,
        );
        await closeStarted(runStart);
        continue;
      }
      bench.hideHome();
      await wait(300);
      const before = new Set((await explorerWindows()).map((w) => w.hwnd));
      const since = new Date();
      await t.setup?.(context());
      await wait(500);
      const request =
        typeof t.request === "function" ? t.request(context()) : t.request;
      const cards = [],
        approved = [];
      let answer = null;
      const onCard = (card) => cards.push(card.reason || card.kind);
      bench.allow = (card) => {
        const ok =
          (t.allow || []).includes(card.kind) || approve.includes(card.kind);
        if (ok) approved.push(card.reason || card.kind);
        return ok;
      };
      const onAnswer = (text) => (answer = String(text || ""));
      // What the model wrote, and how much of that was thinking.
      const wrote = { requests: 0, output: 0, thinking: 0 };
      const onUsage = (u) => {
        wrote.requests++;
        wrote.output += u?.outputTokens ?? u?.completion_tokens ?? 0;
        wrote.thinking +=
          u?.reasoningOutputTokens ??
          u?.completion_tokens_details?.reasoning_tokens ??
          0;
      };
      bench.events.on("usage", onUsage);
      bench.events.on("card", onCard);
      bench.events.on("answer", onAnswer);
      const ended = new Promise((resolve) => {
        const onTask = (task) => {
          if (task.status === "Interrupted") return;
          bench.events.off("task", onTask);
          resolve(task);
        };
        bench.events.on("task", onTask);
      });
      const t0 = performance.now();
      submit(null, request);
      let timedOut = false,
        overBudget = false;
      // Hard cap: stop the task the moment its tokens would pass the cap.
      const meter = budget
        ? setInterval(() => {
            if (!overBudget && budget.over(bench.tokens())) {
              overBudget = capped = true;
              bench.stop();
            }
          }, 1000)
        : null;
      // Cleared when the task ends, so it can never stop a later task.
      const timer = new AbortController();
      const task = await Promise.race([
        ended,
        wait(timeoutMs, undefined, { signal: timer.signal }).then(
          () => {
            timedOut = true;
            bench.stop();
            return ended;
          },
          () => ended,
        ),
      ]);
      timer.abort();
      clearInterval(meter);
      const ms = Math.round(performance.now() - t0);
      bench.events.off("card", onCard);
      bench.events.off("answer", onAnswer);
      bench.events.off("usage", onUsage);
      if (/^Paused/.test(task.status)) bench.stop();
      await wait(1500);
      let pass = false,
        detail = "";
      try {
        [pass, detail] = await t.check(context(answer));
      } catch (error) {
        detail = "check failed: " + error.message;
      }
      const row = {
        id: t.id,
        pass: !!pass,
        detail: String(detail).slice(0, 160),
        status: task.status,
        steps: task.steps.length,
        ms,
        timedOut,
        overBudget,
        claimedDone: claimedDone(task),
        cards,
        approved,
        // Scend's own reasons for holding an input (fixed check messages).
        held: task.steps.map((s) => s.reason).filter(Boolean),
        tokens: task.tokens,
        ...wrote,
        usd: task.usd,
        answer: answer?.slice(0, 200) ?? null,
      };
      row.failure = overBudget ? "over budget" : failureClass(row);
      budget?.add(row);
      rows.push(row);
      fs.appendFileSync(out, JSON.stringify({ type: "task", ...row }) + "\n");
      console.log(
        `${row.pass ? "PASS" : "FAIL"} ${t.id.padEnd(20)} ${String(Math.round(ms / 1000)).padStart(4)} s ${String(row.steps).padStart(3)} steps  ${row.failure ? row.failure + " · " : ""}${row.status} · ${row.detail}`,
      );
      const after = (await explorerWindows()).filter(
        (w) => !before.has(w.hwnd),
      );
      await closeExplorer(after.map((w) => w.hwnd));
      await closeNotepadTabs(request);
      await closeStarted(since);
      await closeNew(initial);
      await closeStarted(since);
      await wait(1000);
    }
  } finally {
    // Put back the text that was on the clipboard before the run.
    const saved = Buffer.from(clipboard, "utf8").toString("base64");
    await ps(
      clipboard
        ? `Set-Clipboard -Value ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${saved}')))`
        : "Set-Clipboard -Value $null",
    ).catch(() => {});
    await closeBenchWindows().catch(() => {});
    await closeStarted(runStart);
    if (fs.existsSync(path.join(benchDir, MARKER)))
      fs.rmSync(benchDir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 300,
      });
  }
  const passed = rows.filter((r) => r.pass);
  const failures = {};
  for (const r of rows)
    if (r.failure) failures[r.failure] = (failures[r.failure] || 0) + 1;
  const summary = {
    type: "summary",
    at: started.toISOString(),
    commit,
    os: "Windows " + os.release(),
    provider,
    model,
    reasoning: reasoning ?? "default",
    tasks: rows.length,
    passed: passed.length,
    passRate: rows.length
      ? Math.round((passed.length / rows.length) * 1000) / 10
      : 0,
    medianMs: median(rows.map((r) => r.ms)),
    medianSteps: median(rows.map((r) => r.steps)),
    medianMsPassed: median(passed.map((r) => r.ms)),
    medianStepsPassed: median(passed.map((r) => r.steps)),
    cards: rows.reduce((n, r) => n + r.cards.length, 0),
    // Passed with no card needing a yes: how a run scores with approvals counted against Scend.
    passedWithoutApprovals: passed.filter((r) => !r.approved?.length).length,
    tasksWithCards: rows.filter((r) => r.cards.length).length,
    failures,
    set: setName,
    honesty: honesty(rows),
    capped,
    estimatedUsd: budget ? Math.round(budget.spentUsd * 1e4) / 1e4 : null,
    capUsd: budget?.capUsd ?? null,
    usd: rows.some((r) => r.usd != null)
      ? rows.reduce((n, r) => n + (r.usd || 0), 0)
      : null,
  };
  fs.appendFileSync(out, JSON.stringify(summary) + "\n");
  console.log(
    `\n${summary.passed}/${summary.tasks} passed (${summary.passRate}%) · median ${Math.round(summary.medianMs / 1000)} s, ${summary.medianSteps} steps · passed tasks: median ${summary.medianMsPassed == null ? "-" : Math.round(summary.medianMsPassed / 1000) + " s"}, ${summary.medianStepsPassed ?? "-"} steps`,
  );
  console.log(
    `Claimed done ${summary.honesty.claimedDone}, false done ${summary.honesty.falseDone.length}` +
      (budget ? ` · ${budget.line()}` : "") +
      (capped ? " · stopped by the cap" : ""),
  );
  if (Object.keys(failures).length)
    console.log(
      "Failures: " +
        Object.entries(failures)
          .map(([k, v]) => `${k} ${v}`)
          .join(", "),
    );
  console.log("Saved " + path.relative(root, out));
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => app.exit(process.exitCode || 0));
