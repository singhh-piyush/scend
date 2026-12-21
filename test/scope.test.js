const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  TaskApps,
  systemShortcut,
  gentleShortcut,
  autoAsks,
  costApp,
  noWindow,
  appName,
  shortcutName,
} = require("../app/controls/scope");

const app = (id) => ({ id, name: id.replace(/\.exe$/i, "") });

test("the app in front at the start is in the task", () => {
  const scope = new TaskApps("sum these numbers");
  scope.start(app("EXCEL.EXE"));
  assert.equal(scope.allows(app("EXCEL.EXE")), true);
  assert.equal(scope.allows(app("chrome.exe")), false);
});

test("Scend's own window in front at the start adds nothing", () => {
  const scope = new TaskApps("do something");
  scope.start({ ...app("electron.exe"), self: true });
  assert.equal(scope.allows(app("electron.exe")), false);
});

test("apps named in the request are in the task", () => {
  const scope = new TaskApps("In Calculator, work out 127 x 48");
  assert.equal(scope.allows(app("CalculatorApp.exe")), true);
  assert.equal(scope.allows(app("WINWORD.EXE")), false);
  const word = new TaskApps("Open Word and type hello");
  assert.equal(word.allows(app("WINWORD.EXE")), true);
});

test("the new File Explorer app counts as File Explorer", () => {
  const scope = new TaskApps(
    "Open File Explorer and show the Downloads folder",
  );
  assert.equal(scope.allows(app("FileExplorer.exe")), true);
  assert.equal(scope.allows(app("explorer.exe")), true);
  assert.equal(
    new TaskApps("Close Notepad").allows(app("FileExplorer.exe")),
    false,
  );
  assert.equal(appName(app("FileExplorer.exe")), "File Explorer");
});

test("names match whole words only", () => {
  // "word" inside "password" or "Wordle" is not Word.
  assert.equal(
    new TaskApps("change my password").allows(app("WINWORD.EXE")),
    false,
  );
  assert.equal(new TaskApps("play Wordle").allows(app("WINWORD.EXE")), false);
  assert.equal(
    new TaskApps("open the codebook").allows(app("Code.exe")),
    false,
  );
});

test("the runaway run from 19 Dec 2026 would have asked", () => {
  // Claude was in front; the request named File Explorer. The model then
  // clicked in Chrome, Firefox and Word.
  const scope = new TaskApps(
    "Open File Explorer and go to C:\\Users\\me\\scend-test",
  );
  scope.start(app("claude.exe"));
  scope.launched("File Explorer", null);
  assert.equal(scope.allows(app("explorer.exe")), true);
  assert.equal(scope.allows(app("claude.exe")), true);
  for (const id of ["chrome.exe", "firefox.exe", "WINWORD.EXE"])
    assert.equal(scope.allows(app(id)), false, id);
});

test("apps the task opened are in the task", () => {
  const scope = new TaskApps("make a note");
  scope.launched("Notepad", app("Notepad.exe"));
  assert.equal(scope.allows(app("Notepad.exe")), true);
  const later = new TaskApps("write it down");
  later.launched("notepad", null);
  assert.equal(later.allows(app("Notepad.exe")), true);
});

test("an approved app stays allowed for the rest of the task", () => {
  const scope = new TaskApps("copy the total");
  assert.equal(scope.allows(app("chrome.exe")), false);
  scope.allow(app("chrome.exe"));
  assert.equal(scope.allows(app("chrome.exe")), true);
});

test("an unknown app always asks", () => {
  const scope = new TaskApps("anything");
  scope.start(app("claude.exe"));
  assert.equal(scope.allows(null), false);
  assert.equal(scope.allows(undefined), false);
});

test("system shortcuts are recognised", () => {
  for (const keys of [
    ["META", "D"],
    ["win"],
    ["alt", "tab"],
    ["Alt", "F4"],
    ["ctrl", "alt", "delete"],
    ["ctrl", "esc"],
    "meta+r",
  ])
    assert.equal(systemShortcut(keys, "win32"), true, String(keys));
  for (const keys of [
    ["ctrl", "c"],
    ["enter"],
    ["alt", "f"],
    ["ctrl", "shift", "esc", "x"],
    [undefined],
  ])
    assert.equal(systemShortcut(keys, "win32"), false, String(keys));
});

test("a launch with no window is reported", () => {
  // What Cua returned for File Explorer's packaged app on Windows 11.
  assert.equal(
    noWindow({ active: false, pid: 0, running: true, windows: [] }),
    true,
  );
  assert.equal(noWindow({ active: true, windows: [] }), false);
  assert.equal(noWindow({ windows: [{ window_id: 1 }] }), false);
  assert.equal(noWindow(undefined), false);
  assert.equal(noWindow("Launched"), false);
});

test("the card names the app and the shortcut", () => {
  assert.equal(appName(app("WINWORD.EXE")), "Word");
  assert.equal(appName(app("chrome.exe")), "Chrome");
  assert.equal(appName(app("Discord.exe")), "Discord");
  assert.equal(appName(app("CalculatorApp.exe")), "Calculator");
  assert.equal(appName(null), "");
  assert.equal(appName(app("x".repeat(80) + ".exe")).length, 40);
  assert.equal(shortcutName(["win", "d"], "win32"), "Win+D");
  assert.equal(shortcutName("meta+d", "win32"), "Win+D");
  assert.equal(shortcutName(["alt", "tab"], "win32"), "Alt+Tab");
  assert.equal(shortcutName("alt+f4", "win32"), "Alt+F4");
  assert.equal(
    shortcutName(["ctrl", "alt", "delete"], "win32"),
    "Ctrl+Alt+Del",
  );
});

test("the Store app frame is never taken for the app", () => {
  const { frameHost } = require("../app/controls/front");
  assert.equal(frameHost({ id: "ApplicationFrameHost.exe" }), true);
  assert.equal(frameHost({ id: "applicationframehost" }), true);
  assert.equal(frameHost({ id: "CalculatorApp.exe" }), false);
  assert.equal(frameHost(null), false);
  // A scope never allows the frame by name, so one Store app can't open
  // the door to every other.
  const scope = new TaskApps("open calculator");
  scope.launched("calculator", app("CalculatorApp.exe"));
  assert.equal(scope.allows(app("Time.exe")), false);
});

test("the Store app frame is never allowed", () => {
  const scope = new TaskApps("click in the window");
  scope.start(app("ApplicationFrameHost.exe"));
  scope.allow(app("ApplicationFrameHost.exe"));
  assert.equal(scope.allows(app("ApplicationFrameHost.exe")), false);
});

test("the taskbar and desktop are named, not taken for File Explorer", () => {
  const { shellPart } = require("../app/controls/front");
  assert.deepEqual(shellPart("Shell_TrayWnd"), {
    id: "taskbar",
    name: "Taskbar",
  });
  assert.deepEqual(shellPart("Shell_SecondaryTrayWnd").id, "taskbar");
  assert.deepEqual(shellPart("Progman").id, "desktop");
  assert.deepEqual(shellPart("WorkerW").id, "desktop");
  assert.equal(shellPart("CabinetWClass"), null);
  // A task that started on the desktop may not click the taskbar or a
  // File Explorer window without asking.
  const scope = new TaskApps("close calculator");
  scope.start({ id: "desktop", name: "Desktop" });
  assert.equal(scope.allows({ id: "taskbar", name: "Taskbar" }), false);
  assert.equal(scope.allows(app("explorer.exe")), false);
  assert.equal(scope.allows({ id: "desktop", name: "Desktop" }), true);
  assert.equal(
    appName({ id: "ShellExperienceHost.exe", name: "ShellExperienceHost" }),
    "Windows shell",
  );
});

// Windows by handle: { hwnd, app, title } as front.js reads them.
const win = (hwnd, id, title = "") => ({ hwnd, app: app(id), title });

test("windows open before the task are out of scope unless the request names them", () => {
  // The person's own Explorer (10) and Notepad (20) were open; the task
  // asked for File Explorer, so only windows the task opens count.
  const scope = new TaskApps(
    "Open File Explorer and go to C:\\Users\\me\\scend-bench",
    [10, 20],
  );
  assert.equal(scope.allowsWindow(win(10, "explorer.exe", "Downloads")), false);
  assert.equal(scope.allowsWindow(win(11, "explorer.exe", "Home")), true);
  // A window already showing the folder the request names is named.
  assert.equal(
    scope.allowsWindow(win(10, "explorer.exe", "scend-bench - File Explorer")),
    true,
  );
  // "Close Notepad" names the open Notepad; "Open Notepad …" does not.
  assert.equal(
    new TaskApps("Close Notepad.", [20]).allowsWindow(
      win(20, "Notepad.exe", "saved.txt - Notepad"),
    ),
    true,
  );
  assert.equal(
    new TaskApps("Open Notepad and write a list", [20]).allowsWindow(
      win(20, "Notepad.exe", "*shopping.txt - Notepad"),
    ),
    false,
  );
  // By file name in the title.
  assert.equal(
    new TaskApps("Open note.txt in Notepad and type hi", [20]).allowsWindow(
      win(20, "Notepad.exe", "*note.txt - Notepad"),
    ),
    true,
  );
  // A launch that brings up an open window (Calculator has one) allows it.
  const calc = new TaskApps("Open Calculator and work out 2+2", [30]);
  assert.equal(
    calc.allowsWindow(win(30, "CalculatorApp.exe", "Calculator")),
    false,
  );
  calc.launched(
    "Calculator",
    app("CalculatorApp.exe"),
    win(30, "CalculatorApp.exe", "Calculator"),
  );
  assert.equal(
    calc.allowsWindow(win(30, "CalculatorApp.exe", "Calculator")),
    true,
  );
  // Where windows can't be listed, apps decide as before.
  assert.equal(
    new TaskApps("Open File Explorer").allowsWindow(win(10, "explorer.exe")),
    true,
  );
});

test("close keys: only windows the task opened close without a card", () => {
  const { closeShortcut } = require("../app/controls/scope");
  for (const keys of [
    "alt+f4",
    "ctrl+w",
    "ctrl+f4",
    "ctrl+shift+w",
    "primary+w",
  ])
    assert.equal(closeShortcut(keys, "win32"), true, keys);
  for (const keys of ["ctrl+s", "alt+tab", "w", "ctrl+shift+s"])
    assert.equal(closeShortcut(keys, "win32"), false, keys);
  const scope = new TaskApps("Close Notepad.", [20]);
  assert.equal(scope.existed(20), true);
  assert.equal(scope.existed(21), false);
});

test("a declined target stays declined by every other route", () => {
  const { isShell } = require("../app/controls/scope");
  const scope = new TaskApps(
    "Rename draft.txt in C:\\bench to final.txt",
    [10, 40, 50],
  );
  // No to Word: its other windows, a key into it and a launch of it are no too.
  scope.decline("outside", win(40, "WINWORD.EXE", "Report"));
  assert.equal(scope.refused({ win: win(40, "WINWORD.EXE") }), "outside");
  assert.equal(
    scope.refused({ win: win(41, "WINWORD.EXE", "Other") }),
    "outside",
  );
  assert.equal(scope.refused({ launch: "Word" }), "outside");
  assert.equal(scope.refused({ launch: "winword" }), "outside");
  assert.equal(scope.refused({ launch: "Notepad" }), null);
  assert.equal(scope.refused({ win: win(11, "explorer.exe") }), null);
  // No to one open window of an app the task uses: only that window.
  scope.decline("window", win(10, "explorer.exe", "Downloads"));
  assert.equal(scope.refused({ win: win(10, "explorer.exe") }), "window");
  assert.equal(scope.refused({ win: win(11, "explorer.exe") }), null);
  assert.equal(scope.refused({ launch: "File Explorer" }), null);
  // No to a system shortcut: every other one, and the taskbar, Start and
  // the desktop, which reach the same place by clicks.
  scope.decline("system", null);
  assert.equal(scope.refused({ system: true }), "system");
  assert.equal(scope.refused({ win: win(60, "taskbar") }), "system");
  assert.equal(
    scope.refused({ win: win(61, "StartMenuExperienceHost.exe") }),
    "system",
  );
  assert.equal(isShell(app("SearchHost.exe")), true);
  // No to closing a window: Ctrl+W, Alt+F4 or its Close button on that
  // window are refused; closing a window the task opened is not.
  scope.decline("close", win(50, "Notepad.exe", "saved.txt - Notepad"));
  assert.equal(
    scope.refused({ win: win(50, "Notepad.exe"), close: true }),
    "close",
  );
  assert.equal(
    scope.refused({ win: win(51, "Notepad.exe"), close: true }),
    null,
  );
  assert.equal(scope.refused({ win: win(50, "Notepad.exe") }), null);
});

test("Win+E and Win+I open one app; other Windows-key shortcuts don't", () => {
  const { launchShortcut, TaskApps } = require("../app/controls/scope");
  assert.equal(launchShortcut(["win", "e"], "win32").id, "explorer");
  assert.equal(launchShortcut("e+Win", "win32").id, "explorer");
  assert.equal(launchShortcut(["win", "i"], "win32").id, "systemsettings");
  for (const keys of [
    ["win", "d"],
    ["win", "r"],
    ["win"],
    ["ctrl", "e"],
    ["win", "shift", "e"],
  ])
    assert.equal(launchShortcut(keys, "win32"), null, keys.join("+"));
  assert.equal(launchShortcut(["win", "e"], "linux"), null);
  // Only a task that names the app may use it as a launch.
  const asked = new TaskApps("Open the Downloads folder in File Explorer.");
  const other = new TaskApps("Open Downloads.");
  const opens = launchShortcut(["win", "e"], "win32");
  assert.equal(asked.allows(opens), true);
  assert.equal(other.allows(opens), false);
});

test("a taskbar button names its app; other taskbar controls don't", () => {
  const { taskbarApp } = require("../app/controls/scope");
  assert.deepEqual(taskbarApp("File Explorer - 2 running windows pinned"), {
    name: "File Explorer",
  });
  assert.deepEqual(taskbarApp("Calculator - 1 running window"), {
    name: "Calculator",
  });
  assert.deepEqual(taskbarApp("Google Chrome pinned"), {
    name: "Google Chrome",
  });
  for (const name of ["Start", "Search", "Show Hidden Icons", "", null])
    assert.equal(taskbarApp(name), null, String(name));
});

test("a second launch finds the window the first launch of the task opened", () => {
  const win = (hwnd, id, title) => ({ hwnd, app: app(id), title });
  const scope = new TaskApps("Open Notepad and type hi", [20]);
  assert.equal(scope.launchedWindow("Notepad"), null);
  scope.launched(
    "Notepad",
    app("Notepad.exe"),
    win(40, "Notepad.exe", "Untitled - Notepad"),
  );
  assert.equal(scope.launchedWindow("notepad"), 40);
  assert.equal(scope.launchedWindow("Calculator"), null);
  // A window the person had open before the task is never reused this way.
  const mine = new TaskApps("Open Notepad", [20]);
  mine.launched(
    "Notepad",
    app("Notepad.exe"),
    win(20, "Notepad.exe", "todo.txt - Notepad"),
  );
  assert.equal(mine.launchedWindow("Notepad"), null);
  // A launch that brought up no window records nothing.
  const none = new TaskApps("Open Notepad", []);
  none.launched("Notepad", null, null);
  assert.equal(none.launchedWindow("Notepad"), null);
});

test("a window the request names by its title belongs to the task, whatever its app", () => {
  const win = (hwnd, id, title) => ({ hwnd, app: app(id), title });
  const scope = new TaskApps(
    "Create a new folder named Reports in C:\\Users\\me\\scend-bench.",
    [10, 11],
  );
  assert.equal(
    scope.allowsWindow(win(10, "explorer.exe", "scend-bench - File Explorer")),
    true,
  );
  // Another window of that app, and other apps, still ask.
  assert.equal(
    scope.allowsWindow(win(11, "explorer.exe", "Downloads - File Explorer")),
    false,
  );
  assert.equal(
    scope.allowsWindow(win(12, "chrome.exe", "New Tab - Google Chrome")),
    false,
  );
  // A declined window stays declined.
  scope.decline(
    "window",
    win(10, "explorer.exe", "scend-bench - File Explorer"),
  );
  assert.equal(
    scope.refused({
      win: win(10, "explorer.exe", "scend-bench - File Explorer"),
    }),
    "window",
  );
});

test("a window counts by its title only for an exact path or file name, in File Explorer or a new window", () => {
  const win = (hwnd, id, title) => ({ hwnd, app: app(id), title });
  const scope = new TaskApps(
    "Rename draft.txt to final.txt in C:\\Users\\me\\scend-bench.",
    [10, 20],
  );
  const allows = (w) => scope.allowsWindow(w);
  // File Explorer showing the folder the request names, open before or not.
  assert.equal(
    allows(win(10, "explorer.exe", "scend-bench - File Explorer")),
    true,
  );
  assert.equal(
    allows(
      win(
        11,
        "FileExplorer.exe",
        "scend-bench and 2 more tabs - File Explorer",
      ),
    ),
    true,
  );
  // Only the exact name: no part of it, nothing longer.
  assert.equal(allows(win(10, "explorer.exe", "bench - File Explorer")), false);
  assert.equal(allows(win(10, "explorer.exe", "scend - File Explorer")), false);
  assert.equal(
    allows(win(10, "explorer.exe", "scend-bench-old - File Explorer")),
    false,
  );
  // Another app's window: only one that appeared during the task.
  assert.equal(allows(win(20, "Notepad.exe", "draft.txt - Notepad")), false);
  assert.equal(allows(win(30, "Notepad.exe", "*draft.txt - Notepad")), true);
  assert.equal(
    allows(win(31, "Notepad.exe", "notes on draft.txt - Notepad")),
    false,
  );
  assert.equal(allows(win(32, "chrome.exe", "scend - Google Chrome")), false);
  // Without a list of open windows, no window counts as new.
  assert.equal(
    new TaskApps("Open draft.txt").allowsWindow(
      win(30, "Notepad.exe", "draft.txt - Notepad"),
    ),
    false,
  );
  // A quoted path may hold spaces; its words alone don't count.
  const spaced = new TaskApps(
    'Make a folder named Q3 in "C:\\Users\\me\\My Files"',
    [],
  );
  assert.equal(
    spaced.allowsWindow(win(40, "explorer.exe", "My Files - File Explorer")),
    true,
  );
  assert.equal(
    spaced.allowsWindow(win(40, "explorer.exe", "My - File Explorer")),
    false,
  );
});

test("Auto asks outside the task only where a mistake would last", () => {
  const chrome = app("chrome.exe");
  for (const kind of ["outside", "window"]) {
    assert.equal(autoAsks(kind, { app: chrome, lasting: false }), false);
    assert.equal(autoAsks(kind, { app: chrome, lasting: true }), true);
  }
  // An app Scend can't name is no reason to stop either.
  assert.equal(autoAsks("outside", { app: null, lasting: false }), false);
  // Start's power menu ends the session; its other buttons don't.
  const start = app("StartMenuExperienceHost.exe");
  for (const name of ["Shut down", "Restart", "Sign out", "Update and restart"])
    assert.equal(autoAsks("outside", { app: start, name }), true, name);
  assert.equal(autoAsks("outside", { app: start, name: "Paint" }), false);
  assert.equal(autoAsks("outside", { app: chrome, name: "Restart" }), false);
  // Closing a window the person had open: only when they mentioned it.
  assert.equal(autoAsks("close", { mentioned: true }), false);
  assert.equal(autoAsks("close", { mentioned: false }), true);
  // A batch that also deletes or pays asks, whatever else it does.
  assert.equal(autoAsks("system", { gentle: true, lasting: true }), true);
  assert.equal(autoAsks("close", { mentioned: true, lasting: true }), true);
});

test("Auto lets shortcuts through that only switch or show windows", () => {
  for (const keys of [
    "win+d",
    "alt+tab",
    "alt+shift+tab",
    "win",
    "win+e",
    "meta+shift+s",
    "win+left",
    "ctrl+esc",
  ]) {
    assert.equal(gentleShortcut(keys), true, keys);
    assert.equal(autoAsks("system", { gentle: gentleShortcut(keys) }), false);
  }
  for (const keys of [
    "win+r",
    "win+x",
    "win+l",
    "ctrl+alt+delete",
    "alt+f4",
    "win+ctrl+d",
    "",
  ])
    assert.equal(gentleShortcut(keys), false, keys);
  // Not known to be gentle: ask.
  assert.equal(autoAsks("system", {}), true);
});

test("deleting on the desktop or in either File Explorer has a cost", () => {
  const { cost } = require("../app/controls/cost");
  const del = { action: "press", text: "delete" };
  for (const id of ["explorer.exe", "FileExplorer.exe", "desktop"])
    assert.equal(cost(del, { app: costApp(app(id)) }), "delete", id);
  assert.equal(cost(del, { app: costApp(app("Notepad.exe")) }), null);
  assert.equal(costApp(null), null);
});

test("folders inside the named folder belong to the task", (t) => {
  const named = fs.mkdtempSync(path.join(os.tmpdir(), "scend-scope-"));
  t.after(() => fs.rmSync(named, { recursive: true, force: true }));
  fs.mkdirSync(path.join(named, "Archive", "2025"), { recursive: true });
  fs.mkdirSync(path.join(named, "v1.app"));
  fs.writeFileSync(path.join(named, "report"), "");
  const scope = new TaskApps("Move report into Archive", [10]);
  // Windows drive paths don't exist on every test machine.
  scope.folders = [named];
  const shows = (hwnd, name, id = "explorer.exe") =>
    scope.allowsWindow(win(hwnd, id, name + " - File Explorer"));

  // The person's own window: another folder of the same name doesn't count
  // until the window has shown the named folder.
  assert.equal(shows(10, "Archive"), false);
  assert.equal(shows(10, path.basename(named)), true);
  assert.equal(shows(10, "Archive"), true);
  assert.equal(shows(10, "2025"), true);
  // Back up again, and a folder whose name looks like an app's.
  assert.equal(shows(10, "Archive"), true);
  assert.equal(shows(10, "v1.app"), true);

  // A window the task opened starts inside right away, one level at a time.
  assert.equal(shows(11, "2025"), false);
  assert.equal(shows(11, "Archive"), true);
  assert.equal(shows(11, "2025"), true);

  // Not files, other folders, tricks with dots or slashes, or other apps.
  for (const name of ["report", "Downloads", "..", ".", "Archive/2025"])
    assert.equal(shows(12, name), false, name);
  assert.equal(shows(13, "Archive", "chrome.exe"), false);
});

test("a task that continues another keeps the windows that one opened", () => {
  const paint = win(40, "mspaint.exe", "Untitled - Paint");
  const goal = "Open Paint and draw a sun";
  const first = new TaskApps(goal, [10]);
  first.launched("Paint", app("mspaint.exe"), paint);
  first.allow(app("chrome.exe"));
  first.end([40, 10]);
  // Before: the window counted as the person's.
  assert.equal(new TaskApps(goal, [10, 40]).allowsWindow(paint), false);

  const next = new TaskApps(goal, [10, 40, 50]);
  next.resume(first);
  assert.equal(next.allowsWindow(paint), true);
  assert.equal(next.existed(40), false);
  // The person's windows stay theirs, and approvals don't carry over.
  assert.equal(next.existed(10), true);
  assert.equal(next.allowsWindow(win(50, "mspaint.exe", "Cat - Paint")), false);
  assert.equal(next.allows(app("chrome.exe")), false);

  // A second stop keeps it too, and an app the request didn't name.
  next.end([40, 10, 50]);
  const third = new TaskApps("make it brighter", [10, 40, 50]);
  third.resume(next);
  assert.equal(third.allowsWindow(paint), true);
});
