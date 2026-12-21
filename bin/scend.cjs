#!/usr/bin/env node
// Windows GUI applications do not reliably inherit stdin. Keep stdio in
// Node and forward byte chunks over a private parent/child channel. The
// Electron process owns the SDK, framing, validation and review UI.
const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
if (process.argv[2] !== "mcp") {
  console.error("Usage: scend mcp");
  process.exit(1);
}
const root = path.resolve(__dirname, "..");
const packaged = fs.existsSync(path.join(root, "app.asar"));
const executable = packaged
  ? path.resolve(
      root,
      process.platform === "win32" ? "../Scend.exe" : "../scend",
    )
  : require("electron");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
// Keep the IPC channel intact. An Electron relaunch would orphan MCP.
const x11 =
  process.platform === "linux" &&
  require(
    path.join(
      root,
      packaged ? "app.asar.unpacked" : ".",
      "app/linux-startup.js",
    ),
  ).needsX11(env, []);
const child = spawn(
  executable,
  [
    ...(packaged ? [] : [root]),
    "mcp",
    ...(x11 ? ["--ozone-platform=x11"] : []),
    ...(!packaged && env.SCEND_TEST_PROFILE
      ? ["--user-data-dir=" + path.resolve(env.SCEND_TEST_PROFILE)]
      : []),
  ],
  {
    env,
    windowsHide: true,
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  },
);
function close() {
  process.stdin.pause();
  if (child.connected) child.disconnect();
}
child.once("error", () => {
  console.error("Could not start Scend.");
  process.exitCode = 1;
  close();
});
child.once("exit", (code) => {
  if (!ready)
    console.error(
      "Scend MCP could not start. Quit the existing Scend instance first.",
    );
  process.exit(code ?? 1);
});
let ready = false;
child.on("message", (chunk) => {
  if (!ready && chunk === "ready") {
    ready = true;
    process.stdin.on("data", (data) => {
      if (!child.connected) return;
      process.stdin.pause();
      child.send(data.toString("base64"), (error) => {
        if (error) close();
        else if (child.connected) process.stdin.resume();
      });
    });
  } else if (typeof chunk === "string")
    process.stdout.write(Buffer.from(chunk, "base64"));
});
process.stdin.once("end", close);
process.stdout.once("error", close);
process.once("SIGTERM", close);
process.once("SIGINT", close);
