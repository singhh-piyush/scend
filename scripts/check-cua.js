const path = require("node:path");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const { Cua } = require("../app/cua");
const { themeId } = require("../app/cursor-theme");
const root =
  process.argv[2] ||
  path.join(__dirname, "../vendor", process.platform + "-" + process.arch);
const client = new Cua(
  root,
  path.join(__dirname, "../packaging/cua/scend.cua-theme"),
);
async function test() {
  assert(client.available, "Run npm run driver before checking Cua.");
  const exeGuards = {
    windowsHide: true,
    env: { ...process.env, DO_NOT_TRACK: "1" },
  };
  execFileSync(
    client.exe,
    ["cursor-theme", "inspect", client.themeFile],
    exeGuards,
  );
  const tools = await client.connect();
  console.log(
    "Cua Driver",
    client.version,
    "·",
    tools.size,
    "MCP tools on",
    process.platform,
    process.arch,
  );
  assert.equal(client.version, "0.82.1");
  for (const name of [
    "list_apps",
    "list_windows",
    "launch_app",
    "click",
    "drag",
    "press_key",
    "type_text",
    "get_screen_size",
    "get_window_state",
    "run_steps",
    "verify_state",
    "scroll",
    "move_cursor",
    "set_agent_cursor_theme",
    "get_agent_cursor_state",
    "check_permissions",
  ])
    assert(tools.has(name), "Missing " + name);
  for (const key of ["scope", "from_x", "from_y", "to_x", "to_y"])
    assert(
      tools.get("drag").inputSchema.properties[key],
      "Missing drag parameter " + key,
    );
  console.log("Checking permissions");
  await client.call("check_permissions");
  console.log("Checking cursor");
  const state = async () => client.call("get_agent_cursor_state");
  if (client.overlayError) throw Error(client.overlayError);
  let cursor;
  for (let i = 0; i < 20; i++) {
    cursor = await state();
    if (cursor.theme?.id === themeId()) break;
    await wait(100);
  }
  assert.equal(cursor.theme?.id, themeId());
  assert.equal(cursor.badge?.show_session_label, false);
  console.log("Native theme, permissions and command catalog passed.");
  const apps = await client.apps();
  console.log("Launchable apps", apps.length);
  for (const app of apps) assert.equal(typeof app.name, "string");
  for (const key of [
    "click",
    "type_text",
    "scroll",
    "get_screen_size",
    "launch_app",
  ]) {
    const s = tools.get(key).inputSchema;
    console.log(key, Object.keys(s.properties).join(","), s.required || []);
  }
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => client.close());
