// Build the packaged cursor theme (app/cursor-theme.js, default accent).
//
//   node scripts/cursor-theme.js            write packaging/cua/scend.lottie
//                                           and build scend.cua-theme
//   node scripts/cursor-theme.js --check    only check both are current
//
// The theme compiler ships with Cua Driver (vendor/<platform>-<arch>).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { cursorLottie, defaultAccent } = require("../app/cursor-theme");

const root = path.join(__dirname, "..");
const source = path.join(root, "packaging/cua/scend.lottie");
const theme = path.join(root, "packaging/cua/scend.cua-theme");
const lottie = cursorLottie(defaultAccent);
const compiler = path.join(
  root,
  "vendor",
  process.platform + "-" + process.arch,
  process.platform === "win32" ? "cua-cursor-theme.exe" : "cua-cursor-theme",
);
if (process.argv.includes("--check")) {
  if (!fs.readFileSync(source).equals(lottie))
    throw Error("packaging/cua/scend.lottie is out of date. Run this script.");
  if (!fs.existsSync(theme))
    throw Error("packaging/cua/scend.cua-theme is missing.");
} else {
  fs.writeFileSync(source, lottie);
  execFileSync(compiler, ["validate", source], { stdio: "inherit" });
  execFileSync(compiler, ["build", source, "--output", theme], {
    stdio: "inherit",
  });
  if (process.argv.includes("--preview")) {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "scend-cursor-"));
    execFileSync(compiler, ["preview", theme, "--output", out], {
      stdio: "inherit",
    });
    console.log(out);
  }
}
