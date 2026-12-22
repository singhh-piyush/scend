// The app window's tooltips, icons and list of access checks.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { translate } = require("../app/i18n");
const { iconPaths } = require("../app/icons");

const read = (file) =>
  fs.readFileSync(path.join(__dirname, "../app", file), "utf8");
const html = read("desktop.html");
const plain = (text) => text.trim().replace(/\s+/g, " ");

test("every icon that is named exists", () => {
  const names = [
    ...(html + read("studio.html")).matchAll(/data-icon="([^"]+)"/g),
  ].map(([, name]) => name);
  assert.ok(names.length > 40);
  for (const name of names) assert.ok(iconPaths[name], name);
});

test("tooltips and hints are translated", () => {
  const texts = [
    ...html.matchAll(/data-tip="([^"]+)"/g),
    ...html.matchAll(/<small\s+class="tip"[^>]*>([^<]+)</g),
  ].map(([, text]) => plain(text));
  assert.ok(texts.length > 30);
  for (const locale of ["ko", "zh-Hans", "zh-Hant"])
    for (const text of texts)
      assert.notEqual(translate(locale, text), text, locale + ": " + text);
});

test("sidebar entries keep a name when only their icon shows", () => {
  const sidebar = html.match(/<div id="navigation">[^]*?<\/div>/)[0];
  const buttons = sidebar.match(/<button[^>]*>/g);
  assert.equal(buttons.length, 10);
  for (const button of buttons) {
    assert.match(button, /aria-label="/);
    assert.match(button, /data-tip="/);
    // A native title would show a second tooltip.
    assert.doesNotMatch(button, /\stitle="/);
  }
});

test("each access check has its own result, problem and button", () => {
  for (const name of ["input", "screen", "mic"])
    for (const part of ["State", "Word", "Detail", "Problem", "Perm"])
      assert.match(html, new RegExp(`id="${name}${part}"`));
  assert.match(html, /id="checkAll"/);
});
