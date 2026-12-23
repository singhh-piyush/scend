const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { check } = require("../app/annotate");
const pictures = require("../scripts/site-drawings.json");

const site = path.join(__dirname, "../site");

test("the website's drawings are ones Scend accepts", () => {
  for (const { id, marks } of pictures) {
    assert.doesNotThrow(
      () => check({ action: "annotate", marks: structuredClone(marks) }),
      id,
    );
    assert.ok(fs.existsSync(path.join(site, "drawings", id + ".svg")), id);
  }
});

test("every file the home page names is in the site folder", () => {
  const pages = ["index.html", "home.css", "main.js"].map((f) =>
    fs.readFileSync(path.join(site, f), "utf8"),
  );
  const names = pages
    .join("\n")
    .match(/(?<=["(])(?:assets|images|drawings)\/[\w./-]+\.\w+/g);
  assert.ok(names.length > 10);
  for (const name of new Set(names))
    assert.ok(fs.existsSync(path.join(site, name)), name);
});
