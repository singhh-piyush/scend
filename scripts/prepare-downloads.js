// Use a clean folder populated by "gh run download" from desktop-downloads.yml.
const {
  readFileSync,
  writeFileSync,
  statSync,
  createReadStream,
} = require("node:fs");
const { createHash } = require("node:crypto");
const { join } = require("node:path");
const { version } = require("../package.json");
const assert = require("node:assert/strict");

async function prepare(folder) {
  if (!folder)
    throw Error("Pass the folder containing the four download artifacts.");
  const checksums = [];
  for (const arch of ["x64", "arm64"]) {
    for (const [platform, formats] of Object.entries({
      win: ["-Setup.exe", ".zip"],
      linux: [".AppImage", ".tar.gz"],
    })) {
      const target = platform + "-" + arch;
      const manifest =
        arch === "x64" ? "latest-linux.yml" : "latest-linux-arm64.yml";
      const names = formats.map(
        (ext) => "Scend-" + version + "-" + target + ext,
      );
      if (platform === "linux") names.push(manifest);
      for (const name of names) {
        const path = join(folder, target, name);
        const size = statSync(path).size;
        assert.ok(size > 0, name);
        const sha256 = createHash("sha256");
        const sha512 = createHash("sha512");
        for await (const chunk of createReadStream(path)) {
          sha256.update(chunk);
          sha512.update(chunk);
        }
        checksums.push(sha256.digest("hex") + "  " + name);
        if (name === manifest) continue;
        if (name.endsWith(".AppImage")) {
          const info = readFileSync(join(folder, target, manifest), "utf8");
          for (const key of [
            "version: " + version,
            "url: " + name,
            "size: " + size,
            "sha512: " + sha512.digest("base64"),
          ]) {
            assert.ok(info.includes(key), manifest + " expected " + key);
          }
        }
      }
    }
  }
  writeFileSync(
    join(folder, "SHA256SUMS"),
    checksums
      .sort((a, b) => a.slice(66).localeCompare(b.slice(66), "en"))
      .join("\n") + "\n",
  );
  return checksums.length;
}
module.exports = { prepare };
if (require.main === module)
  prepare(process.argv[2])
    .then((count) => console.log("Prepared SHA256SUMS for", count, "assets"))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
