// Every window takes its colours, fonts, sizes, radii and shadows from
// app/tokens.css. Keep new values there so the redesign has one place to
// change them.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = path.join(__dirname, "../app");
const tokens = fs.readFileSync(path.join(app, "tokens.css"), "utf8");
const files = fs
  .readdirSync(app, { recursive: true })
  .filter((file) => /\.(css|html|js)$/.test(file) && file !== "tokens.css");
const read = (file) => fs.readFileSync(path.join(app, file), "utf8");
const defined = new Set(
  [...tokens.matchAll(/^\s*(--[\w-]+):/gm)].map((match) => match[1]),
);

test("every window loads the shared tokens", () => {
  for (const page of [
    "bar.html",
    "desktop.html",
    "overlay.html",
    "studio.html",
    path.join("controls", "review.html"),
  ]) {
    const href = path
      .relative(
        path.dirname(path.join(app, page)),
        path.join(app, "tokens.css"),
      )
      .replaceAll(path.sep, "/");
    assert.ok(
      read(page).includes('<link rel="stylesheet" href="' + href + '" />'),
      page,
    );
  }
});

test("every design token that is used is defined", () => {
  const missing = [];
  for (const file of [...files, "tokens.css"]) {
    const text = file === "tokens.css" ? tokens : read(file);
    // Runtime layout values (the bar's pill position) live with their file.
    const local = new Set(
      [...text.matchAll(/^\s*(--[\w-]+):/gm)].map(([, name]) => name),
    );
    for (const [, name] of text.matchAll(/var\((--[\w-]+)/g))
      if (!defined.has(name) && !local.has(name))
        missing.push(file + " " + name);
  }
  assert.deepEqual(missing, []);
});

test("colours are defined only in tokens.css", () => {
  const found = [];
  for (const file of files) {
    // In scripts, only a quoted string can be a colour.
    const colour = file.endsWith(".js")
      ? /["'`]#[0-9a-f]{3,8}["'`]/gi
      : /#[0-9a-f]{3,8}\b(?![\w-])/gi;
    read(file)
      .split("\n")
      .forEach((line, i) => {
        if (colour.test(line)) found.push(file + ":" + (i + 1));
        colour.lastIndex = 0;
      });
  }
  assert.deepEqual(found, []);
});

test("every colour token has a light and a dark value", () => {
  const single = [];
  for (const [, name, value] of tokens.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm))
    if (/#|rgb|hsl/.test(value) && !/^light-dark\(/.test(value.trim()))
      single.push(name);
  assert.deepEqual(single, []);
});

test("main-process windows read colours from the same tokens", () => {
  const { token } = require("../app/tokens");
  assert.equal(token("surface"), "#0e0e0e");
  assert.equal(token("surface", "light"), "#fafafa");
  // Older role names resolve through the palette.
  assert.equal(token("ink"), "#fafafa");
  assert.equal(token("ink", "light"), "#0a0a0a");
  assert.equal(token("studio-surface", "light"), "#fafafa");
  assert.throws(() => token("missing"), /Unknown design token/);
});

test("the palette matches the design spec in both themes", () => {
  const { token } = require("../app/tokens");
  const spec = fs.readFileSync(
    path.join(__dirname, "../docs/design/scend-design/DESIGN.md"),
    "utf8",
  );
  const rows = [
    ...spec.matchAll(
      /^\| `--([\w-]+)` \| `(#[0-9a-f]+)` \| `(#[0-9a-f]+)` \|$/gm,
    ),
  ];
  assert.deepEqual(
    rows.map((row) => row[1]),
    ["bg", "surface", "raised", "fg", "muted", "line"],
  );
  for (const [, name, dark, light] of rows) {
    assert.equal(token(name, "dark"), dark, name);
    assert.equal(token(name, "light"), light, name);
  }
});

test("every window follows the app theme", () => {
  for (const sheet of ["style.css", "studio.css", "controls/review.css"])
    assert.match(read(sheet), /color-scheme: light dark;/, sheet);
  assert.doesNotMatch(tokens + files.map(read).join(""), /color-scheme: dark/);
});

test("Geist is bundled from the geist package and no window uses monospace", () => {
  const root = path.join(__dirname, "..");
  const pkg = require("../package.json");
  assert.match(pkg.devDependencies.geist, /^\d+\.\d+\.\d+$/);
  const bundled = fs.readFileSync(path.join(root, "assets/geist.woff2"));
  const source = path.join(
    root,
    "node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2",
  );
  if (fs.existsSync(source))
    assert.ok(bundled.equals(fs.readFileSync(source)), "assets/geist.woff2");
  assert.match(
    fs.readFileSync(path.join(root, "assets/geist-LICENSE.txt"), "utf8"),
    /SIL Open Font License/,
  );
  assert.match(tokens, /url\("\.\.\/assets\/geist\.woff2"\)/);
  const mono = [];
  for (const file of [...files, "tokens.css"])
    if (/monospace|font-mono|Consolas|Menlo|Courier/i.test(read(file)))
      mono.push(file);
  assert.deepEqual(mono, []);
});
