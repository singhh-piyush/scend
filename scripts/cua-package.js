const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const version = "0.82.1";
const hashes = {
  "linux-arm64":
    "a078777839b883b2c68b47cd62100d964628effc1f5c56f83dd4e775b1e40aef",
  "linux-x86_64":
    "0e9bdfb6d26342e5585c2fd52888de71440f123105d1356f278589f9b80caefd",
  "windows-arm64":
    "8c2498535ebaf6a1ed215fb48db9d1b6017f1b880643a11b0f7b1a3705ce7aa7",
  "windows-x86_64":
    "3ce6a9f4efb1c27e9dedda8d80755b294a1d8bcad2e854b58eda574f8c176b82",
};
function stage(os, arch) {
  const platform = os === "win32" ? "windows" : os;
  const target = platform + "-" + (arch === "x64" ? "x86_64" : arch);
  const hash = hashes[target];
  if (!hash) throw Error("Unsupported Cua architecture");
  const file =
    "cua-driver-rs-" +
    version +
    "-" +
    target +
    "-binary." +
    (os === "win32" ? "zip" : "tar.gz");
  const root = path.join(__dirname, "../vendor");
  fs.mkdirSync(root, { recursive: true });
  const archive = path.join(root, file);
  const verified = () =>
    fs.existsSync(archive) &&
    crypto
      .createHash("sha256")
      .update(fs.readFileSync(archive))
      .digest("hex") === hash;
  if (!verified())
    execFileSync(
      "curl",
      [
        "-fsSL",
        "--retry",
        "3",
        "--max-time",
        "240",
        "-o",
        archive,
        "https://github.com/trycua/cua/releases/download/cua-driver-rs-v" +
          version +
          "/" +
          file,
      ],
      { windowsHide: true },
    );
  if (!verified()) throw Error("Cua archive integrity check failed");
  const folder = path.join(root, os + "-" + arch);
  fs.mkdirSync(folder, { recursive: true });
  const entries = execFileSync("tar", ["-tf", archive], {
    encoding: "utf8",
    windowsHide: true,
  }).split(/\r?\n/);
  const exe = entries.find((n) => /(^|\/)cua-driver(\.exe)?$/.test(n));
  if (!exe) throw Error("Missing driver executable");
  const depth = exe.split("/").length - 1;
  execFileSync(
    "tar",
    [
      "-xf",
      archive,
      "-C",
      folder,
      ...(depth ? ["--strip-components", String(depth)] : []),
    ],
    { windowsHide: true },
  );
  const dest = path.join(folder, path.basename(exe));
  if (!fs.statSync(dest).isFile()) throw Error("Driver missing");
  if (os !== "win32") fs.chmodSync(dest, 0o755);
  console.log("Verified Cua Driver", version, target);
}
module.exports = async ({ electronPlatformName, arch }) =>
  stage(electronPlatformName, require("builder-util").Arch[arch]);
if (require.main === module) stage(process.platform, process.arch);
