const { test } = require("node:test");
const assert = require("node:assert/strict");
const { linux } = require("../app/linux");
const hypr = {
  HYPRLAND_INSTANCE_SIGNATURE: "test",
  WAYLAND_DISPLAY: "wayland-1",
};
test("map a rotated, fractional-scale Hyprland monitor to logical coordinates", async () => {
  const output = {
    name: "DP-2",
    x: 12,
    y: 34,
    width: 2400,
    height: 1800,
    scale: 1.5,
    transform: 1,
  };
  const driver = linux(hypr, async () => JSON.stringify([output]));
  assert.deepEqual(await driver.monitor(), {
    name: "DP-2",
    x: 12,
    y: 34,
    width: 1200,
    height: 1600,
  });
  await assert.rejects(
    linux(hypr, async () => "[{},{}]").monitor(),
    /single active output/,
  );
});
test("Linux focus and capture helpers cannot inject input or launch arbitrary binaries", () => {
  for (const env of [hypr, {}]) {
    const driver = linux(env, assert.fail);
    for (const name of ["move", "press", "click", "type", "scroll", "launch"])
      assert(!Object.hasOwn(driver, name));
  }
});
