const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Large blurs during a resize or morph cost frames on Windows and look
// smeared. Keep every CSS blur at 4px or less.
test("no CSS blur is larger than 4px", () => {
  const dir = path.join(__dirname, "..", "app");
  const files = fs
    .readdirSync(dir, { recursive: true })
    .filter((f) => /\.(?:css|html)$/u.test(f));
  assert.ok(files.length > 3);
  for (const file of files) {
    const css = fs.readFileSync(path.join(dir, file), "utf8");
    for (const [, px] of css.matchAll(/blur\(\s*([\d.]+)px\s*\)/gu))
      assert.ok(Number(px) <= 4, `${file}: blur(${px}px)`);
  }
});

test("one Tide and one Stop serve every task state", () => {
  const html = fs.readFileSync(
    path.join(__dirname, "..", "app", "bar.html"),
    "utf8",
  );
  assert.equal(html.match(/class="water"/g).length, 1);
  assert.equal(html.match(/id="stop"/g).length, 1);
  assert.doesNotMatch(html, /id="(?:gear|response|pill|answer|sun)"/);
});
// Text read as Windows-1252 and saved as UTF-8 turns "·" into "Â·" and
// "’" into "â€™". It broke the approval card's text once.
test("no double-encoded text in the app", () => {
  const dir = path.join(__dirname, "..", "app");
  for (const file of fs
    .readdirSync(dir, { recursive: true })
    .filter((f) => /\.(?:js|html|css|json)$/u.test(f))) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    assert.doesNotMatch(text, /Â[·\s]|Ã[\u0080-\u00bf]|â€|â†|âŒ|â‡/u, file);
  }
});
