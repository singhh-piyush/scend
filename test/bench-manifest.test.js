const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { fixture } = require("../scripts/pointing");
const { pointingManifest } = require("../scripts/bench-lib/sets");
const {
  validateManifest,
  fromUiTree,
} = require("../scripts/bench-lib/manifest");

const [first] = pointingManifest();
const png = fixture(first.image);
const root = path.dirname(png);
const entry = { ...first, image: path.basename(png), scale: "100" };

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, "bench-manifest-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("multiple targets can share a fixture, including the screen edges", () => {
  const second = {
    ...entry,
    id: "second",
    scale: "200",
    monitor: 1,
    kind: "icon",
    box: [0, 0, ...entry.screen],
  };
  assert.deepEqual(validateManifest([entry, second], root), []);
  const errors = validateManifest([entry, entry], root);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /duplicate id/i);
  assert.ok(errors[0].includes(entry.id));
});

test("validation reports malformed fields and invalid geometry without throwing", () => {
  assert.ok(validateManifest({}, root).length);
  assert.ok(validateManifest([null], root).length);
  for (const [field, value] of [
    ["id", ""],
    ["target", "  "],
    ["monitor", "0"],
    ["kind", "button"],
    ["scale", 100],
    ["scale", "125"],
    ["screen", [1]],
    ["screen", [entry.screen[0] + 1, entry.screen[1]]],
    ["screen", [entry.screen[0], entry.screen[1] + 1]],
    ["box", null],
    ["box", [0, 0, 1, NaN]],
    ["box", [0, 0, 0, 12]],
    ["box", [0, 5, 12, 4]],
    ["box", [-1, 0, 12, 12]],
    ["box", [0, 0, entry.screen[0] + 1, 12]],
    ["box", [0, 0, 12, entry.screen[1] + 1]],
    ["image", "missing.png"],
  ]) {
    const errors = validateManifest([{ ...entry, [field]: value }], root);
    assert.match(errors.join("\n"), new RegExp(field), JSON.stringify(value));
  }
});

test("image must be under root and have a PNG header", (t) => {
  const dir = tempDir(t);
  const outside = { ...entry, image: path.relative(dir, png) };
  assert.match(validateManifest([outside], dir).join("\n"), /outside/);

  const header = Buffer.alloc(24);
  header.writeUInt32BE(entry.screen[0], 16);
  header.writeUInt32BE(entry.screen[1], 20);
  for (const data of [header, Buffer.from([137, 80, 78, 71])]) {
    fs.writeFileSync(path.join(dir, entry.image), data);
    assert.match(validateManifest([entry], dir).join("\n"), /PNG/);
  }
});

test("a truncated height cannot pass as a zero-padded PNG dimension", (t) => {
  const dir = tempDir(t);
  const header = fs.readFileSync(png).subarray(0, 24);
  header.writeUInt32BE(512, 20);
  fs.writeFileSync(path.join(dir, entry.image), header.subarray(0, 23));
  const truncated = { ...entry, screen: [entry.screen[0], 512] };
  assert.match(validateManifest([truncated], dir).join("\n"), /PNG/);
});

test("UI tree keeps visible named targets at least 12 pixels on each side", () => {
  const element = { name: "  Save  ", role: "button", rect: [88, 68, 12, 12] };
  const capture = {
    image: "window.png",
    screen: [100, 80],
    scale: "150",
    elements: [
      { ...element, name: "  " },
      element,
      { ...element, visible: false },
      { ...element, hidden: true },
      { ...element, offscreen: true },
      { ...element, rect: [-1, 0, 20, 20] },
      { ...element, rect: [89, 68, 12, 12] },
      { ...element, rect: [0, 0, 11, 40] },
      { ...element, rect: [0, 0, 40, 11] },
      { ...element, rect: [0, 0, 12] },
    ],
  };
  assert.deepEqual(fromUiTree(capture), [
    {
      id: "window.png-1",
      image: "window.png",
      screen: [100, 80],
      scale: "150",
      monitor: 0,
      target: "Save",
      kind: "icon",
      box: [88, 68, 100, 80],
    },
  ]);
});

test("UI tree maps text roles and preserves capture metadata", () => {
  const roles = ["Text", "hyperlink", "MenuItem", "listitem", "checkbox"];
  const entries = fromUiTree({
    image: entry.image,
    screen: entry.screen,
    scale: "200",
    monitor: 1,
    elements: roles.map((role) => ({
      name: role,
      role,
      rect: [5, 10, 30, 20],
    })),
  });
  assert.deepEqual(
    entries.map((e) => e.kind),
    ["text", "text", "text", "text", "icon"],
  );
  assert.ok(entries.every((e) => e.monitor === 1 && e.scale === "200"));
  assert.deepEqual(validateManifest(entries, root), []);
});

function runCli(t, entries, answers) {
  const dir = tempDir(t);
  fs.copyFileSync(png, path.join(dir, entry.image));
  const manifest = path.join(dir, "manifest.json");
  const results = path.join(dir, "answers.json");
  fs.writeFileSync(manifest, JSON.stringify(entries));
  fs.writeFileSync(results, JSON.stringify(answers));
  const cli = path.join(__dirname, "../scripts/score-pointing.js");
  const result = spawnSync(process.execPath, [cli, manifest, results], {
    cwd: __dirname,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return result;
}

test("CLI scores grid answers and reports rates, distance and flagged scales", (t) => {
  const [x, y] = entry.screen.map((n) => n / 2);
  const entries = [
    { ...entry, id: "a", box: [x - 50, y - 50, x + 50, y + 50] },
    { ...entry, id: "b", scale: "150", box: [x + 45, y - 5, x + 55, y + 5] },
  ];
  const { status, stdout, stderr } = runCli(t, entries, {
    a: [500, 500],
    b: [500, 500],
  });
  assert.equal(status, 0, stderr);
  assert.match(stdout, /Overall.*50%/);
  assert.match(stdout, /Scale 100%.*100%/);
  assert.match(stdout, /Scale 150%.*0%/);
  assert.match(stdout, /Class text.*100%/);
  assert.match(stdout, /Class tiny.*0%/);
  assert.match(stdout, /Median centre distance: 25.00 px/);
  assert.match(stdout, /Flagged scales: 150%/);
});

test("CLI reports missing answers as misses with no distance", (t) => {
  const { status, stdout, stderr } = runCli(t, [entry], {});
  assert.equal(status, 0, stderr);
  assert.match(stdout, /Overall.*0%/);
  assert.match(stdout, /Median centre distance: n\/a/);
  assert.match(stdout, /Flagged scales: none/);
});

test("CLI rejects invalid manifests before scoring", (t) => {
  const { status, stdout, stderr } = runCli(
    t,
    [entry, { ...entry, scale: "125" }],
    {},
  );
  assert.equal(status, 1);
  assert.match(stderr, /duplicate id/);
  assert.match(stderr, /scale/);
  assert.equal(stdout, "");
});
