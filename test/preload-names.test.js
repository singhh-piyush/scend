const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = path.join(__dirname, "..", "app");
const read = (file) => fs.readFileSync(path.join(app, file), "utf8");

for (const [bridge, files] of [
  ["preload.js", ["bar.js", "bar-init.js", "activity.js"]],
  [
    "desktop-preload.js",
    [
      "desktop.js",
      "setup.js",
      "setup-flow.js",
      "setup-guide.js",
      "settings-activity.js",
    ],
  ],
]) {
  test(
    bridge + " exposes every required invoke channel and no decision channels",
    () => {
      const source = read(bridge);
      assert.match(source, /exposeInMainWorld\("scend",/);
      const used = new Set(
        files.flatMap((file) =>
          [...read(file).matchAll(/scend\s*\.invoke\(\s*"([A-Za-z]+)"/gu)].map(
            (m) => m[1],
          ),
        ),
      );
      for (const name of used)
        assert.ok(source.includes('"' + name + '"'), name);
      assert.doesNotMatch(source, /opendive:review|review:opened/);
      if (bridge === "preload.js")
        assert.doesNotMatch(source, /"save"|"whisperInstall"|"setupProgress"/);
      else {
        assert.ok(used.has("whisperInstall"));
        assert.doesNotMatch(source, /"command"|"audio"|"resize"|"voice"/);
      }
    },
  );
}
