const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
const { version } = require("../package.json");
const { prepare } = require("../scripts/prepare-downloads");
const digest = (algorithm, data, format) =>
  createHash(algorithm).update(data).digest(format);
test("download preparation verifies all native builds and both Linux manifests", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "scend-downloads-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await assert.rejects(prepare(root), /ENOENT/);
  const sums = [];
  let manifest;
  for (const cpu of ["x64", "arm64"])
    for (const [os, formats] of Object.entries({
      win: ["-Setup.exe", ".zip"],
      linux: [".AppImage", ".tar.gz"],
    })) {
      const folder = join(root, os + "-" + cpu);
      fs.mkdirSync(folder);
      function save(name, data) {
        fs.writeFileSync(join(folder, name), data);
        sums.push(digest("sha256", data, "hex") + "  " + name);
      }
      for (const ext of formats) {
        const name = `Scend-${version}-${os}-${cpu}${ext}`;
        save(name, name);
        if (ext === ".AppImage") {
          const file =
            cpu === "x64" ? "latest-linux.yml" : "latest-linux-arm64.yml";
          manifest = join(folder, file);
          save(
            file,
            `version: ${version}\nurl: ${name}\nsize: ${name.length}\nsha512: ${digest("sha512", name, "base64")}\n`,
          );
        }
      }
    }
  assert.equal(await prepare(root), 10);
  assert.deepEqual(
    fs.readFileSync(join(root, "SHA256SUMS"), "utf8").trim().split("\n").sort(),
    sums.sort(),
  );
  fs.writeFileSync(manifest, "invalid");
  await assert.rejects(prepare(root), /expected version/);
});
