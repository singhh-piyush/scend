const { test } = require("node:test");
const assert = require("node:assert/strict");
const { themes, themeName, applyTheme, scheme } = require("../app/theme");

test("the theme is dark unless light is chosen", () => {
  assert.deepEqual(themes, ["dark", "light"]);
  assert.equal(themeName("light"), "light");
  assert.equal(themeName("dark"), "dark");
  for (const value of [undefined, null, "", "system", "Light", 1, {}])
    assert.equal(themeName(value), "dark");
});

test("the saved theme drives every window's colour scheme", () => {
  const nativeTheme = { themeSource: "system" };
  applyTheme(nativeTheme, undefined);
  assert.equal(nativeTheme.themeSource, "dark");
  applyTheme(nativeTheme, "light");
  assert.equal(nativeTheme.themeSource, "light");
  applyTheme(nativeTheme, "system");
  assert.equal(nativeTheme.themeSource, "dark");
});

test("main-process colours use the active scheme", () => {
  assert.equal(scheme({ shouldUseDarkColors: true }), "dark");
  assert.equal(scheme({ shouldUseDarkColors: false }), "light");
});
