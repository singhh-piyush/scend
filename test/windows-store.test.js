const assert = require("node:assert/strict");
const test = require("node:test");
const { Login } = require("../app/login");
const { Updates } = require("../app/updates");

test("Store installs use the Store even if daily GitHub checks were enabled", async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(process, "windowsStore");
  Object.defineProperty(process, "windowsStore", {
    configurable: true,
    value: true,
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(process, "windowsStore", descriptor);
    else delete process.windowsStore;
  });
  const app = { isPackaged: true, getVersion: () => "1.0.0" };
  const links = [];
  const updates = new Updates({
    app,
    platform: "win32",
    shell: { openExternal: (url) => links.push(url) },
    request: () => assert.fail("Unexpected GitHub request"),
    engine: () => assert.fail("Unexpected self-update"),
  });
  updates.schedule(true);
  assert.equal(updates.enabled, false);
  await updates.check(false);
  assert.deepEqual(links, []);
  await updates.check();
  assert.deepEqual(links, ["ms-windows-store://downloadsandupdates"]);
  const login = new Login({ app, platform: "win32" });
  assert.equal(login.status().available, false);
  assert.throws(() => login.set(true));
});

test("Store builds use Scend identity and keep submission separate from PR checks", () => {
  const read = (file) =>
    require("node:fs").readFileSync(
      require("node:path").join(__dirname, "..", file),
      "utf8",
    );
  const workflow = read(".github/workflows/store.yml");
  assert.ok(workflow.includes("github.repository == 'singhh-piyush/scend'"));
  assert.ok(workflow.includes("vars.MS_STORE_IDENTITY || 'app.scend.desktop'"));
  assert.ok(
    workflow.includes(
      "github.event_name != 'pull_request' && vars.MS_STORE_PUBLISH == 'true'",
    ),
  );
  assert.match(workflow, /msstore publish .* -id \$env:PRODUCT_ID/);
  const publish = workflow.indexOf("msstore publish $package");
  for (const guard of [
    "$env:GITHUB_EVENT_NAME -cne 'release'",
    "if ($open) { throw",
  ]) {
    const at = workflow.indexOf(guard);
    assert.ok(at > 0 && at < publish, guard);
  }
  const manifest = read("packaging/store/Manifest.xml");
  assert.match(manifest, /EntryPoint="Scend.WidgetApp"/);
  assert.match(manifest, /Id="ScendControls"/);
  assert.match(manifest, /Publisher="@PUBLISHER@"/);
});
