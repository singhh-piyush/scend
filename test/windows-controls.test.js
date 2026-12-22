const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { spawn, spawnSync } = require("node:child_process");
const { createAdapter } = require("../app/controls/windows");

const window = "a".repeat(64);
const control = {
  id: "b".repeat(64),
  role: "button",
  name: "Save '日本語' $(example)",
  x: -279.5,
  y: 50,
  width: 101,
  height: 37,
};
const target = { window, control };
const snapshot = { window, controls: [control] };

// No UI Automation calls. The test drives both sides of the helper handshake.
function bridge() {
  const child = new EventEmitter();
  child.exitCode = null;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.lines = [];
  child.stdin.on("data", (chunk) => child.lines.push(chunk.toString().trim()));
  child.kill = () => {
    child.killed = true;
  };
  child.close = (code = 0) => {
    child.exitCode = code;
    child.emit("close", code);
  };
  child.send = (value) => {
    const { id } = JSON.parse(child.lines.at(-1));
    const bytes = Buffer.from(id + " " + JSON.stringify(value) + "\r\n");
    const split = Math.max(1, bytes.indexOf("日") + 1);
    child.stdout.write(bytes.subarray(0, split));
    child.stdout.write(bytes.subarray(split));
  };
  child.adapter = createAdapter((file, args, options) => {
    child.command = { file, args, options };
    return child;
  });
  return child;
}

test("Windows returns only visible control metadata and filters sensitive labels", async () => {
  const child = bridge();
  const result = child.adapter.snapshot();
  const { file, args, options } = child.command;
  assert.match(file, /\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
  assert.equal(options.windowsHide, true);
  assert.equal(options.shell, false);
  assert.ok(args.includes("-NoProfile"));
  assert.ok(args.includes("-NonInteractive"));
  assert.ok(!args.at(-1).includes("Add-Type -AssemblyName"));
  assert.match(options.env.PSModulePath, /WindowsPowerShell\\v1\.0\\Modules$/i);
  assert.equal(options.env.OPENAI_API_KEY, undefined);
  assert.equal(options.env.SCEND_CUSTOM_API_KEY, undefined);
  assert.ok(!args.join(" ").includes(control.name));
  assert.deepEqual(child.lines, [JSON.stringify({ id: 1, self: process.pid })]);
  child.send({
    window,
    title: "Window title",
    controls: [
      { ...control, value: "private", help: "unneeded" },
      { ...control, role: "edit" },
      { ...control, name: "Password" },
      { ...control, name: "token: 123456" },
      { ...control, name: "person@example.com" },
      { ...control, name: "A".repeat(80) },
      { ...control, width: 0 },
      { ...control, x: "0" },
      { ...control, id: "" },
    ],
  });
  child.close();
  assert.deepEqual(await result, snapshot);
});

test("Windows verifies control identity through a read-only probe", async () => {
  const child = bridge();
  assert.equal(child.adapter.press, undefined);
  const result = child.adapter.matches(target);
  assert.deepEqual(child.lines.map(JSON.parse), [
    { id: 1, self: process.pid, window, x: -229, y: 68 },
  ]);
  assert.ok(!child.command.args.join(" ").includes(control.name));
  child.send(snapshot);
  child.close();
  assert.equal(await result, true);
  assert.equal(child.lines.length, 1);
});
test("Windows rejects stale, missing and ambiguous hits at inspection", async () => {
  for (const response of [
    { ...snapshot, window: "f".repeat(64) },
    { window, controls: [] },
    { window, controls: [control, control] },
    ...[
      { id: "c".repeat(64) },
      { role: "link" },
      { name: "Save" },
      { x: 0 },
      { y: 0 },
      { width: 2 },
      { height: 2 },
    ].map((change) => ({ window, controls: [{ ...control, ...change }] })),
  ]) {
    const child = bridge();
    const result = child.adapter.matches(target);
    child.send(response);
    child.close();
    assert.equal(await result, false);
    assert.equal(child.lines.length, 1);
  }
});

test("Windows suppresses malformed, oversized and duplicate snapshots", async () => {
  for (const payload of [
    "no JSON",
    "x".repeat(98_305),
    JSON.stringify({ window, controls: [control, control] }),
    JSON.stringify({ window, controls: Array(97).fill(null) }),
  ]) {
    const child = bridge();
    const result = child.adapter.snapshot();
    child.stdout.write("1 " + payload + "\n");
    child.close();
    assert.equal(await result, null);
  }
});

test("Windows drops the answer to a cancelled probe and keeps the helper", async () => {
  const child = bridge();
  const controller = new AbortController();
  const result = child.adapter.matches({
    ...target,
    signal: controller.signal,
  });
  controller.abort();
  child.send(snapshot);
  assert.equal(await result, false);
  assert.equal(child.killed, undefined);
  const next = child.adapter.matches(target);
  child.send(snapshot);
  assert.equal(await next, true);
  assert.equal(child.lines.length, 2);
  const fresh = bridge();
  assert.equal(
    await fresh.adapter.snapshot({ signal: controller.signal }),
    null,
  );
  assert.equal(fresh.command, undefined);
});

// Several helpers, started on demand.
function helpers() {
  const started = [];
  const adapter = createAdapter((...args) => {
    const child = bridge();
    child.adapter.snapshot();
    child.lines.length = 0;
    started.push(child);
    return child;
  });
  return { adapter, started };
}

test("Windows reuses one helper and matches answers to their reads", async () => {
  const { adapter, started } = helpers();
  const first = adapter.snapshot();
  const second = adapter.matches(target);
  const [child] = started;
  child.stdout.write("1 null\r\n2 " + JSON.stringify(snapshot) + "\r\n");
  assert.equal(await first, null, "the helper could not read that window");
  assert.equal(await second, true);
  const third = adapter.keyboard();
  child.send(snapshot);
  assert.deepEqual(await third, snapshot);
  assert.equal(started.length, 1);

  // An answer nobody asked for can't be trusted.
  const fourth = adapter.matches(target);
  child.stdout.write("99 " + JSON.stringify(snapshot) + "\n");
  assert.equal(await fourth, false);
  assert.equal(child.killed, true);
  child.close(1);
  const fifth = adapter.matches(target);
  assert.equal(started.length, 2);
  started[1].send(snapshot);
  assert.equal(await fifth, true);
});

test("Windows reports an empty field as yes or no, and nothing else", async () => {
  for (const [reply, expected] of [
    [{ window, controls: [], blank: true }, true],
    [{ window, controls: [], blank: false }, false],
    [{ window, controls: [], blank: "true" }, false],
    [{ controls: [], blank: true }, false],
  ]) {
    const child = bridge();
    const result = child.adapter.blank();
    assert.equal(JSON.parse(child.lines[0]).blank, true);
    child.send(reply);
    assert.equal(await result, expected);
  }
});

test("Windows reports a completion as yes or no and an address as text", async () => {
  for (const [reply, expected] of [
    [
      { window, controls: [], completed: true, bar: true },
      { completed: true, bar: true },
    ],
    [
      { window, controls: [], completed: "yes" },
      { completed: false, bar: false },
    ],
    [{ controls: [], completed: true }, null],
  ]) {
    const child = bridge();
    const result = child.adapter.completion({ text: "é".repeat(300) });
    // The helper reads its input in the console's code page.
    assert.match(child.lines[0], /^[\x20-\x7e]+$/);
    assert.equal(JSON.parse(child.lines[0]).typed, "é".repeat(200));
    child.send(reply);
    assert.deepEqual(await result, expected);
  }
  assert.equal(await bridge().adapter.completion({ text: "" }), null);
  for (const [reply, expected] of [
    [{ window, controls: [], address: "example.com" }, "example.com"],
    [{ window, controls: [], address: null }, null],
    [{ controls: [], address: "example.com" }, null],
  ]) {
    const child = bridge();
    const result = child.adapter.address();
    assert.equal(JSON.parse(child.lines[0]).address, true);
    child.send(reply);
    assert.equal(await result, expected);
  }
});

test("Windows replaces a helper that exits or stops answering", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { adapter, started } = helpers();
  const exited = adapter.matches(target);
  started[0].close(1);
  assert.equal(await exited, false);

  // The first read may give up while the helper is still starting.
  const slow = adapter.matches(target);
  t.mock.timers.tick(1999);
  assert.equal(await slow, false);
  assert.equal(started[1].killed, undefined);
  const ready = adapter.matches(target);
  started[1].stdout.write("2 null\n");
  started[1].send(snapshot);
  assert.equal(await ready, true);

  const stuck = adapter.matches(target);
  t.mock.timers.tick(1999);
  assert.equal(await stuck, false);
  assert.equal(started[1].killed, true);

  const last = adapter.matches(target);
  started[2].send(snapshot);
  assert.equal(await last, true);
  t.mock.timers.tick(5 * 60_000);
  assert.equal(started[2].killed, true, "an idle helper closes");
});

test(
  "Windows answers several reads from one real helper",
  { skip: process.platform !== "win32" },
  async (t) => {
    let starts = 0;
    let child;
    const adapter = createAdapter((...args) => {
      starts++;
      return (child = spawn(...args));
    });
    t.after(() => child?.kill());
    // The first read may time out while the class compiles. Nothing has to be
    // in front on a hosted runner, so an empty result is fine.
    const times = [];
    for (let i = 0; i < 40 && times.length < 4; i++) {
      const from = performance.now();
      await adapter.keyboard();
      const took = performance.now() - from;
      if (took < 2900) times.push(Math.round(took));
    }
    t.diagnostic("keyboard reads in ms: " + times.join(", "));
    assert.equal(times.length, 4);
    assert.equal(starts, 1);
    assert.equal(child.exitCode, null);
  },
);

// Send a real newline-delimited request. Stop just before the first desktop
// call so the test exercises the compiler and both directions of the pipe
// even on a runner with no active foreground window.
test(
  "Windows compiles the fixed UIA script offline",
  { skip: process.platform !== "win32" },
  async () => {
    const child = bridge();
    const pending = child.adapter.snapshot();
    child.close(1);
    await pending;
    const { file, args, options } = child.command;
    const line = child.lines[0];
    const source = args.at(-1);
    const firstDesktopCall = "$view = [ActiveWindow]::new($request.self)";
    assert.ok(source.includes(firstDesktopCall));
    const probe = source
      .replace(
        "$wpf =",
        "[Console]::Error.WriteLine('loading assemblies')\n$wpf =",
      )
      .replace(
        "Import-Module -Name",
        "[Console]::Error.WriteLine('loading utility module')\nImport-Module -Name",
      )
      .replace(
        "Add-Type -ReferencedAssemblies",
        "[Console]::Error.WriteLine('compiling')\nAdd-Type -ReferencedAssemblies",
      )
      .replace(
        "$line = [Console]::ReadLine()",
        "[Console]::Error.WriteLine('reading input')\n$line = [Console]::ReadLine()",
      )
      .replace(
        firstDesktopCall,
        `# PowerShell resolves fields and methods case-insensitively.
$view = [Runtime.Serialization.FormatterServices]::GetUninitializedObject([ActiveWindow])
if (!$view.PSObject.Methods['ReadKeyboardTarget'] -or !$view.PSObject.Properties['keyboard']) { exit 2 }
$writer.WriteLine([ActiveWindow].Name + ':' + $request.self)
exit 0`,
      );
    const result = spawnSync(file, [...args.slice(0, -1), probe], {
      ...options,
      stdio: "pipe",
      input: line + "\n",
      encoding: "utf8",
      timeout: process.arch === "arm64" ? 60000 : 15000,
    });
    assert.equal(
      result.status,
      0,
      [result.error?.code, result.stderr, result.stdout]
        .filter(Boolean)
        .join("\n"),
    );
    assert.equal(result.stdout.trim(), "ActiveWindow:" + process.pid);
  },
);

test("a changed UIA toggle state invalidates its old approval", async () => {
  const child = bridge();
  const checkbox = { ...control, role: "checkbox", selected: false };
  const result = child.adapter.matches({ window, control: checkbox });
  child.send({ window, controls: [{ ...checkbox, selected: true }] });
  child.close();
  assert.equal(await result, false);
});
