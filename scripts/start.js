const { spawn } = require("node:child_process");
const { needsX11 } = require("../app/linux-startup");
const env = { ...process.env };
// On Windows, Electron exits without a word when an argument that looks
// like a URL ("qwen3-vl:4b-instruct") is followed by another one (its guard
// against protocol-handler injection). A "--" before the script's own
// arguments ends that check; the scripts skip it.
const own = process.argv.slice(3);
const urlish = (a) => /^[a-z][a-z0-9+.-]+:/i.test(a);
const guard =
  process.platform === "win32" &&
  own.some((a, i) => urlish(a) && i < own.length - 1)
    ? ["--"]
    : [];
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(
  require("electron"),
  [
    // Pass this here so the app doesn't have to relaunch and leave the terminal.
    ...(process.platform === "linux" && needsX11(env, process.argv)
      ? ["--ozone-platform=x11"]
      : []),
    process.argv[2] || ".",
    ...guard,
    ...own,
  ],
  {
    env,
    stdio: "inherit",
  },
);
child.on("exit", (code) => (process.exitCode = code ?? 1));
