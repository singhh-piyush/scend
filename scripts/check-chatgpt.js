// Opt-in live check. Only send the bundled app icon and a fixed question.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const dir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "scend-live-"),
);
app.setPath("userData", dir);
delete process.env.OPENAI_API_KEY;
delete process.env.AI_GATEWAY_API_KEY;
delete process.env.OPENROUTER_API_KEY;
delete process.env.GEMINI_API_KEY;
// Disable the direct grim path too. This test must never share the real desktop.
delete process.env.HYPRLAND_INSTANCE_SIGNATURE;
process.on("uncaughtException", (e) => {
  console.error(e);
  process.exit(1);
});
require("../app/main");
app
  .whenReady()
  .then(async () => {
    await wait(850);
    const bar = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("bar.html"),
    );
    const home = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("desktop.html"),
    );
    const run = (code) => home.webContents.executeJavaScript(code);
    const onBar = (code) => bar.webContents.executeJavaScript(code);
    await run('$("setupGroups").firstElementChild.click()');

    for (let i = 0; i < 100; i++) {
      if (
        await run(
          'document.getElementById("account").textContent==="Connected to ChatGPT"',
        )
      )
        break;
      await wait(100);
    }
    assert.equal(
      await run('document.getElementById("account").textContent'),
      "Connected to ChatGPT",
    );
    console.log(
      "Detected signed-in ChatGPT",
      await run('$("modelList").value'),
    );
    if (process.env.SCEND_TEST_IMAGES)
      fs.writeFileSync(
        "/tmp/scend-signed.png",
        (await home.webContents.capturePage()).toPNG(),
      );
    const image =
      "data:image/png;base64," +
      fs
        .readFileSync(path.join(__dirname, "../assets/icon.png"))
        .toString("base64");
    await onBar(
      `navigator.mediaDevices.getDisplayMedia=()=>Promise.reject(Error('Real capture disabled'));media=async()=>"${image}";void 0`,
    );
    await run("setupNext()");
    assert(await run('setupAt===1 && prefs.provider==="chatgpt"'));
    home.hide();
    bar.showInactive();
    // Give Windows a real, disposable target instead of relying on whichever
    // app happens to be behind the setup window during the test.
    let target;
    if (process.platform === "win32") {
      target = new BrowserWindow({ width: 360, height: 240, show: false });
      await target.loadFile(path.join(__dirname, "../assets/icon.png"));
      target.show();
      target.focus();
    }
    await wait(1500);
    if (target) {
      assert(target.isFocused(), "Test target did not gain focus");
      // A runner can be on an inactive desktop. Exercise the full handoff
      // only if Windows confirms that this test owns the foreground.
      const desktop = require("../app/native");
      if (
        desktop.active() === target.getNativeWindowHandle().readBigUInt64LE()
      ) {
        bar.focus();
        await wait(200);
        assert.equal(
          desktop.active(),
          bar.getNativeWindowHandle().readBigUInt64LE(),
        );
      } else console.log("Background session. Testing provider only.");
    }
    await onBar(
      "scend.send('command','Name the color of the sun in this icon in one word. Do not act.')",
    );
    for (let i = 0; i < 250; i++) {
      await wait(100);
      const answer = await onBar("message");
      if (/\b(orange|red|coral|vermilion|amber|gold|yellow)\b/i.test(answer)) {
        if (target) assert(target.isFocused(), "Target did not regain focus");
        console.log("Received correct icon color");
        await onBar("scend.send('stop')");
        await wait(100);
        app.quit();
        return;
      }
      if (answer && !answer.includes("…")) throw Error(answer);
    }
    throw Error("Timed out");
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
