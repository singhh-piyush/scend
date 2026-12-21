// Keep Scend release links and visible branding consistent.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const pkg = require("../package.json");

// Stable IPC, clipboard and portal identifiers, plus a local server field.
const internal = [
  "opendive:review",
  "opendive:painted",
  "application/x-opendive-paste",
  '"opendive%d_%d"',
  '"opendive%d"',
  "opensky_local",
];
const oldName = /open[\s_-]*dive|opensky/i;

function files(dir, pattern = /\.(c?js|html|css|py|json|lua)$/) {
  return fs
    .readdirSync(path.join(root, dir), { recursive: true })
    .map((file) => path.join(dir, file))
    .filter((file) => pattern.test(file));
}

// Report every line that still names the old project, after removing the
// allowed names. Strings are removed literally, regular expressions globally.
function oldNames(list, allowed) {
  const found = [];
  for (const file of list) {
    let text = fs.readFileSync(path.join(root, file), "utf8");
    for (const name of allowed) text = text.replaceAll(name, "");
    text.split("\n").forEach((line, i) => {
      if (oldName.test(line) || /elreco/i.test(line))
        found.push(file + ":" + (i + 1));
    });
  }
  return found;
}

test("app code, launcher and Linux packaging use only the Scend name", () => {
  const list = [
    ...files("app"),
    ...files("bin"),
    ...files("packaging/omarchy"),
  ];
  assert.deepEqual(oldNames(list, internal), []);
});

test("scripts and CI use only the Scend name", () => {
  const text = /\.(c?js|mjs|sh|ps1|py|ya?ml|json|md|html|css)$/;
  const list = [
    ...files("scripts", text),
    ...files(".github", text),
    ...files("packaging/store", /\.(xml|cpp|ps1|md)$/),
  ];
  assert.deepEqual(oldNames(list, internal), []);
});

test("package identity and release feed belong to Scend", () => {
  assert.equal(pkg.name, "scend");
  assert.equal(pkg.productName, "Scend");
  assert.deepEqual(pkg.bin, { scend: "bin/scend.cjs" });
  const { build } = pkg;
  assert.equal(build.appId, "app.scend.desktop");
  assert.equal(build.linux.executableName, "scend");
  assert.match(build.artifactName, /^Scend-/);
  assert.match(build.nsis.artifactName, /^Scend-/);
  assert.match(
    build.publish.url,
    /^https:\/\/github\.com\/singhh-piyush\/scend\//,
  );
  // Only the author credit may name the upstream project.
  const { author, ...rest } = pkg;
  assert.match(author, /OpenDive by elreco/);
  assert.doesNotMatch(JSON.stringify(rest), /opendive|opensky|elreco/i);
});

test("the updater checks only Scend releases", () => {
  const source = fs.readFileSync(path.join(root, "app/updates.js"), "utf8");
  assert.match(source, /const repository = "singhh-piyush\/scend";/);
  assert.match(source, /const prefix = "Scend-"/);
});
