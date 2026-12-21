const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = (file) =>
  fs.readFileSync(path.join(__dirname, "..", "app", file), "utf8");

// The groups as setup builds them (setup-flow.js runs in the renderer).
function setupGroups() {
  const source = app("setup-flow.js");
  const start = source.indexOf("const setupGroups = [");
  const end = source.indexOf("const setupChoices");
  assert.ok(start >= 0 && end > start);
  // Copy out of the sandbox so deepEqual compares plain arrays.
  return JSON.parse(
    JSON.stringify(
      vm.runInNewContext(source.slice(start, end) + "\nsetupGroups", {}),
    ),
  );
}
const sorted = (names) => [...names].sort((a, b) => a.localeCompare(b, "en"));

test("setup lists every provider in one grouped list, alphabetical in each group", () => {
  const groups = setupGroups();
  assert.deepEqual(
    groups.map((g) => g.name),
    ["Sign in (ChatGPT)", "Cloud", "Local"],
  );
  for (const g of groups) {
    const names = g.choices.map((c) => c.name);
    assert.deepEqual(names, sorted(names), g.name);
  }
  // Every provider in Settings is in setup, and nothing is held back.
  const html = app("desktop.html");
  const select = html.slice(
    html.indexOf('<select id="provider">'),
    html.indexOf("</select>", html.indexOf('<select id="provider">')),
  );
  const ids = [...select.matchAll(/<option value="([^"]+)"/gu)].map(
    (m) => m[1],
  );
  assert.deepEqual(
    sorted(groups.flatMap((g) => g.choices.map((c) => c.id))),
    sorted(ids),
  );
  assert.doesNotMatch(html, /id="setupMore"/u);
  // Settings uses the same groups.
  const labels = [...select.matchAll(/<optgroup label="([^"]+)"/gu)].map(
    (m) => m[1],
  );
  assert.deepEqual(labels, ["Sign in (ChatGPT)", "Cloud", "Local"]);
});

test("notes appear only where the name doesn't say enough", () => {
  const noted = setupGroups()
    .flatMap((g) => g.choices)
    .filter((c) => c.note)
    .map((c) => c.id);
  assert.deepEqual(
    sorted(noted),
    sorted(["chatgpt", "gemini", "routerlive", "api", "custom", "minicpm"]),
  );
});
