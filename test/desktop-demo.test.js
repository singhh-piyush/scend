const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { validate } = require("../app/commands");
const { median } = require("../scripts/results");
test("the local test gallery links intact downloadable samples", () => {
  const gallery = join(__dirname, "fixtures/desktop");
  const page = readFileSync(join(gallery, "index.html"), "utf8");
  const downloads = [...page.matchAll(/download="(\w+.jpg)"/g)].map(
    (m) => m[1],
  );
  assert.ok(downloads.includes("Orbit.jpg"));
  const hashes = downloads.map((file) =>
    createHash("sha256")
      .update(readFileSync(join(gallery, file)))
      .digest("hex"),
  );
  assert.equal(new Set(hashes).size, downloads.length);
});
test("desktop copy sequences preserve order and reject invalid actions", () => {
  const steps = [
    { action: "click", x: 100, y: 200 },
    { action: "press", text: "primary+c" },
    { action: "click", x: 200, y: 300 },
    { action: "press", text: "primary+v" },
  ];
  const copy = validate(steps);
  assert.deepEqual(
    copy.map((s) => s.text || s.action),
    ["click", "primary+c", "click", "primary+v"],
  );
  assert.throws(() => validate([...steps, { action: "invalid" }]));
  assert.equal(median([150, 200, 100, 300, 220, 90]), 175);
});
