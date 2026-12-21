const { test } = require("node:test");
const assert = require("node:assert/strict");

const { local, validate, tool } = require("../app/commands");
const { launch } = require("../app/cua-actions");

test("only Windows advertises and accepts these installed apps", () => {
  const names =
    tool.parameters.properties.steps.items.properties.text.description
      .split(": ")[1]
      .split(", ");
  for (const [label, name] of [
    ["Microsoft Edge", "edge"],
    ["WhatsApp", "whatsapp"],
    ["Microsoft Excel", "excel"],
    ["Word", "word"],
    ["Microsoft Teams", "teams"],
    ["VS Code", "vscode"],
    ["Visual Studio Code", "vscode"],
  ]) {
    const input = "Open up my " + label + " app";
    const step = { action: "open", text: name };
    assert.deepEqual(local(input, "en", "win32"), step);
    assert.deepEqual(local("open " + name, "en", "win32"), step);
    for (const platform of ["linux"])
      assert.equal(local("open " + name, "en", platform), undefined);
    assert.equal(names.includes(name), process.platform === "win32");
    const proposed = [{ action: "open", text: label }];
    if (process.platform === "win32")
      assert.deepEqual(validate(proposed), [step]);
    else assert.throws(() => validate(proposed), /Unsupported app/);
  }
});

test("paths, extra arguments and Store IDs cannot become launch commands", async () => {
  for (const text of [
    "word /m",
    "edge https://example.org",
    "word and type hello",
    "excel.exe",
    "C:\\Apps\\Code.exe",
    "shell:AppsFolder\\other!App",
    "whatsapp:",
    "__proto__",
  ]) {
    assert.equal(local("open " + text, "en", "win32"), undefined);
    assert.throws(
      () => validate([{ action: "click" }, { action: "open", text }]),
      /Unsupported app/,
    );
    await assert.rejects(
      launch(
        { apps: async () => [], launch: assert.fail, call: assert.fail },
        text,
      ),
      /No exact app match/,
    );
  }
});

test("Only a unique app in the native catalog can be launched by its display name", async () => {
  const entry = { name: "Photo Lab 2026", launch_path: "native-id" };
  const calls = [];
  const client = {
    apps: async () => [entry],
    launch: async (a) => calls.push(a),
    call: assert.fail,
  };
  await launch(client, "Photo LAB 2026");
  assert.deepEqual(calls, [entry]);
  await assert.rejects(launch(client, "Photo LAB"), /No exact/);
  client.apps = async () => [entry, entry];
  await assert.rejects(launch(client, "Photo LAB 2026"), /Multiple/);
  assert.equal(calls.length, 1);
});

test("the system default browser wins over Edge and follows the actual Chrome window, not the launcher PID", async () => {
  const signal = new AbortController().signal;
  const path = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  const apps = [{ name: "Microsoft Edge", launch_path: "edge" }];
  const calls = [];
  let focus = 5n,
    started = false;
  const chrome = {
    app_name: "chrome.exe",
    pid: 22,
    window_id: 66,
    is_on_screen: true,
  };
  const desktop = {
    browser: async () => ({ path }),
    active: () => focus,
    check: async () => {},
  };
  const cua = {
    apps: async () => apps,
    launch: async (a) => calls.push(a),
    call: async (n, args) => {
      if (n === "list_windows")
        return {
          windows: started ? [chrome, { ...chrome, window_id: 77 }] : [chrome],
        };
      calls.push([n, args]);
      if (n === "launch_app") {
        started = true;
        return { pid: 99, windows: [] };
      }
      if (n === "bring_to_front") focus = BigInt(args.window_id);
    },
  };
  const step = local("Ouvre le navigateur", "fr", "win32");
  assert.equal(step.text, "browser");
  await launch(cua, step.text, signal, true, desktop);
  assert.deepEqual(calls, [
    ["launch_app", { path }],
    ["bring_to_front", { pid: 22, window_id: 77 }],
  ]);
  await launch(cua, "edge", signal, true, desktop);
  assert.deepEqual(calls.at(-1), apps[0]);
  await assert.rejects(
    launch(cua, "browser", signal, true, {
      ...desktop,
      browser: async () => ({ path: "chrome.exe --bad" }),
    }),
    /default web browser/,
  );
  assert.equal(calls.length, 3);
});

test("File Explorer launches explorer.exe, not its packaged app", async () => {
  // Windows 11's packaged File Explorer entry starts no window (pid 0).
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { value: "win32" });
  try {
    for (const name of ["File Explorer", "explorer", "Windows Explorer"]) {
      const calls = [];
      await launch(
        {
          apps: assert.fail,
          launch: assert.fail,
          call: async (tool, args) => calls.push([tool, args]),
        },
        name,
      );
      assert.deepEqual(calls, [["launch_app", { name: "explorer.exe" }]], name);
    }
    // "Files" can be a separate app; it is resolved by name as before.
    await assert.rejects(
      launch(
        { apps: async () => [], launch: assert.fail, call: assert.fail },
        "Files",
      ),
      /No exact app match/,
    );
  } finally {
    Object.defineProperty(process, "platform", platform);
  }
});
