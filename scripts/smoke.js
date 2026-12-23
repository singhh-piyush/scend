process.on("uncaughtException", (e) => {
  console.error(e);
  process.exitCode = 1;
});
// These independent suites share one Electron process. A slow renderer
// launch must not consume the time needed by the later audio assertions.
// Keep individual poll limits and a bounded watchdog for each phase.
let phase = "startup, controls and setup";
let started = performance.now();
const watchdog = setTimeout(() => {
  console.error("Smoke timeout in " + phase);
  process.exit(1);
}, 35000).unref();
function nextPhase(name) {
  console.log("Smoke:", phase, Math.round(performance.now() - started), "ms");
  if (!name) return clearTimeout(watchdog);
  phase = name;
  started = performance.now();
  watchdog.refresh();
}
const {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  nativeImage,
  session,
} = require("electron");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const dir = fs.mkdtempSync(
  require("node:path").join(require("node:os").tmpdir(), "scend-test-"),
);
app.setPath("userData", dir);
if (process.env.SCEND_REDUCED_TEST)
  app.commandLine.appendSwitch("force-prefers-reduced-motion");
// Keep a login entry out of the real desktop config while the smoke test runs.
const xdg = require("node:path").join(dir, "xdg");
process.env.XDG_CONFIG_HOME = xdg;
app.getPreferredSystemLanguages = () => ["en-US"];
delete process.env.OPENAI_API_KEY;
delete process.env.AI_GATEWAY_API_KEY;
delete process.env.DEEPSEEK_API_KEY;
process.env.SCEND_CUSTOM_API_KEY = "synthetic-gateway-key";
process.env.SCEND_CUSTOM_BASE_URL = "https://gateway.example.com/team/v1/";
delete process.env.OPENROUTER_API_KEY;
delete process.env.TRUSTEDROUTER_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.HYPRLAND_INSTANCE_SIGNATURE;
// The screen is simulated here. Don’t ask GNOME to share the real one.
delete process.env.WAYLAND_DISPLAY;
delete process.env.SCEND_WAYLAND_LOCAL;
if (process.platform === "linux") {
  const probe = require("node:path").join(__dirname, "smoke-wayland.js");
  for (const scenario of ["stale-hyprland", "no-display", "niri"]) {
    const { status, stderr, stdout } = require("node:child_process").spawnSync(
      process.execPath,
      [probe, dir, scenario],
      { encoding: "utf8", timeout: 8000 },
    );
    assert.equal(status, scenario === "niri" ? 0 : 1, scenario + "\n" + stderr);
    if (scenario === "niri") assert.match(stdout, /Local commands only/);
    else assert.match(stderr, /SCEND_WAYLAND_LOCAL requires/);
  }
  console.log("Wayland local-only startup passed");
}
// Keep a reference to the same driver the command handler uses so tests
// can intercept all input, including the Linux factory's return value.
const driver =
  process.platform === "linux"
    ? require("../app/linux").linux()
    : require("../app/native");
if (process.platform === "linux") require("../app/linux").linux = () => driver;
// Keep physical input on the host out of the simulated takeover scenarios.
if (process.platform === "win32") driver.mouseDown = () => false;
require("../app/codex").Server = class {
  async account() {
    return false;
  }
  close() {}
};
const start = performance.now();
// Keep local performance samples out of the public CI log.
const logTiming = (...args) => {
  if (!process.env.CI) console.log(...args);
};
// Deny display capture during the login-start check and count the requests.
// Wrapping here, before app/main registers its handler, keeps the real screen
// out of reach until a manual launch is expected to share it.
let denyDisplay = false;
let displayRequests = 0;
let displayWrapped = false;
app.whenReady().then(() => {
  const target = session.defaultSession;
  const register = target.setDisplayMediaRequestHandler.bind(target);
  target.setDisplayMediaRequestHandler = (handler) => {
    displayWrapped = true;
    return register((request, callback) => {
      if (!denyDisplay) return handler(request, callback);
      displayRequests++;
      callback(null);
    });
  };
});
// Never dispatch actual pointer or keyboard input from synthetic desktop tests.
const { Cua } = require("../app/cua");
Cua.prototype.connect = async () => new Map();
Cua.prototype.cursor = async () => {};
Cua.prototype.call = async (name, args) => {
  if (name === "list_windows")
    return {
      windows: [
        {
          pid: 999999,
          window_id: 12,
          app_name: "Test Editor",
          title: "Synthetic",
          bounds: { x: 50, y: 10, width: 500, height: 300 },
        },
      ],
    };
  if (name === "get_screen_size")
    return require("electron").screen.getPrimaryDisplay().bounds;
  if (name === "click") return driver.click(args);
  if (name === "scroll")
    return driver.scroll(
      args.amount * 120 * (args.direction === "down" ? 1 : -1),
    );
  if (name === "press_key") return driver.press(args.key);
  assert.fail("Unexpected native tool: " + name);
};
let invokeBar;
const shortcuts = require("electron").globalShortcut;
const registerShortcut = shortcuts.register.bind(shortcuts);
shortcuts.register = (keys, fn) => {
  if (keys === "Control+Space") invokeBar = fn;
  return registerShortcut(keys, fn);
};
const { Tray } = require("electron");
let testTray;
const setMenu = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (menu) {
  testTray = this;
  return setMenu.call(this, menu);
};
require("../app/main");
assert.equal(process.env.SCEND_CUSTOM_API_KEY, undefined);
let whisperReady = true;
ipcMain.removeHandler("routerModels");
ipcMain.handle("routerModels", () => [
  { id: "google/gemini-4-neon", audio: true },
  { id: "anthropic/claude-haiku-5.5", audio: false },
]);
ipcMain.removeHandler("gatewayModels");
ipcMain.handle("gatewayModels", (_, id) => ({
  models: [
    { id: "google/vision" },
    { id: "google/gemini-4-neon-fast" },
    { id: "openai/gpt-5.4-mini" },
    ...(id === "trustedrouter" ? [{ id: "anthropic/claude-haiku-5.5" }] : []),
  ],
  speech:
    id === "custom" ||
    (["chatgpt", "openrouter", "trustedrouter"].includes(id) && whisperReady),
}));
ipcMain.removeHandler("localModels");
ipcMain.removeHandler("localSetup");
let guideData = {
  ollama: "qwen3-vl:4b-instruct",
  studio: "Qwen Local+adapter",
  speech: false,
};
ipcMain.handle("localSetup", () => guideData);
ipcMain.handle("localModels", (_, id) => ({
  models:
    id === "studio"
      ? ["Qwen Local+adapter"]
      : ["qwen3-vl:4b-instruct", "qwen3-vl:8b-instruct"],
  speech: id === "studio",
  error: "",
}));
app
  .whenReady()
  .then(async () => {
    let bar, desktop;
    for (let i = 0; i < 200; i++) {
      const windows = BrowserWindow.getAllWindows();
      bar = windows.find((w) => w.webContents.getURL().endsWith("bar.html"));
      desktop = windows.find((w) =>
        w.webContents.getURL().endsWith("desktop.html"),
      );
      if (bar && desktop?.isVisible()) break;
      await wait(50);
    }
    Tray.prototype.setContextMenu = setMenu;
    assert(bar && desktop?.isVisible(), "App window did not appear");
    // Offscreen checks still need a compositor frame after every resize.
    desktop.webContents.setBackgroundThrottling(false);
    assert(!bar.isVisible());
    assert(desktop.isResizable() && !desktop.isAlwaysOnTop());
    // Record what opens and closes Settings, for a readable timeout message.
    const sent = [];
    const send0 = bar.webContents.send.bind(bar.webContents);
    bar.webContents.send = (channel, ...args) => {
      if (channel === "ui") sent.push(args[0]);
      return send0(channel, ...args);
    };
    await desktop.webContents
      .executeJavaScript(`window.settingsLog = ["start hidden=" + $("settings").hidden + " setup=" + setupActive()];
      for (const name of ["openSettings", "closeSettings", "beginSetup", "leaveSetup"]) {
        const real = window[name];
        window[name] = function (...args) {
          settingsLog.push(name + JSON.stringify(args.slice(1)) + " first=" + !prefs?.onboarded);
          return real.apply(this, args);
        };
      }
      0;`);
    // A login launch or a request for a different mode must leave this
    // session hidden. An explicit second launch in the same mode reveals it.
    desktop.hide();
    const secondLaunch = (args, waylandOnly) =>
      app.emit("second-instance", {}, ["scend", ...args], dir, {
        waylandOnly,
      });
    secondLaunch(["--login"], false);
    assert(!desktop.isVisible());
    secondLaunch([], true);
    assert(!desktop.isVisible());
    secondLaunch([], false);
    assert(desktop.isVisible());
    const onBar = (code) => bar.webContents.executeJavaScript(code);
    const onDesktop = (code) => desktop.webContents.executeJavaScript(code);
    let run = onDesktop;
    const check = async (code) => {
      for (let i = 0; i < 160; i++) {
        if (await run(code)) return;
        await wait(25);
      }
      throw Error(
        "Timeout waiting for " +
          code +
          " " +
          (await run("document.body.innerText.slice(0,300)")) +
          "\nBar " +
          (await onBar(
            "JSON.stringify([bar.offsetWidth,bar.offsetHeight,document.activeElement.id])",
          )) +
          "\nState " +
          (await onDesktop(
            `JSON.stringify({size:[innerWidth,innerHeight],setup: setupActive(), provider: $("provider").value, onboarded: prefs?.onboarded, page, log: settingsLog})`,
          )) +
          "\nUI " +
          sent.slice(-40).join(" "),
      );
    };
    const checkBar = async (code) => {
      const previous = run;
      run = onBar;
      try {
        await check(code);
      } finally {
        run = previous;
      }
    };
    assert(desktop.isVisible());
    logTiming(
      "Visible after initial wait",
      Math.round(performance.now() - start),
      desktop.getBounds(),
    );
    await check(
      'setupActive() && setupAt===0 && $("setupGroups").children.length===3',
    );
    const capturePointing = require("./capture-pointing-fixtures");
    const preview = async (name) => {
      const target = {
        model: "#setupGroups button",
        voice: "#typeOnly",
        approvals: "#setupNext",
        home: "#homeModel",
        provider: "#provider",
      }[name];
      if (target) await capturePointing(desktop, name, target);
      if (!process.env.SCEND_DESKTOP_PREVIEW) return;
      await wait(530);
      const file = require("node:path").join(dir, name + ".png");
      fs.writeFileSync(file, (await desktop.webContents.capturePage()).toPNG());
      console.log("Preview", file);
    };
    await preview("model");
    if (process.platform === "win32") {
      await check("navigator.windowControlsOverlay.visible");
      const rect = await run(
        "navigator.windowControlsOverlay.getTitlebarAreaRect().toJSON()",
      );
      const bounds = desktop.getBounds();
      const point = require("electron").screen.dipToScreenPoint({
        x: Math.round(bounds.x + (bounds.width + rect.width) / 2),
        y: bounds.y + Math.round(rect.height / 2),
      });
      // Windows Snap uses HTMAXBUTTON (9) on the real non-client area.
      const hitTest = require("koffi")
        .load("user32.dll")
        .func("intptr_t SendMessageW(void *, uint32_t, uintptr_t, intptr_t)");
      const hit = hitTest(
        desktop.getNativeWindowHandle().readBigUInt64LE(),
        0x84,
        0,
        (point.y << 16) | (point.x & 65535),
      );
      assert.equal(
        Number(hit),
        9,
        JSON.stringify({ rect, bounds, point, hit: Number(hit) }),
      );
      const transition = async (action, event = action) => {
        const changed = new Promise((resolve) => desktop.once(event, resolve));
        desktop[action]();
        await changed;
      };
      await transition("maximize");
      assert(desktop.isMaximized());
      await transition("unmaximize");
      await transition("minimize");
      assert(desktop.isMinimized());
      await transition("restore");
      desktop.focus();
      await check("Math.abs(innerWidth-" + bounds.width + ")<=1");
      console.log("Native Snap target, maximize, minimize and restore passed");
    }
    await run(
      '$("setupGroups").children[1].click();$("setupProvider").value="gemini";$("setupProvider").onchange()',
    );
    await check('!$("api").hidden && !$("setupNext").disabled');
    await run("setupNext()");
    await check(
      'setupAt===0 && $("setupError").textContent.includes("Google Gemini API key")',
    );
    await run('$("setupBack").click()');
    await check('setupAt===0 && $("setupBack").hidden');
    await run('$("skipModel").click()');
    await check('setupAt===1 && !$("setupNext").disabled');
    desktop.close();
    await wait(300);
    assert(!desktop.isVisible() && !desktop.isDestroyed());
    testTray.emit("click");
    assert(desktop.isVisible());
    await check('setupAt===1 && !$("setupNext").disabled');
    await preview("voice");
    await run("setupNext()");
    await check(
      'setupAt===2 && document.querySelector("#levels input:checked").value==="risky"',
    );
    await preview("approvals");
    await run('$("setupBack").click()');
    await check('setupAt===1 && !$("setupNext").disabled');
    await run('$("typeOnly").hidden?setupNext():$("typeOnly").click()');
    await check('setupAt===2 && !$("setupNext").disabled');
    await run("setupNext()");
    await check('setupAt===3 && $("setupKeys").children.length>0');
    await preview("ready");
    await run("setupNext()");
    await check('!$("home").hidden && !prefs.configured && prefs.onboarded');
    await preview("home");
    const full = desktop.getContentSize();
    desktop.setContentSize(360, 480);
    await check(
      'innerWidth<=361 && $("launch").scrollWidth<=$("launch").clientWidth && $("navigation").scrollWidth<=$("navigation").clientWidth',
    );
    for (const tab of ["Voice", "Access", "Instructions", "Advanced"]) {
      await run(`$("tab${tab}").click()`);
      await check(
        `!$("settings").hidden && page==="${tab}" && $("sections").scrollWidth<=$("sections").clientWidth`,
      );
    }
    await run('openSettings(null,false,"Appearance")');
    await run('$("theme").value="light"; $("theme").onchange()');
    await check(
      'matchMedia("(prefers-color-scheme:light)").matches && $("sections").scrollWidth<=$("sections").clientWidth',
    );
    await preview("compact");
    await run('$("theme").value="dark"; $("theme").onchange()');
    await check('matchMedia("(prefers-color-scheme:dark)").matches');
    await run('$("navHome").click()');
    desktop.setContentSize(...full);
    await check("innerWidth>560");
    desktop.close();
    testTray.emit("click");
    await wait(320);
    assert(
      desktop.isVisible() && desktop.isFocused() && desktop.getOpacity() === 1,
    );
    console.log("Narrow layout, light theme and reopening mid-close passed");
    for (const value of ["everything", "risky"]) {
      await run('$("homeReview").click()');
      await check(
        '!$("settings").hidden && page==="Access" && $("settingsActions").hidden',
      );
      // Settings apply as they change, with nothing to press.
      await run(
        '$("reviewMode").value="' + value + '";$("reviewMode").onchange()',
      );
      await check('!prefs.configured && prefs.reviewMode==="' + value + '"');
      await run('$("navHome").click()');
    }
    // Launch closes the window and opens the bar, ready to type.
    assert(await run('!$("noTasks").hidden && !$("tasks").children.length'));
    await run('$("launch").click()');
    run = onBar;
    await check(
      'document.activeElement===input && !$("bar").classList.contains("arriving")',
    );
    assert(!desktop.isVisible() && bar.isVisible());
    await run('scend.send("command","label Hello")');
    await check('message==="Done"');
    bar.hide();
    secondLaunch([], false);
    run = onDesktop;
    await check('$("tasks").querySelector(".taskRow")');
    await preview("session");
    assert(
      await run(
        '$("noTasks").hidden && $("tasks").querySelector(".taskRow b").textContent==="Label" && !$("tasks").textContent.includes("Hello") && !!$("tasks").querySelector(".day")',
      ),
    );
    await run('$("tasks").querySelector("summary").click()');
    await check(
      '$("tasks").querySelector(".steps li")?.textContent.startsWith("Label") && !!$("tasks").querySelector(".facts")',
    );
    await preview("task");
    // Find shows the matching rows from every section.
    await run('$("tabFind").click()');
    await check('page==="Find" && document.activeElement===$("findText")');
    await run('$("findText").value="mouse";$("findText").oninput()');
    await check(
      '$("pointerMode").offsetWidth>0 && !$("theme").offsetWidth && $("findNone").hidden',
    );
    await run('$("findText").value="zzz";$("findText").oninput()');
    await check('!$("findNone").hidden && !$("pointerMode").offsetWidth');
    await preview("settings");
    await run("openSettings()");
    await run('$("provider").value="gemini";loadProvider()');
    await preview("provider");
    await require("./smoke-controls")(bar);
    await run("leaveSetup()");
    await check(
      '!setupActive() && $("connectionPage").contains($("connectionDetails"))',
    );
    console.log("Setup flow steps and its connection check passed");
    await check(
      '!$("replyOptions").hidden && $("speakReplies").checked && !$("geminiVoice").disabled',
    );
    if (await run('scend.invoke("activity").then(a=>a.windowSupport)')) {
      await run('$("listWindows").click()');
      await check('$("workWindow").options.length===2');
      await run('$("workWindow").selectedIndex=1;$("workWindow").onchange()');
      await check('workScope==="Test Editor"');
      assert.equal(
        await onBar('$("modeText").textContent'),
        "Window · Test Editor",
      );
      await run('$("workWindow").selectedIndex=0;$("workWindow").onchange()');
      await check('workScope===""');
      console.log("Background target picker and exit passed");
    }
    await run("refreshActivity(true)");
    await onBar('scend.send("command","scroll down")');
    await checkBar('message.includes("Nothing executed")');
    const history = await run('scend.invoke("activity")');
    assert(history.simulation);
    assert.equal(history.entries[0].steps[0].state, "Preview");
    assert.equal(history.entries[0].steps[0].action, "scroll");
    await onBar(
      'status("");scend.send("command","visit https://excalidraw.com/")',
    );
    await checkBar(
      'message.includes("excalidraw.com") && message.includes("Nothing executed")',
    );
    assert.equal(
      (await run('scend.invoke("activity")')).entries[0].steps[0].state,
      "Preview",
    );
    await run("listTasks()");
    await check(
      '!!$("answer").closest(".task") && !$("answer").hidden && $("answer").textContent.includes("Nothing executed")',
    );
    await run("refreshActivity(false)");
    {
      const { shell } = require("electron");
      const open = shell.openExternal,
        originalCall = Cua.prototype.call;
      const urls = [];
      try {
        shell.openExternal = async (url) => urls.push(url);
        Cua.prototype.call = async function (name, args, ...rest) {
          if (name !== "launch_app")
            return originalCall.call(this, name, args, ...rest);
          assert.deepEqual(Object.keys(args), ["urls"]);
          urls.push(...args.urls);
        };
        await onBar(
          'status("");scend.send("command","visit https://excalidraw.com/")',
        );
        await checkBar('message.includes("Website requested")');
        assert.deepEqual(urls, ["https://excalidraw.com/"]);
        const activity = await run('scend.invoke("activity")');
        assert.equal(activity.entries[0].steps[0].state, "Sent");
        assert.doesNotMatch(JSON.stringify(activity), /excalidraw/i);
        console.log(
          "Explicit website command, simulation and redacted activity passed",
        );
      } finally {
        shell.openExternal = open;
        Cua.prototype.call = originalCall;
      }
    }
    assert.deepEqual(
      (await run('scend.invoke("activity","clear")')).entries,
      [],
    );
    await onBar('status("")');
    await run('$("geminiVoice").value="Kore"; $("geminiVoice").onchange()');
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.geminiVoice)'),
      "Kore",
    );
    await run('$("speakReplies").click()');
    await check('!$("speakReplies").disabled && $("geminiVoice").disabled');
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.speakReplies)'),
      false,
    );
    await run('$("speakReplies").click()');
    await check(
      '!$("geminiVoice").disabled && $("geminiVoice").value==="Kore"',
    );
    await check(
      '$("language").value==="auto" && $("language").options.length>150',
    );
    // Exercise the native height limit with a Preferences page that must scroll.
    await run('$("tabAccess").click()');
    assert.equal(await run('$("reviewMode").value'), "risky");
    assert(
      await run(`(() => {
        const select = $("reviewMode");
        const [risk, hint] = select.getAttribute("aria-describedby").split(" ").map(id => document.getElementById(id));
        return risk.offsetHeight > 0 && [...select.options].map(o => o.value).join()==="everything,risky,autopilot" && !$("voiceApproval").checked && select.offsetWidth > 0 && hint.hidden &&
          select.closest("label").getBoundingClientRect().right <= innerWidth;
      })()`),
    );
    if (process.platform === "linux") {
      await check(
        `$("reviewMode").querySelector('option[value="autopilot"]').disabled && $("riskHint").textContent.includes("Not available on Linux yet")`,
      );
    } else {
      // Autopilot is chosen for one model, so it isn't kept without one.
      await run(
        '$("reviewMode").value="autopilot";$("reviewMode").dispatchEvent(new Event("change"));saving',
      );
      await check(
        '$("reviewMode").value==="risky" && prefs.reviewMode==="risky" && $("autoHint").hidden',
      );
    }
    await run('$("tabAdvanced").click()');
    const { screen } = require("electron");
    const originalBounds = desktop.getContentSize();
    try {
      desktop.show();
      desktop.focus();
      await wait(250);
      desktop.setContentSize(560, 514);
      await run('document.querySelector("#optionsPage details").open = true');
      await check(
        'Math.abs(innerWidth - 560) <= 1 && Math.abs(innerHeight - 514) <= 1 && $("settings").getBoundingClientRect().bottom <= innerHeight',
      );
      await check(
        '$("settings").scrollWidth <= $("settings").clientWidth && [...$("settings").querySelectorAll("select")].every(s => !CSS.supports("appearance","base-select") || getComputedStyle(s).appearance === "base-select")',
      );
      await run('$("sections").scrollTop = $("sections").scrollHeight');
      assert(
        await run(
          '$("sections").scrollTop > 0 && $("sections").getBoundingClientRect().bottom <= innerHeight',
        ),
      );
    } finally {
      desktop.setContentSize(...originalBounds);
      assert.deepEqual(desktop.getContentSize(), originalBounds);
      await check("innerWidth>560");
      await run('document.querySelector("#optionsPage details").open = false');
    }
    // People using local commands can skip onboarding entirely. This
    // preference must work without a saved connection or an API key.
    assert.equal(await run('$("shareControls").checked'), false);
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.shareControls)'),
      false,
    );
    assert.equal(await run('$("pointerMode").value'), "adaptive");
    await run(
      '$("pointerMode").value="controller"; $("pointerMode").onchange()',
    );
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.pointerMode)'),
      "controller",
    );
    assert.equal(
      JSON.parse(
        fs.readFileSync(
          require("node:path").join(dir, "preferences.json"),
          "utf8",
        ),
      ).pointerMode,
      "controller",
    );
    assert.equal(
      await run('$("windowsBar").hidden'),
      process.platform !== "win32",
    );
    if (process.platform === "win32") {
      const affinity = require("koffi")
        .load("user32.dll")
        .func("int GetWindowDisplayAffinity(void *, _Out_ uint32_t *)");
      bar.showInactive();
      for (const enabled of [true, false]) {
        for (const key of ["barInTaskbar", "captureBar"]) {
          await run('$("' + key + '").click()');
          await check('!$("' + key + '").disabled');
          assert.equal(
            await run('scend.invoke("settings").then(p=>p.' + key + ")"),
            enabled,
          );
        }
        const value = [0];
        assert(affinity(bar.getNativeWindowHandle().readBigUInt64LE(), value));
        assert.equal(
          value[0],
          enabled ? 0 : 0x11,
          "Bar affinity " + value[0] + " protected " + bar.isContentProtected(),
        );
        assert(
          affinity(desktop.getNativeWindowHandle().readBigUInt64LE(), value),
        );
        assert.equal(value[0], 0x11);
        // Recordings mode covers the screen marks too.
        const labels = BrowserWindow.getAllWindows().find((w) =>
          w.webContents.getURL().endsWith("overlay.html"),
        );
        const hidden = !labels.isVisible();
        labels.showInactive();
        assert(
          affinity(labels.getNativeWindowHandle().readBigUInt64LE(), value),
        );
        if (hidden) labels.hide();
        assert.equal(
          value[0],
          enabled ? 0 : 0x11,
          "Overlay affinity " +
            value[0] +
            " " +
            enabled +
            " " +
            labels.isContentProtected(),
        );
      }
      console.log(
        "Windows taskbar and native capture protection toggles passed",
      );
    }
    await run('tabs("Appearance")');
    assert.equal(await run('$("showCursor").checked'), true);
    assert(
      await run(`(() => {
        const theme = $("cuaTheme");
        const style = getComputedStyle(theme);
        return theme.value === "scend" && theme.offsetWidth > 0 &&
          style.borderRadius === getComputedStyle($("pointerMode")).borderRadius &&
          style.fontFamily.includes("Geist") &&
          theme.getBoundingClientRect().right <= innerWidth;
      })()`),
    );
    for (const theme of ["default", "scend"]) {
      await run(`$("cuaTheme").value="${theme}"; $("cuaTheme").onchange()`);
      assert.equal(
        await run('scend.invoke("settings").then(p=>p.cuaTheme)'),
        theme,
      );
    }
    for (const accent of ["blue", "pink", "black"]) {
      await run(`$("accent").value="${accent}"; $("accent").onchange()`);
      assert.equal(
        await run('scend.invoke("settings").then(p=>p.cursorAccent)'),
        accent,
      );
    }
    for (const enabled of [false, true]) {
      await run('$("showCursor").click()');
      await check('!$("showCursor").disabled');
      assert.equal(await run('$("cursorOptions").hidden'), !enabled);
      assert.equal(
        await run('scend.invoke("settings").then(p=>p.showCursor)'),
        enabled,
      );
    }
    await run('tabs("Advanced")');
    // The login entry is opt-in and must be removable again. Linux writes an
    // autostart file; other platforms use Electron login items and skip here.
    assert.equal(await run('$("startAtLogin").checked'), false);
    if (process.platform === "linux") {
      const entry = require("node:path").join(
        xdg,
        "autostart",
        "scend.desktop",
      );
      assert.equal(await run('$("startAtLogin").disabled'), false);
      await run('$("startAtLogin").checked=true;$("startAtLogin").onchange()');
      await check('!$("startAtLogin").disabled');
      assert.equal(
        await run('scend.invoke("settings").then(p=>p.startAtLogin)'),
        true,
      );
      assert.match(fs.readFileSync(entry, "utf8"), / --login$/m);
      await run('$("startAtLogin").checked=false;$("startAtLogin").onchange()');
      await check('!$("startAtLogin").disabled');
      assert.equal(
        await run('scend.invoke("settings").then(p=>p.startAtLogin)'),
        false,
      );
      assert.equal(fs.existsSync(entry), false);
      // A path that is not a folder must not stop the rest of Settings loading.
      const blocking = require("node:path").join(xdg, "autostart");
      fs.rmSync(blocking, { recursive: true, force: true });
      fs.writeFileSync(blocking, "not a folder");
      const broken = await run('scend.invoke("settings")');
      assert.equal(broken.startAtLogin, false);
      assert.match(broken.startAtLoginError, /autostart/);
      await run("openSettings()");
      assert.equal(await run('$("startAtLogin").disabled'), true);
      assert.match(await run('$("loginError").textContent'), /autostart/);
      await run('$("navHome").click()');
      fs.rmSync(blocking);
      const healed = await run('scend.invoke("settings")');
      assert.equal(healed.startAtLoginError, "");
      await run("openSettings()");
      assert.equal(await run('$("startAtLogin").disabled'), false);
      console.log("Start at login entry written and removed");
      console.log("Unreadable start at login status keeps settings usable");
    } else {
      assert.equal(await run('$("startAtLogin").disabled'), true);
      console.log("Start at login needs an installed app on this platform");
    }
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.startedAtLogin)'),
      false,
    );
    await run(
      'leaveSetup();$("tabModel").click();$("provider").value="gemini";loadProvider()',
    );
    console.log("Controller preference saved without a provider");
    await check(
      '!$("settings").hidden && $("settings").offsetHeight > 300 && innerWidth > 560',
    );
    if (process.env.SCEND_TEST_IMAGES)
      fs.writeFileSync(
        "/tmp/scend-connect.png",
        (await desktop.webContents.capturePage()).toPNG(),
      );
    await run('$("settings").requestSubmit()');
    await check(
      '$("setupError").textContent.includes("Google Gemini API key")',
    );
    assert.equal(await run("modelId()"), "gemini-4-live");
    // Review a suggestion without saving, enabling voice or moving a key.
    await run('$("key").value="unsaved";$("chooseSetup").click()');
    await check(
      'page==="Guide" && !$("guideChoices").hidden && $("settingsActions").hidden',
    );
    await run('$("settings").requestSubmit()');
    assert((await run('page==="Guide"')) && (await onBar("!voice && !stream")));
    await run('document.querySelector("[data-route=live]").click()');
    await check('$("guideModel").textContent==="gemini-4-live"');
    await run('$("useSetup").onclick()');
    assert(
      await run(
        'page==="Model" && $("key").value==="unsaved" && !$("autoListen").checked',
      ),
    );
    await run('$("chooseSetup").click();suggest("live","routerlive")');
    await run('$("useSetup").onclick()');
    assert(
      await run(
        'selected()==="routerlive" && !$("key").value && modelId()==="google/gemini-3.8-live"',
      ),
    );
    await run('$("chooseSetup").click();suggest("local")');
    await check(
      '$("guideModel").textContent==="qwen3-vl:4b-instruct" && $("guideStatus").textContent.includes("Text only")',
    );
    await run('$("guideBack").click();$("guideBack").click()');
    assert(await run('selected()==="routerlive" && page==="Model"'));
    guideData = { ollama: "", studio: "", speech: false };
    await run('$("chooseSetup").click();suggest("local")');
    await check('!$("guideInstall").hidden');
    await run('$("useSetup").onclick()');
    assert(
      await run('selected()==="ollama" && !modelId() && !$("model").hidden'),
    );
    await run('$("rescan").onclick()');
    assert.equal(await run("modelId()"), "qwen3-vl:4b-instruct");
    await run('$("chooseSetup").click();suggest("chat")');
    await check('$("guideStatus").textContent.includes("Sign in")');
    await run('$("guideBack").click();$("guideBack").click()');
    ipcMain.removeHandler("account");
    ipcMain.handle("account", () => {
      throw Error(
        "Install Codex CLI, then reopen Settings and sign in with ChatGPT.",
      );
    });
    await run('$("provider").value="chatgpt";loadProvider()');
    await check('!$("codexGuide").hidden && !$("login").hidden');
    ipcMain.removeHandler("account");
    ipcMain.handle("account", () => [
      { id: "native", audio: true, tiers: [] },
      ...Array.from({ length: 7 }, (_, i) => ({
        id: "extra-" + i,
        audio: false,
        tiers: [],
      })),
      { id: "vision", audio: false, tiers: [{ id: "priority", name: "Fast" }] },
    ]);
    await run('$("provider").value="chatgpt";loadProvider()');
    await check(
      '!$("chatVoice").hidden && !$("localVoice").checked && canSpeak()',
    );
    assert(
      await run(
        '$("modelList").options.length === 6 && !$("moreModels").hidden',
      ),
    );
    await run('$("moreModels").click()');
    assert(await run('$("modelList").options.length === 9'));
    await run(
      '$("modelList").value="extra-6";$("modelList").onchange();$("moreModels").click()',
    );
    assert(
      await run('modelId()==="extra-6" && $("modelList").options.length === 6'),
    );
    await run('$("moreModels").click()');
    await run(
      '$("modelList").value="vision";$("modelList").onchange();$("speed").value="priority"',
    );
    assert.equal(await run("canSpeak()"), false);
    await run('$("autoListen").checked=true;$("localVoice").click()');
    await check(
      'canSpeak() && !$("autoListen").checked && $("localState").textContent==="Whisper ready"',
    );
    whisperReady = false;
    await run('$("rescan").onclick()');
    assert(
      await run(
        '!canSpeak() && modelId()==="vision" && $("speed").value==="priority"',
      ),
    );
    await run('$("modelList").value="native";$("modelList").onchange()');
    assert.equal(await run("canSpeak()"), false);
    await run('$("localVoice").click()');
    await check('canSpeak() && $("localPanel").hidden');
    await run('$("chooseSetup").click();suggest("chat")');
    await check(
      '!$("useSetup").disabled && $("guideStatus").textContent.includes("Voice clips")',
    );
    await run('$("useSetup").onclick()');
    await check(
      'modelId()==="native" && !chatWhisper() && canSpeak() && !$("autoListen").checked',
    );
    whisperReady = true;
    await run('$("chooseSetup").click();suggest("chat")');
    await check(
      '!$("useSetup").disabled && $("guideStatus").textContent.includes("Whisper ready")',
    );
    await run('$("useSetup").onclick()');
    await check('chatWhisper() && canSpeak() && !$("autoListen").checked');
    assert(await onBar("!voice && !stream"));
    console.log("Setup recommendations, key isolation and consent passed");
    nextPhase("workflows, settings and gateways");
    await run('$("provider").value="openrouter";loadProvider()');
    await check('$("codexGuide").hidden && !usesWhisper() && canSpeak()');
    await run(
      '$("autoListen").checked=true;$("modelList").value="anthropic/claude-haiku-5.5";$("modelList").onchange()',
    );
    await check(
      'usesWhisper() && canSpeak() && !$("localPanel").hidden && !$("autoListen").checked && $("notice").textContent.includes("Whisper")',
    );
    whisperReady = false;
    await run('$("rescan").onclick()');
    await check(
      'usesWhisper() && !canSpeak() && modelId().startsWith("anthropic/")',
    );
    await run(
      '$("modelList").value="google/gemini-4-neon";$("modelList").onchange()',
    );
    await check('!usesWhisper() && canSpeak() && $("localPanel").hidden');
    whisperReady = true;
    await run('$("provider").value="vercel";loadProvider()');
    assert(await run('$("chatVoice").hidden'));
    assert.equal(await run("modelId()"), "google/gemini-4-neon-fast");
    await run(
      '$("modelList").value="openai/gpt-5.4-mini"; $("modelList").onchange()',
    );
    assert.equal(await run("modelId()"), "openai/gpt-5.4-mini");
    assert.equal(await run("canSpeak()"), false);
    assert.equal(await run('$("localPanel").hidden'), false);
    await run('$("settings").requestSubmit()');
    await check(
      '$("setupError").textContent.includes("Vercel AI Gateway API key")',
    );
    await run('$("provider").value="deepseek";loadProvider()');
    await check('modelId()==="deepseek-flash" && !$("save").disabled');
    assert.equal(await run('$("localPanel").hidden'), false);
    assert.equal(await run('$("getKey").hidden'), false);
    assert.equal(await run('$("setupError").textContent'), "");
    await run('$("settings").requestSubmit()');
    await check('$("setupError").textContent.includes("DeepSeek API key")');
    whisperReady = true;
    await run('$("provider").value="trustedrouter";loadProvider()');
    await check('selected()==="trustedrouter" && canSpeak()');
    assert.equal(await run("modelId()"), "anthropic/claude-haiku-5.5");
    assert.equal(await run('$("autoListen").checked'), false);
    assert.equal(await run('$("getKey").hidden'), false);
    whisperReady = false;
    await run('$("rescan").onclick()');
    assert.equal(await run("canSpeak()"), false);
    await run('$("settings").requestSubmit()');
    await check(
      '$("setupError").textContent.includes("TrustedRouter API key")',
    );
    // Overlapping refreshes keep the model picked since the last save,
    // whether it's listed or a custom ID.
    for (const id of ["deepseek", "vercel", "trustedrouter"]) {
      await run(`$("provider").value="${id}";loadProvider()`);
      await check('$("modelList").value!==""');
      await run(
        '$("modelList").value="openai/gpt-5.4-mini";$("modelList").onchange();Promise.all([$("rescan").onclick(),$("rescan").onclick()])',
      );
      assert.equal(await run("modelId()"), "openai/gpt-5.4-mini", id);
      await run(
        '$("modelList").value="custom";$("modelList").onchange();$("model").value="vendor/next";Promise.all([$("rescan").onclick(),$("rescan").onclick()])',
      );
      assert.equal(await run("modelId()"), "vendor/next", id);
      assert.equal(await run('$("model").hidden'), false, id);
    }
    await run('$("provider").value="custom";loadProvider()');
    await check(
      '!$("customBase").hidden && $("modelList").hidden && !$("model").hidden && canSpeak()',
    );
    assert.equal(
      await run('$("baseUrl").value'),
      "https://gateway.example.com/team/v1",
    );
    assert(
      await run(
        '$("key").disabled && $("key").placeholder.includes("SCEND_CUSTOM_API_KEY")',
      ),
    );
    assert(
      !(await run('JSON.stringify(prefs).includes("synthetic-gateway-key")')),
    );
    await run(
      '$("baseUrl").value="http://remote.example.com/v1";$("baseUrl").oninput();$("settings").requestSubmit()',
    );
    await check(
      '!$("connectionPage").hidden && $("setupError").textContent.includes("HTTPS")',
    );
    for (const [provider, model, label] of [
      ["gemini", "gemini-4-live", "Google Gemini"],
      ["routerlive", "google/gemini-3.8-live", "OpenRouter"],
    ]) {
      await run(
        `$("autoListen").checked=true;$("provider").value="${provider}";loadProvider()`,
      );
      assert.equal(await run("modelId()"), model);
      assert.equal(await run('$("keyLabel").textContent'), label + " API key");
      assert(
        await run(
          '!$("autoListen").checked && $("notice").textContent.includes("silence")',
        ),
      );
      await run('$("settings").requestSubmit()');
      await check(`$("setupError").textContent.includes("${label} API key")`);
    }
    await run('$("provider").value="api";loadProvider()');
    // Exercise the connected route without storing a synthetic API key.
    const saveHandler = ipcMain._invokeHandlers.get("save");
    const setupDefaults = await run("prefs");
    let setupSave;
    ipcMain.removeHandler("save");
    ipcMain.handle("save", (_, prefs) => {
      setupSave = prefs;
      return {
        ...setupDefaults,
        provider: prefs.provider,
        configured: true,
        onboarded: false,
      };
    });
    await run(
      'beginSetup();$("setupGroups").children[1].click();$("setupProvider").value="api";$("setupProvider").onchange();$("key").value="fake-test";setupNext()',
    );
    await check('setupAt===1 && !$("setupModeNote").hidden');
    assert.equal(setupSave.provider, "api");
    assert.equal(setupSave.setupStep, 1);
    ipcMain.removeHandler("save");
    ipcMain.handle("save", saveHandler);
    await wait(150);
    if (process.env.SCEND_TEST_IMAGES)
      fs.writeFileSync(
        "/tmp/scend-perms.png",
        (await desktop.webContents.capturePage()).toPNG(),
      );
    await run(
      'closeSettings();scend.invoke("settings").then(saved=>{prefs=saved})',
    );
    await check('$("settings").hidden');
    desktop.hide();
    run = onBar;
    if (process.platform !== "win32") invokeBar();
    const send = (value) =>
      run(
        'document.getElementById("prompt").value=' +
          JSON.stringify(value) +
          ';document.getElementById("command").requestSubmit()',
      );
    // Hand the bar a known, local foreground target instead of a window
    // left behind by the approval test (or by the user's desktop).
    let fixture;
    if (process.platform === "win32") {
      fixture = new BrowserWindow({
        width: 200,
        height: 100,
        show: false,
        skipTaskbar: true,
      });
      await fixture.loadURL("data:text/html,<title>Test</title>");
      fixture.show();
      fixture.focus();
      assert(fixture.isFocused());
      const orig = driver.active,
        ofocus = driver.focus,
        gone = driver.gone;
      // The mocked driver represents another process. Real Electron
      // handles are excluded from the task's focus targets.
      const handle = -1001n;
      driver.gone = (id) => id !== handle || fixture.isDestroyed();
      driver.active = () => (fixture.isFocused() ? handle : null);
      driver.focus = (id) => {
        assert.equal(id, handle);
        fixture.focus();
      };
      fixture.once("closed", () => {
        driver.active = orig;
        driver.focus = ofocus;
        driver.gone = gone;
      });
      invokeBar();
      assert(bar.isFocused());
      if (Number(require("node:os").release().split(".")[2]) >= 19041)
        assert(bar.isContentProtected());
      await wait(180);
      assert.equal(await run('$("settings")'), null);
    }
    const t = performance.now();
    await send("label Hello");
    await check('message==="Done"');
    if (fixture) {
      assert(fixture.isFocused());
      assert(bar.isVisible());
    }
    logTiming(
      "Label dispatch observed within",
      Math.round(performance.now() - t),
      "ms",
    );
    if (fixture) {
      // The window has closed and the bar still has the focus: a typed
      // command must pause, not go to whatever app is next.
      const { gone: closed, nextWindow } = driver;
      const { blur, setFocusable } = bar;
      let moved = 0;
      try {
        invokeBar();
        assert(bar.isFocused());
        driver.gone = () => true;
        driver.nextWindow = () => {
          moved++;
          return null;
        };
        bar.blur = bar.setFocusable = () => {};
        await send("type Hello");
        await check(
          'message==="Paused · Switch to the right window and try again."',
        );
        assert.equal(moved, 0);
      } finally {
        driver.gone = closed;
        driver.nextWindow = nextWindow;
        bar.blur = blur;
        bar.setFocusable = setFocusable;
      }
      await run('scend.send("stop")');
      fixture.focus();
      invokeBar();
      await send("label Hello");
      await check('message==="Done"');
    }
    const overlay = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("overlay.html"),
    );
    // The bar and overlay receive separate IPC messages. The bar can display
    // Done before the overlay renderer has inserted the label.
    const waitForLabel = (text) =>
      overlay.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const expected = ${JSON.stringify(text)}
        const observer = new MutationObserver(check)
        const timer = setTimeout(() => {
          observer.disconnect()
          reject(Error("Missing overlay label " + expected))
        }, 4000)
        function check() {
          if (document.body.innerText !== expected) return
          observer.disconnect()
          clearTimeout(timer)
          resolve(true)
        }
        observer.observe(document.body, { childList: true, subtree: true })
        check()
      })`);
    await waitForLabel("Hello");
    // Two identically named controls, without reading the user's windows.
    const { Guard } = require("../app/controls/guard");
    const { controlMap } = require("../app/controls/map");
    const originalMap = Guard.prototype.map;
    try {
      Guard.prototype.map = async () =>
        controlMap(
          {
            window: "test",
            controls: [0, 960].map((x) => ({
              id: String(x),
              x,
              y: 0,
              width: 40,
              height: 12,
              role: "button",
              name: "Save",
            })),
          },
          { x: 0, y: 0, width: 1000, height: 800 },
        );
      await send("show numbers");
      await check('message.includes("hide numbers")');
      await waitForLabel("1\n2");
      assert(
        await overlay.webContents.executeJavaScript(`
        [...document.querySelectorAll(".number")].every(el=>{
          const b=el.getBoundingClientRect()
          return b.left>=0 && b.right<=innerWidth && b.top>=0 && b.bottom<=innerHeight
        })`),
      );
      await send("hide numbers");
      await check('message==="Numbers hidden."');
      assert(!overlay.isVisible());
      await send("click two");
      await check('message.includes("No matching number")');
    } finally {
      Guard.prototype.map = originalMap;
    }
    assert(
      await overlay.webContents.executeJavaScript(`
      [[500,400],[0,0],[1000,1000],[5,998],[995,1]].every(([x,y])=>{
        const el=document.createElement("div");
        el.className="label";
        el.style.left=x/10+"vw";
        el.style.top=y/10+"vh";
        document.body.append(el);
        placeLabel(el,{x,y,text:"Start timer"});
        const label=el.firstChild.getBoundingClientRect();
        const inside=label.left>=7 && label.right<=innerWidth-7 &&
          label.top>=7 && label.bottom<=innerHeight-7;
        const visible=label.bottom<y*innerHeight/1000 ||
          label.top>y*innerHeight/1000;
        el.remove();
        return inside && visible;
      })`),
    );
    // Level and upright lines are thinner than their stroke. Don't clip them.
    const line = { action: "line", x: 300, y: 300 };
    overlay.webContents.send("mark", { ...line, w: 400, h: 1 });
    overlay.webContents.send("mark", { ...line, w: 1, h: 400 });
    assert(
      await overlay.webContents.executeJavaScript(`new Promise((resolve) => {
        function check() {
          const lines = [...document.querySelectorAll(".line line")];
          if (lines.length < 2) return setTimeout(check, 25);
          resolve(lines.every((line) => {
            const b = line.ownerSVGElement.getBoundingClientRect();
            const x = b.left + b.width / 2, y = b.top + b.height / 2;
            const level = b.width > b.height;
            return [-2, 2].every((d) => line ===
              document.elementFromPoint(level ? x : x + d, level ? y + d : y));
          }));
        }
        check();
      })`),
    );
    overlay.webContents.send("clear");
    assert(
      await overlay.webContents.executeJavaScript(
        '!document.querySelector("template")',
      ),
    );
    const times = [];
    for (let i = 0; i < 20; i++) {
      const begin = performance.now();
      await send("label Test" + i);
      await waitForLabel("Test" + i);
      times.push(performance.now() - begin);
    }
    if (process.env.SCEND_SAMPLE_TIMES)
      logTiming(
        JSON.stringify({ labelMs: times.map((t) => Number(t.toFixed(3))) }),
      );
    times.sort((a, b) => a - b);
    logTiming(
      "Warm submit to overlay DOM (20 samples), median",
      ((times[9] + times[10]) / 2).toFixed(1),
      "ms, p95",
      times[18].toFixed(1),
      "ms",
    );
    // Save and run through the real command bar before configuring a model.
    await send('save workflow badge ["label Ready"]');
    await check('message==="Saved badge"');
    await send("run workflow badge");
    await check('message==="Workflow complete"');
    await waitForLabel("Ready");
    await send("delete workflow badge");
    await check('message==="Deleted badge"');
    console.log("Offline workflow save, replay and deletion passed");
    await send("What is this?");
    await check('$("prompt").value==="What is this?"');
    run = onDesktop;
    await check('!$("settings").hidden && page==="Model"');
    assert.equal(await run('$("pointerMode").value'), "controller");
    for (const id of ["studio", "minicpm", "ollama"]) {
      await run('$("provider").value="' + id + '";loadProvider()');
      await check(
        '!$("localPanel").hidden && $("api").hidden && !$("save").disabled',
      );
      assert.equal(await run("canSpeak()"), id !== "ollama");
      if (id === "ollama") {
        await run(
          '$("modelList").value="custom";$("modelList").onchange();$("model").value="local";const scan=$("rescan").onclick();$("model").value="local:vision";scan',
        );
        assert.equal(await run("modelId()"), "local:vision");
        assert.equal(await run('$("model").hidden'), false);
        await run(
          '$("modelList").value="qwen3-vl:8b-instruct";$("modelList").onchange();Promise.all([$("rescan").onclick(),$("rescan").onclick()])',
        );
        assert.equal(await run("modelId()"), "qwen3-vl:8b-instruct");
      }
      if (id === "studio") {
        assert.equal(await run("modelId()"), "Qwen Local+adapter");
        await run('$("language").value="ig";$("language").onchange()');
        await check(
          '!canSpeak() && !$("micRow").hidden && $("languageHint").textContent.includes("Text only")',
        );
        await run('$("language").value="ar";$("language").onchange()');
        await check(
          'canSpeak() && $("languageExamples").textContent.includes("مرر")',
        );
      }
      if (id === "minicpm")
        assert.equal(
          await run('$("capability").textContent'),
          "Live audio + video",
        );
    }
    // After skipping setup, a model-only request opens the connection page.
    await check('!setupActive() && page==="Model"');
    await run("save()");
    await check('$("settings").hidden && !$("home").hidden');
    desktop.hide();
    run = onBar;
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.provider)'),
      "ollama",
    );
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.models.ollama)'),
      "qwen3-vl:8b-instruct",
    );
    if (!bar.isFocused()) invokeBar();
    await check('input.lang==="ar" && input.placeholder==="Control computer"');
    await run('input.value="  ";preview("   ");clearPreview()');
    await check('input.matches(":placeholder-shown") && input.clientWidth>100');
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.language)'),
      "ar",
    );
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.pointerMode)'),
      "controller",
    );
    assert(!overlay.isVisible());
    assert.equal(bar.getBounds().width, 560);
    await check(
      'Math.abs(bar.offsetWidth-$("command").offsetWidth)<=1 && bar.offsetHeight===34 && $("activity").inert && document.activeElement===input',
    );
    await check(
      '["#prompt","#go"].every(selector=>{const r=document.querySelector(selector).getBoundingClientRect(),p=bar.getBoundingClientRect();return r.left>=p.left+5 && r.right<=p.right-5 && r.bottom<=p.bottom-4 && r.top>=p.top+4})',
    );
    if (process.env.SCEND_REDUCED_TEST) {
      assert(
        await run('matchMedia("(prefers-reduced-motion: reduce)").matches'),
      );
      await run("busy=true;refresh()");
      await wait(70);
      const still = await run(
        'document.querySelector(".water .front").getAttribute("transform")',
      );
      await wait(120);
      assert.equal(
        await run(
          'document.querySelector(".water .front").getAttribute("transform")',
        ),
        still,
      );
      assert(
        await run(
          'bar.getAnimations({subtree:true}).length===0 && Math.abs(bar.offsetWidth-$("details").offsetWidth)<=1',
        ),
      );
      await run("busy=false;focusInput()");
      await wait(80);
      console.log("Reduced motion freezes Tide and uses final geometry");
    }
    if (process.env.SCEND_BAR_PREVIEW)
      await require("./smoke-bar")({ bar, run, check, wait, invokeBar });
    // The full editing surface is a real, bounded multiline field. Voice
    // previews stay compact, and IME confirmation and Shift+Enter never submit.
    const promptHeight = await run("input.offsetHeight");
    assert(promptHeight >= 20); // one line of prompt text
    await capturePointing(bar, "command", "#go", "#bar");
    if (process.env.SCEND_TEST_IMAGES)
      fs.writeFileSync(
        "/tmp/scend-prompt-empty.png",
        (await bar.webContents.capturePage()).toPNG(),
      );
    await run('preview("A long spoken preview ".repeat(12))');
    assert.equal(await run("input.offsetHeight"), promptHeight);
    await run(
      'preview("");input.value="First line\\nSecond line\\nThird line";input.oninput()',
    );
    await check("input.offsetHeight > 28 && bar.offsetHeight > 56");
    assert(
      await run(
        'input.value.includes("\\n") && input.scrollHeight <= input.clientHeight + 1',
      ),
    );
    if (process.env.SCEND_TEST_IMAGES)
      fs.writeFileSync(
        "/tmp/scend-prompt-draft.png",
        (await bar.webContents.capturePage()).toPNG(),
      );
    await run('input.value="Long request ".repeat(300);input.oninput()');
    assert(
      await run(
        "input.offsetHeight <= 100 && input.scrollHeight > input.clientHeight",
      ),
    );
    assert(
      await run(
        'input.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter",shiftKey:true,cancelable:true})) && input.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter",isComposing:true,cancelable:true}))',
      ),
    );
    await run('input.value="";input.oninput()');
    await check(
      'Math.abs(bar.offsetWidth-$("command").offsetWidth)<=1 && bar.offsetHeight === 34',
    );
    await run(
      'input.value="label PromptReady";input.oninput();input.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter",cancelable:true}))',
    );
    await check('input.value==="" && message===wording.done');
    await waitForLabel("PromptReady");

    // A one-step task shows no Done: the bar goes straight back to its input.
    await check('bar.dataset.state==="input" && $("stop").hidden');
    await wait(400);
    assert(bar.isVisible(), "The bar stays at the top after a task");
    await check('bar.dataset.state==="input"');
    // The shortcut toggles: on the focused bar it puts it away.
    if (bar.isFocused()) {
      invokeBar();
      for (let i = 0; i < 40 && bar.isVisible(); i++) await wait(25);
      assert(!bar.isVisible(), "The shortcut puts the bar away");
    }
    invokeBar();
    await check(
      'document.activeElement===input && bar.dataset.state==="input"',
    );
    assert(await run('!$("response") && !$("answer") && !$("gear")'));
    await run(
      'document.dispatchEvent(new KeyboardEvent("keydown",{ctrlKey:true,key:","}))',
    );
    run = onDesktop;
    await check('!$("settings").hidden && $("home").hidden');
    // The bar opens Home on the newest task, which holds the answer.
    await run('navigate({view:"home"})');
    await check('$("answer").closest(".task")?.open');
    const richReply =
      "Found [two documents](https://example.com/search?q=report).\n\n- **Monday** — First report\n- **Tuesday** — Second report\n\nUse `open downloads`.";
    await run("showReply(" + JSON.stringify(richReply) + ")");
    await check(
      'document.querySelectorAll("#answer li strong").length===2 && document.querySelector("#answer a").hostname==="example.com" && document.querySelector("#answer code").textContent==="open downloads"',
    );
    const untrusted =
      '<img src="bad" onerror="alert(1)"> [bad](javascript:alert) [file](file:///local) ![test](https://example.com/x.png) [spoof](https://user@example.com)';
    await run(
      'showReply("**Result**\\n\\nBon",true); window.stableBlock=$("answer").firstChild; showReply("**Result**\\n\\nBonjour",true)',
    );
    assert(
      await run(
        '$("answer").firstChild===window.stableBlock && $("answer").getAttribute("aria-busy")==="true" && $("answer").textContent.endsWith("Bonjour")',
      ),
    );
    await run('showReply("**Result**\\n\\nBonjour")');
    assert(await run('$("answer").getAttribute("aria-busy")==="false"'));
    await run("showReply(" + JSON.stringify(untrusted) + ")");
    assert(
      await run(
        '!document.querySelector("#answer img,#answer a,#answer script")',
      ),
    );

    await run('showReply("مرحبا ".repeat(500),true)');
    await check(
      '$("answer").scrollWidth<=$("answer").clientWidth+1 && $("recent").scrollHeight>$("recent").clientHeight && !$("recent").contains($("homeTitle"))',
    );
    desktop.close();
    await wait(300);
    run = onBar;
    if (bar.isFocused()) bar.hide();
    invokeBar();
    await check("document.activeElement===input");
    await check(
      'Math.abs(bar.offsetWidth-$("command").offsetWidth)<=1 && bar.offsetHeight === 34 && !$("settings") && document.activeElement===input',
    );
    console.log(
      "Compact input, hidden idle, Home replies and settings round trip passed",
    );
    await send("label مرحبًا");
    await check('message==="تم"');
    await waitForLabel("مرحبًا");
    assert.equal(
      await overlay.webContents.executeJavaScript(
        "getComputedStyle(document.querySelector('.label span')).direction",
      ),
      "rtl",
    );
    console.log("Language selection and RTL labels passed");
    console.log("Settings, overlay and offline error passed");
    fixture?.destroy();
    {
      const originalFetch = global.fetch;
      const { shell } = require("electron");
      const originalOpen = shell.openExternal;
      let guide;
      const requests = [];
      try {
        shell.openExternal = async (url) => {
          guide = url;
        };
        assert.notEqual(shell.openExternal, originalOpen);
        global.fetch = async (url) => {
          requests.push(url);
          if (requests.length === 1) throw new TypeError("offline");
          return Response.json({
            status: requests.length === 3 ? "ok" : "loading",
          });
        };
        await run("beginVoice()");
        await check(
          '!$("whisperHelp").hidden && message.includes("Can’t reach") && $("whisperGuide").offsetWidth > 0 && $("whisperCheck").getBoundingClientRect().bottom <= innerHeight',
        );
        await run('$("whisperGuide").onclick()');
        assert.equal(
          guide,
          "https://github.com/singhh-piyush/scend/blob/main/docs/local.md#add-voice-with-whisper",
        );
        guide = null;
        await run('$("whisperCheck").click()');
        await check('message.includes("isn’t ready")');
        await run('$("whisperCheck").click()');
        await check(
          '$("whisperHelp").hidden && message.includes("Whisper ready")',
        );
        assert(await run("!voice && !stream && !busy && !display"));
        assert.equal(guide, null, "Refresh must not open a browser");
        const { endpoint } = require("../app/local-services");
        assert.deepEqual(
          requests,
          Array(3).fill(endpoint("whisper") + "/health"),
        );
        if (process.platform === "win32") {
          const target = new BrowserWindow({ width: 240, height: 120 });
          const dialog = new BrowserWindow({ show: false });
          const active = driver.active,
            gone = driver.gone;
          const press = driver.press;
          const blur = bar.blur;
          const focus = driver.focus;
          const typing = driver.typing;
          const cursor = screen.getCursorScreenPoint;
          const transcript = Promise.withResolvers();
          const keys = [];
          // Real words, since Scend no longer takes any loud sound for them,
          // then a pause longer than the default one.
          const words = Buffer.concat([
            fs
              .readFileSync(
                require("node:path").join(
                  __dirname,
                  "../test/fixtures/speech/sentence.pcm",
                ),
              )
              .subarray(0, 130 * 640),
            Buffer.alloc(40 * 640),
          ]);
          const speak = () => {
            for (let i = 0; i < words.length; i += 640)
              ipcMain.emit(
                "audio",
                {
                  sender: bar.webContents,
                  senderFrame: bar.webContents.mainFrame,
                },
                words.subarray(i, i + 640),
              );
          };
          try {
            driver.press = (key) => keys.push(key);
            const ready = async (url) =>
              url.endsWith("/health")
                ? Response.json({ status: "ok" })
                : transcript.promise;
            global.fetch = ready;
            target.focus();
            assert(target.isFocused());
            // Restrict the foreground adapter to our test windows.
            const handle = -1002n;
            driver.gone = (id) => id !== handle || target.isDestroyed();
            const other = -1003n;
            // The bar first: Windows names one window in front, and the
            // start check asks it before Electron's focus flags.
            const own = bar.getNativeWindowHandle().readBigUInt64LE();
            driver.active = () =>
              bar.isFocused()
                ? own
                : target.isFocused()
                  ? handle
                  : dialog.isFocused()
                    ? other
                    : null;
            driver.focus = (win) => {
              assert.equal(win, handle);
              target.focus();
            };
            invokeBar();
            assert(bar.isFocused());
            assert(await run('scend.invoke("voice")'));
            assert(target.isFocused(), "Voice did not return to the target");
            await run('scend.send("stop")');

            // Simulate a failed first handoff and different OS fallback targets.
            const setFocusable = bar.setFocusable;
            let fallback;
            bar.blur = () => {};
            bar.setFocusable = (value) => {
              if (!value) fallback?.();
            };
            driver.focus = () => 0;
            let transcriptions = 0;
            global.fetch = async (url) => {
              if (url.endsWith("/health"))
                return Response.json({ status: "ok" });
              transcriptions++;
              return Response.json({ text: "Press down" });
            };
            for (const next of [dialog, null]) {
              target.focus();
              invokeBar();
              assert(bar.isFocused());
              fallback = () => {
                if (next) next.show();
                else driver.active = () => null;
              };
              const session = await run('scend.invoke("voice")');
              assert.equal(driver.active(), next ? other : null);
              speak();
              assert.equal(session, undefined);
              await check(
                'message.startsWith("Paused · Switch to the right window") && !busy',
              );
              assert.equal(transcriptions, 0);
              assert.deepEqual(keys, []);
              if (next) dialog.hide();
            }

            global.fetch = ready;
            driver.active = () =>
              bar.isFocused() ? own : target.isFocused() ? handle : null;
            target.focus();
            invokeBar();
            fallback = () => target.focus();
            bar.once("hide", assert.fail);
            assert(await run('scend.invoke("voice")'));
            assert(bar.isVisible() && !bar.isFocused());
            bar.off("hide", assert.fail);
            bar.setFocusable = setFocusable;
            assert(target.isFocused());

            // Hold transcription open while the user returns to the bar.
            driver.typing = () => false;
            screen.getCursorScreenPoint = () => ({ x: 1, y: 1 });
            speak();
            // Progress shows in the pill, never as a reply.
            await check('progressText==="Transcribing locally…" && !message');
            // Activating the window must pause transcription. The global
            // shortcut explicitly stops a running task instead.
            bar.focus();
            assert(bar.isFocused());
            await check(
              'message==="Paused · Switch to the right window and try again."',
            );
          } finally {
            bar.blur = blur;
            driver.press = press;
            driver.active = active;
            driver.gone = gone;
            driver.focus = focus;
            driver.typing = typing;
            screen.getCursorScreenPoint = cursor;
            await run('scend.send("stop")');
            transcript.resolve(Response.json({ text: "" }));
            dialog.destroy();
            target.destroy();
          }
        }
      } finally {
        shell.openExternal = originalOpen;
        global.fetch = originalFetch;
      }
      console.log(
        "Whisper recovery checks only local health and leaves voice off",
      );
    }
    // Use real settings IPC in this isolated profile. No custom server is contacted.
    run = onDesktop;
    await run("openSettings()");
    await run('$("provider").value="custom";loadProvider()');
    await run(
      '$("model").value="@org/vision+local";$("autoListen").checked=true;save(false)',
    );
    // Settings stay open, and the button goes once the connection is in use.
    await check(
      '!$("settings").hidden && $("settingsActions").hidden && $("homeModel").textContent.includes("@org/vision+local")',
    );
    await run("openSettings()");
    await check('$("autoListen").checked && $("key").disabled');
    await run('$("baseUrl").value+="/";$("baseUrl").oninput()');
    assert(await run('$("autoListen").checked && $("key").disabled'));
    await run(
      '$("baseUrl").value="https://gateway.example.com/other/v1";$("baseUrl").oninput()',
    );
    assert(
      await run(
        '!$("autoListen").checked && $("autoListen").disabled && !$("key").disabled',
      ),
    );
    await run(
      '$("key").value="unsaved";$("baseUrl").value="http://127.0.0.1:8081/v1/";$("baseUrl").oninput()',
    );
    assert.equal(await run('$("key").value'), "");
    await run('$("rescan").click()');
    await check('canSpeak() && modelId()==="@org/vision+local"');
    await run("save(false)");
    await run("openSettings()");
    assert(
      await run(
        '!$("autoListen").checked && !$("autoListen").disabled && !$("key").disabled',
      ),
    );
    assert.equal(await run('$("baseUrl").value'), "http://127.0.0.1:8081/v1");
    // Looking at another provider changes nothing until its button is used.
    await run('$("provider").value="gemini";$("provider").onchange()');
    await check('!$("settingsActions").hidden && !$("save").disabled');
    await run('$("tabVoice").click()');
    await check(
      'selected()==="custom" && $("settingsActions").hidden && prefs.provider==="custom"',
    );
    await run(
      '$("tabInstructions").click();$("preferences").value="Be brief.";$("navHome").click()',
    );
    await check('prefs.preferences==="Be brief."');
    assert.equal(
      await run('scend.invoke("settings").then(p=>p.preferences+p.provider)'),
      "Be brief.custom",
    );
    if (process.platform !== "linux") {
      await run('goTo("Access")');
      await check('page==="Access" && !$("reviewMode").disabled');
      await run('$("reviewMode").value="autopilot";$("reviewMode").onchange()');
      await check(
        'prefs.reviewMode==="autopilot" && $("autoHint").textContent.includes("waits 4 seconds") && $("autoHint").offsetHeight > 0 && $("homeReview").textContent==="Autopilot"',
      );
      await run('$("reviewMode").value="risky";$("reviewMode").onchange()');
      await check('prefs.reviewMode==="risky" && $("autoHint").hidden');
      await run('$("navHome").click()');
    }
    console.log(
      "Custom gateway validation, credential isolation and keyless save passed",
    );
    nextPhase("capture, pointer and clipboard");
    // Exercise video, downsampling, cropping and recording without capturing the user's desktop.
    run = onBar;
    bar.hide();
    const proof = await run(`(async()=>{
    navigator.mediaDevices.getDisplayMedia=async()=>{
      const canvas=document.createElement('canvas')
      canvas.width=1920;canvas.height=1080
      const ctx=canvas.getContext('2d')
      const timer=setInterval(()=>ctx.fillRect(0,0,100,100),40)
      setTimeout(()=>clearInterval(timer),2000)
      return canvas.captureStream(24)
    }
    const frame=await media('frame')
    const crop=await media('crop',{x:0,y:0,w:500,h:500})
    const previousTrack=display.getVideoTracks()[0], voiceVersion=version
    const data=await media('record',1,true)
    const isolated = previousTrack.readyState==='ended' && !display && !opening && version===voiceVersion
    release()
    return [frame.slice(0,15),crop.slice(0,14),data.byteLength, isolated]
  })()`);
    bar.showInactive();
    assert.equal(proof[0], "data:image/jpeg");
    assert.equal(proof[1], "data:image/png");
    assert(proof[2] > 100);
    assert.equal(
      proof[3],
      true,
      "Recording must release both screens and leave voice running",
    );
    // Route a synthetic screenshot through the real command without replacing
    // the user's clipboard. Verify the PNG carried by Electron's ClipboardItem.
    // This test records a canvas. Keep actual pointer and keyboard activity
    // on the developer's desktop out of this isolated media check.
    const originalCursor = screen.getCursorScreenPoint;
    const originalTyping = driver.typing;
    // No foreground window: the runner's real one can still be the hidden
    // bar, and this check is about the screenshot, not the start check.
    const originalActive = driver.active;
    const originalWrite = clipboard.write;
    const originalSend = bar.webContents.send;
    let items;
    const intercept = async (entries) => {
      items = entries;
    };
    try {
      assert.equal(typeof originalWrite, "function");
      // Exercise the actual action guard with simulated controller drift.
      // The pointer moves once the screenshot is taken. Other readers, such
      // as the Enter release wait, can sample it any number of times before.
      let offset = 12;
      let moved = false;
      screen.getCursorScreenPoint = () => ({ x: moved ? 1 + offset : 1, y: 1 });
      bar.webContents.send = function (channel, name, data) {
        if (channel === "ui" && name === "media" && data?.kind === "crop")
          moved = true;
        return originalSend.apply(this, arguments);
      };
      driver.typing = () => false;
      driver.active = () => null;
      clipboard.write = intercept;
      assert.equal(clipboard.write, intercept);
      bar.hide();
      await send("screenshot");
      await check('message==="Screenshot copied"');
      const png = await items[0].getType("image/png");
      const bytes = Buffer.from(await png.arrayBuffer());
      assert.deepEqual(nativeImage.createFromBuffer(bytes).getSize(), {
        width: 1920,
        height: 1080,
      });
      moved = false;
      offset = 17;
      items = null;
      await send("screenshot");
      await check('message==="Paused · Pointer moved"');
      assert.equal(items, null);
      console.log(
        "Controller drift accepted and deliberate takeover stopped input",
      );
      // Submit a real local action without moving or clicking on the real desktop.
      const saved = {
        click: driver.click,
        move: driver.move,
        physicalCursor: driver.physicalCursor,
      };
      try {
        const { x, y } = screen.getPrimaryDisplay().bounds;
        const point = { x: x + 115, y: y + 100 };
        screen.getCursorScreenPoint = () => point;
        if (process.platform === "win32") {
          driver.physicalCursor = () => screen.dipToScreenPoint(point);
        }
        let clicks = 0;
        // Cua draws the cursor. Scend's overlay stays out of it.
        const marks = [];
        const sendMark = overlay.webContents.send;
        overlay.webContents.send = function (channel, data, ...rest) {
          if (channel === "mark") marks.push(data);
          return sendMark.call(this, channel, data, ...rest);
        };
        driver.move = assert.fail;
        driver.click = () => {
          assert(!overlay.isVisible());
          clicks++;
        };
        await run('message=""');
        await send("click");
        await check("!busy && message===wording.done");
        assert.equal(clicks, 1);
        assert.deepEqual(marks, []);
        assert(!overlay.isVisible());
        await onDesktop('scend.invoke("showCursor", false)');
        assert(!overlay.isVisible());
        marks.length = 0;
        await run('message=""');
        await send("click");
        await check("!busy && message===wording.done");
        assert.equal(clicks, 2);
        assert.deepEqual(marks, []);
        assert(!overlay.isVisible());
        overlay.webContents.send = sendMark;
        await onDesktop('scend.invoke("showCursor", true)');
        console.log("Cua click dispatch does not create an Electron cursor");
      } finally {
        Object.assign(driver, saved);
      }
      await require("./smoke-workflows")({ bar, driver, send, check });
    } finally {
      screen.getCursorScreenPoint = originalCursor;
      driver.typing = originalTyping;
      driver.active = originalActive;
      clipboard.write = originalWrite;
      bar.webContents.send = originalSend;
      bar.showInactive();
    }
    console.log("Screenshot clipboard item passed");
    const { patchMatches } = require("../app/controls/review");
    const image = (left) => {
      const width = 640,
        height = 360;
      const pixels = Buffer.alloc(width * height * 4, 255);
      for (let row = 160; row < 200; row++) {
        for (let column = left; column < left + 40; column++)
          pixels.writeUInt32LE(0xff000000, 4 * (row * width + column));
      }
      return nativeImage
        .createFromBitmap(pixels, { width, height })
        .toDataURL();
    };
    const drag = { action: "drag", x: 150, y: 500, toX: 850, toY: 500 };
    assert(patchMatches(image(270), image(320), drag));
    assert(!patchMatches(image(270), image(80), drag));
    assert(!patchMatches(image(270), image(540), drag));
    console.log("Both drag endpoints are checked independently");
    const field = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };
    const typing = { action: "type", text: "hello" };
    assert(patchMatches(image(0), image(80), typing, field));
    assert(!patchMatches(image(0), image(300), typing, field));
    // Same physical button, different pixels in the surrounding preview.
    const button = {
      role: "button",
      x: 500,
      y: 500,
      w: 120,
      h: 100,
      left: 440,
      top: 450,
      target: {},
    };
    const near = { action: "click", x: 500, y: 500 };
    const initial = image(400),
      animated = image(410);
    assert(!patchMatches(initial, animated, near));
    const neighboringMotion = new Guard({
      access: { close() {}, run: async () => true },
      read: async () => animated,
      delay: async () => {},
      patchMatches,
      approve: assert.fail,
    });
    await neighboringMotion.recheck(
      { frame: initial, item: button, target: button.target },
      near,
      { check: async () => {} },
    );
    assert(
      !patchMatches(initial, image(300), near, {
        x: 0.44,
        y: 0.45,
        width: 0.12,
        height: 0.1,
      }),
    );
    const samples = [image(40), image(80), image(300)];
    const feedback = new Guard({
      access: { close() {} },
      bounds: () => null,
      read: () => samples.shift(),
      delay: async () => {},
      patchMatches,
    });
    const centerClick = { action: "click", x: 500, y: 500 };
    await feedback.observe(image(0));
    assert.match(
      await feedback.after(centerClick, true),
      /Remaining actions were skipped/,
    );
    assert.match(await feedback.after(centerClick, false), /screen changed/);
    console.log("Local click feedback ignores motion elsewhere");
    nextPhase("voice, permissions and shutdown");
    // Test launch and teardown with a synthetic microphone and no external provider.
    ipcMain.removeHandler("voice");
    let rate = 24000;
    let voiceCalls = 0;
    ipcMain.handle("voice", async () => {
      voiceCalls++;
      await run(`(()=>{
        const source=new AudioContext()
        const dest=source.createMediaStreamDestination()
        navigator.mediaDevices.getUserMedia=async()=>dest.stream
      })()`);
      return { capture: false, rate };
    });
    // Persist the opt-in, then reload the actual renderer to test cold initialization.
    await onDesktop(
      'scend.invoke("save",{provider:"chatgpt",model:"test-model",preferences:"",language:"auto",autoListen:true})',
    );
    // A login launch must not start the microphone, screen sharing or Codex,
    // even when automatic listening is already saved from a manual launch.
    const saved = await run('scend.invoke("settings")');
    assert.equal(saved.autoListen, true);
    let settingsCalls = 0;
    ipcMain.removeHandler("settings");
    ipcMain.handle("settings", () => {
      settingsCalls++;
      return { ...saved, startedAtLogin: true };
    });
    // Count voice calls in the handler and deny display requests until the
    // manual launch. Both survive the reload, unlike renderer instrumentation.
    let warmCalls = 0;
    ipcMain.once("warm", () => warmCalls++);
    denyDisplay = true;
    displayRequests = 0;
    const voiceBefore = voiceCalls;
    let loaded = new Promise((resolve) =>
      bar.webContents.once("did-finish-load", resolve),
    );
    bar.reload();
    await loaded;
    await wait(1200);
    assert.equal(settingsCalls, 1);
    assert.equal(warmCalls, 0);
    assert.equal(voiceCalls, voiceBefore);
    // displayWrapped proves the deny handler is installed, so a zero count
    // below means the login launch never asked for the screen.
    assert.equal(displayWrapped, true);
    assert.equal(displayRequests, 0);
    assert.equal(await run("!voice && !stream && !context"), true);
    assert.equal(await run('$("state").textContent'), "");
    // Answering the shortcut after a quiet start still offers voice, and a
    // manual launch keeps honoring automatic listening.
    denyDisplay = false;
    ipcMain.removeHandler("settings");
    ipcMain.handle("settings", () => saved);
    console.log("Login launch stays quiet with automatic listening saved");
    loaded = new Promise((resolve) =>
      bar.webContents.once("did-finish-load", resolve),
    );
    bar.reload();
    await loaded;
    await check('voice && $("state").textContent==="Listening"');
    assert.ok(voiceCalls > voiceBefore, "manual launch should call voice");
    await run('$("stop").click()');
    await check("!voice && !stream && !context");
    console.log("Automatic listening with synthetic audio and Stop passed");
    // Simulate a worklet rejecting after Stop and a successful restart.
    await run(`{
      const original = AudioWorklet.prototype.addModule;
      AudioWorklet.prototype.addModule = function () {
        AudioWorklet.prototype.addModule = original;
        return new Promise((_,reject)=>{ window.abortOld = () => reject(Error("stale worklet")); });
      };
      window.oldStart = beginVoice(); void 0;
    }`);
    await check('typeof window.abortOld==="function"');
    await run('$("stop").click()');
    await check("!voice && !stream && !context");
    await run("beginVoice()");
    await run("window.abortOld(); window.oldStart");
    await run('scend.invoke("settings")');
    await check('voice && stream && context?.state==="running"');
    await run('$("stop").click()');
    await check("!voice && !stream && !context");
    // Exercise both Live sample rates through the actual renderer worklet.
    for (const [provider, sampleRate] of [
      ["gemini", 16000],
      ["routerlive", 24000],
    ]) {
      rate = sampleRate;
      const block = new Promise((resolve) =>
        ipcMain.once("audio", (_, data) => resolve(data.byteLength)),
      );
      await run(`prefs.provider="${provider}";beginVoice()`);
      await check('voice && $("state").textContent==="Listening"');
      await run('status("Listening…")');
      await check(
        // The lines stand in for the word, which stays for screen readers.
        'bar.dataset.state === "listening" && !$("activity").inert && !$("response") && $("lines").offsetWidth>0 && $("state").classList.contains("unseen") && $("state").textContent==="Listening" && [...$("details").children].filter((e)=>e.offsetWidth && e.id!=="state").length===1 && $("stop").getBoundingClientRect().right <= bar.getBoundingClientRect().right',
      );
      if (provider === "gemini")
        await capturePointing(bar, "listening", "#stop", "#bar");
      assert.equal(await block, (rate / 50) * 2);
      await run(
        'document.dispatchEvent(new KeyboardEvent("keydown",{ctrlKey:true,key:"d"}))',
      );
      await check(
        'voice && !stream.getAudioTracks()[0].enabled && $("state").textContent === "Mic off" && $("stop").clientWidth>0 && $("stop").clientWidth===$("stop").clientHeight && $("details").offsetWidth<=bar.offsetWidth+1',
      );
      await run(
        'document.dispatchEvent(new KeyboardEvent("keydown",{ctrlKey:true,key:"d"}))',
      );
      await check(
        'voice && stream.getAudioTracks()[0].enabled && bar.dataset.state === "listening"',
      );
      await run('$("stop").click()');
      await check("!voice && !stream && !context");
    }
    console.log("Gemini Live indicators, PCM rates and Stop passed");
    ipcMain.removeHandler("permissions");
    let mic = "settings";
    let prompts = 0;
    let input = "ready";
    ipcMain.handle("permissions", (_, action) => {
      if (action === "input") throw Error("Test driver is down.");
      if (action === "mic") {
        prompts++;
        mic = "ready";
      }
      return {
        input,
        screen: "ready",
        mic,
        detail: "Test device",
      };
    });
    run = onDesktop;
    await run('$("settings").hidden=false; tabs("Access")');
    await check(
      '!$("micRow").hidden && $("micPerm").textContent.includes("Settings")',
    );
    await run('$("checkAll").click()');
    await check('$("micPerm").textContent.includes("Ready")');
    assert.equal(prompts, 1);
    mic = "settings";
    await run('window.dispatchEvent(new Event("focus"))');
    await check(
      '$("micPerm").textContent.includes("Settings") && !$("micPerm").disabled',
    );
    assert.equal(prompts, 1);
    console.log("Microphone permission request and revocation refresh passed");
    // One failed check says so on its own row and leaves the others alone.
    input = "test";
    mic = "ready";
    await run("refreshPermissions()");
    await check(
      '$("inputState").dataset.state === "unknown" && $("inputHelp").hidden && $("inputProblem").hidden',
    );
    await run('$("inputPerm").click()');
    await check(
      '$("inputState").dataset.state === "problem" && $("inputProblem").textContent.startsWith("Test driver is down.") && !$("inputHelp").hidden && $("screenState").dataset.state === "ready" && $("micProblem").hidden && $("permissionStatus").textContent.includes("1 of 3")',
    );
    input = "ready";
    await run("refreshPermissions()");
    await check(
      '$("inputProblem").hidden && $("permissionStatus").textContent === "Access is ready."',
    );
    await run(
      '$("navStudio").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }))',
    );
    await check(
      '$("tooltip").matches(":popover-open") && $("tooltip").textContent.includes("its own window")',
    );
    await run('$("navStudio").dispatchEvent(new Event("wheel"))');
    await check('!$("tooltip").matches(":popover-open")');
    mic = "settings";
    await run("refreshPermissions()");
    console.log("Single access checks and tooltips passed");
    await run('setUiLanguage("ko-KR"); refreshVoice(); refreshPermissions()');
    await check(
      'document.documentElement.lang==="ko" && $("micPerm").textContent==="설정 ↗"',
    );
    assert.equal(await run('$("micRow").hidden'), false);
    await onBar('setUiLanguage("ko-KR");applyLanguage(prefs)');
    assert.equal(await onBar('$("prompt").placeholder'), "컴퓨터 제어");
    assert.equal(
      await run(
        '$("provider").querySelector("option[value=custom]").textContent',
      ),
      "OpenAI 호환 API",
    );
    console.log("Korean settings and microphone recovery passed");
    console.log("Synthetic capture, crop and recording passed");
    // Quit is available in the app sidebar.
    await run('openSettings().then(() => tabs("Model"))');
    assert.equal(await run('$("quit").textContent.trim()'), "Scend 종료");
    assert.equal(
      await run(`(() => {
        const quit = $("quit").getBoundingClientRect();
        return quit.width > 0 && quit.right <= $("sidebar").getBoundingClientRect().right &&
          $("sections").scrollWidth <= $("sections").clientWidth;
      })()`),
      true,
    );
    const quitting = new Promise((resolve) =>
      app.once("before-quit", (event) => {
        event.preventDefault();
        resolve();
      }),
    );
    await run('$("quit").click()');
    await quitting;
    console.log("Settings Quit Scend reaches app shutdown");
    nextPhase();
    app.exit(process.exitCode || 0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
