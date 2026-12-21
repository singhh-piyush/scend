// The app, tray, installer and Store icons are rendered from the Tide mark.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");

test("the app icon matches the Tide generator", () => {
  require("node:child_process").execFileSync(
    process.execPath,
    [path.join(root, "scripts/assets.js"), "--check"],
    { stdio: "pipe" },
  );
});

test("every icon the app and packages load exists and the sunset is gone", () => {
  const png = (file) => {
    const data = fs.readFileSync(path.join(root, file));
    assert.equal(data.toString("latin1", 1, 4), "PNG", file);
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  };
  assert.deepEqual(png("assets/icon.png"), { width: 1024, height: 1024 });
  for (const file of ["tray.png", "tray-dark.png", "tray-light.png"])
    assert.ok(png("assets/" + file).width >= 32, file);
  for (const [file, width, height] of [
    ["Small.png", 44, 44],
    ["Store.png", 50, 50],
    ["Tile.png", 150, 150],
    ["Splash.png", 620, 300],
  ])
    assert.deepEqual(png("packaging/store/Assets/" + file), { width, height });
  const svg = fs.readFileSync(path.join(root, "assets/icon.svg"), "utf8");
  assert.doesNotMatch(svg, /gradient|dusk/i);
  assert.equal(
    require(path.join(root, "package.json")).build.icon,
    "assets/icon.png",
  );
});
