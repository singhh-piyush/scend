const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const guides = [
  "README.md",
  "SECURITY.md",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "CHANGELOG.md",
  "packaging/store/README.md",
  ...fs
    .readdirSync(path.join(root, "docs"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => "docs/" + name),
  "docs/benchmarks/desktop-bench.md",
  "docs/design/scend-design/DESIGN.md",
];
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
test("local documentation links resolve to existing files and headings", () => {
  for (const file of guides) {
    for (const [, ref] of read(file).matchAll(
      /\]\((?!https?:|mailto:)([^)]+)\)/g,
    )) {
      const [name, anchor] = ref.split("#");
      const target = name ? path.join(path.dirname(file), name) : file;
      assert.ok(fs.existsSync(path.join(root, target)), file + " → " + ref);
      if (!anchor || !target.endsWith(".md")) continue;
      const ids = [...read(target).matchAll(/^#+ (.+)$/gm)].map(([, title]) =>
        title
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9 -]/g, "")
          .replaceAll(" ", "-"),
      );
      assert.ok(ids.includes(anchor), file + " → " + ref);
    }
  }
});
test("setup guidance covers target desktops and explains the Windows consent switch", () => {
  for (const file of guides)
    assert.doesNotMatch(
      read(file),
      /\b(?:GNOME|Hyprland|niri|Sway|Omarchy|macOS)\b/i,
      file,
    );
  assert.match(read("README.md"), /KDE Plasma/);
  assert.match(read("docs/privacy.md"), /Share control names with the model/);
  assert.match(read("docs/privacy.md"), /unchanged neighbours/);
  assert.match(
    read("app/main.js"),
    /singhh-piyush\.github\.io\/scend\/privacy\//,
  );
});
