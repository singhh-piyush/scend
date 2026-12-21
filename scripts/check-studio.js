// Isolated renderer fixture. Never enumerate installed apps or launch tools.
const { app, BrowserWindow, ipcMain } = require("electron");
const assert = require("node:assert/strict");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");

app.setPath("userData", mkdtempSync(join(tmpdir(), "scend-tools-")));
app
  .whenReady()
  .then(async () => {
    const calls = [];
    ipcMain.handle("studio:request", (_, command) => {
      calls.push(command);
      if (command === "catalog")
        return {
          platform: process.platform,
          version: "test",
          tools: [
            {
              name: "list_windows",
              inputSchema: {},
              description: "List windows",
            },
          ],
        };
      if (command === "apps")
        return [{ name: "Test App", index: 0, kind: "Desktop" }];
      throw Error("Unexpected request");
    });
    const win = new BrowserWindow({
      show: false,
      width: 660,
      height: 475,
      useContentSize: true,
      webPreferences: {
        sandbox: true,
        backgroundThrottling: false,
        preload: join(__dirname, "../app/studio-preload.js"),
      },
    });
    const run = (code) => win.webContents.executeJavaScript(code);
    const ready = async () => {
      for (let i = 0; i < 100; i++) {
        if (await run('!document.getElementById("refresh").disabled')) return;
        await wait(50);
      }
      assert.fail("Studio did not finish loading");
    };
    await win.loadFile(join(__dirname, "../app/studio.html"));
    await ready();
    assert.equal(await run('$("connection").textContent'), "Connected");
    assert.equal(
      await run(
        '$("summary").hidden || document.body.scrollWidth > innerWidth',
      ),
      false,
    );
    assert.deepEqual(calls, ["catalog"]);
    await run('document.querySelector("[data-view=apps]").click()');
    await ready();
    assert.equal(await run('$("heading").textContent'), "Test App");
    await run('$("tools").click()');
    await ready();
    assert.equal(await run('$("heading").textContent'), "list_windows");
    await run('$("overview").click()');
    await ready();
    assert.deepEqual(calls, [
      "catalog",
      "catalog",
      "apps",
      "catalog",
      "catalog",
    ]);
    assert.equal(await run('$("items").childElementCount'), 0);
    console.log("Apps & tools loads manual controls only on request");
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
