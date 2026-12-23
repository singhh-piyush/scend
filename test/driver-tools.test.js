const test = require("node:test");
const assert = require("node:assert/strict");
const { actions, definitions, catalog } = require("../app/driver-tools");
const { modelTool } = require("../app/cua-actions");
const { Cua } = require("../app/cua");
const entry = (name, properties = {}) => [
  name,
  { name, inputSchema: { properties } },
];
const tools = new Map([
  entry("click"),
  entry("run_script"),
  entry("get_window_state", {
    pid: { type: "integer" },
    session: { type: "string" },
  }),
  entry("run_steps", {
    app: { type: "string" },
    steps: {
      items: {
        properties: {
          args: { type: "object" },
          tool: { type: "string", enum: ["click"] },
        },
      },
    },
  }),
]);
const click = { tool: "click", args: { name: "Continue", role: "button" } };
const request = (args) => actions(definitions(tools), "run_steps", args)[0];
const valid = { app: "Fixture", steps: [click, click] };
const bound = { pid: 7, window_id: 9, steps: [click, click] };
test("only installed and supported native schemas reach models", async () => {
  const advertised = await catalog({
    available: true,
    connect: async () => tools,
  });
  assert.deepEqual(
    advertised.map((t) => t.name),
    ["desktop", "narrate", "annotate", "get_window_state", "run_steps"],
  );
  assert.deepEqual(Object.keys(advertised[3].parameters.properties), ["pid"]);
  assert.throws(() => actions(advertised, "run_script", {}), /Unknown/);
  assert.throws(() => actions(advertised, "verify_state", {}), /Unknown/);
  assert.deepEqual(
    (
      await catalog({
        available: true,
        connect: async () => {
          throw Error("offline");
        },
      })
    ).map((t) => t.name),
    ["desktop", "narrate", "annotate"],
  );
});
test("reject nested session, file, foreground and scope overrides before approval", async () => {
  for (const extra of [
    { steps: [] },
    { steps: Array(65).fill(click) },
    { app: " " },
    { app: undefined, pid: 1 },
    { steps: [{ tool: "run_script", args: {} }] },
    { delivery_mode: "foreground" },
    { steps: [{ ...click, expect: [{ window: "elsewhere" }] }] },
    ...[
      { session: "other" },
      { input_file: "test" },
      { delivery_mode: "foreground" },
      { foreground_fallback: true },
      { pid: 7 },
      { scope: "desktop" },
    ].map((args) => ({ steps: [{ ...click, args }] })),
  ]) {
    await assert.rejects(
      modelTool(
        { connect: async () => tools, call: assert.fail },
        request({ ...valid, ...extra }),
        new AbortController().signal,
        assert.fail,
      ),
      /background actions|session names and file paths/,
    );
  }
});
test("a refused session name or file path lets the model take another way", async () => {
  for (const args of [{ session: "other" }, { out_file: "C:/a.txt" }])
    await assert.rejects(
      modelTool(
        { connect: async () => tools, call: assert.fail },
        request({ ...valid, ...args }),
        new AbortController().signal,
        assert.fail,
      ),
      { code: "CALL_REJECTED" },
    );
});
test("Stop during approval prevents native dispatch", async () => {
  const c = new AbortController();
  await assert.rejects(
    modelTool(
      { connect: async () => tools, call: assert.fail },
      request(bound),
      c.signal,
      () => c.abort(),
    ),
    { name: "AbortError" },
  );
});
test("a failed postcondition preserves the MCP report and never replays input", async () => {
  for (const failed of [false, true]) {
    const driver = Object.create(Cua.prototype);
    driver.tools = tools;
    driver.connect = async () => tools;
    let reviews = 0,
      calls = 0,
      ok;
    driver.client = {
      callTool: async ({ name, arguments: args }) => {
        assert.equal(name, "run_steps");
        assert.equal(args.delivery_mode, "background");
        assert.equal(args.observe.include_screenshot, false);
        assert.equal(args.steps.length, 2);
        calls++;
        return {
          isError: failed,
          structuredContent: {
            executed: failed ? 1 : 2,
            failed_step: failed ? 0 : null,
            steps: [{ phase: "expect" }],
            observation: { tree: "A".repeat(14000) },
          },
        };
      },
    };
    const output = await modelTool(
      driver,
      request(bound),
      new AbortController().signal,
      async (text) => {
        assert.match(text, /Continue/);
        reviews++;
      },
      (value) => (ok = value),
    );
    assert.equal(ok, !failed);
    assert.equal(reviews, 1);
    assert.equal(calls, 1);
    assert.equal(output.includes("Never replay"), failed);
    assert.match(output, /"phase":"expect"/);
    assert(output.length < 12200);
  }
});

test("window-local Cua sequences cannot receive normalized desktop points", async () => {
  const schema = definitions(tools).find(
    (t) => t.name === "run_steps",
  ).parameters;
  const props = schema.properties.steps.items.properties;
  assert(!("x" in props.args.properties));
  for (const args of [
    { ...click.args, element_token: "s00000001:4" },
    { x: 190, y: 368 },
    { ...click.args, x: 190, y: 368 },
    { role: "button" },
    {},
  ]) {
    const step = request({ ...valid, steps: [{ tool: "click", args }] });
    await assert.rejects(
      modelTool(
        { connect: async () => tools, call: assert.fail },
        step,
        new AbortController().signal,
        assert.fail,
      ),
      { code: "INVALID_BATCH_TARGET" },
    );
  }
});

test("live catalogs skip the large verifier schema and preserve discovery and original fields", async () => {
  const map = new Map([
    ...tools,
    entry("verify_state", { expect: { type: "array" } }),
    entry("list_windows", {
      app: { type: "string", description: "A long native explanation" },
    }),
  ]);
  const driver = { available: true, connect: async () => map };
  const live = await catalog(driver, true);
  assert.deepEqual(
    live.map((t) => t.name),
    [
      "desktop",
      "narrate",
      "annotate",
      "list_windows",
      "get_window_state",
      "run_steps",
    ],
  );
  assert.deepEqual(live[3].parameters.properties.app, { type: "string" });
  assert.equal(
    map.get("list_windows").inputSchema.properties.app.description,
    "A long native explanation",
  );
  const result = await modelTool(
    driver,
    { text: JSON.stringify({ tool: "tools" }) },
    new AbortController().signal,
    assert.fail,
  );
  assert(JSON.parse(result).includes("verify_state"));
});

test("contradictory window selectors require a corrected proposal before review", async () => {
  for (const selector of [{ app: "Wrong title" }, { window: "Wrong title" }]) {
    const step = request({
      pid: 42,
      window_id: 6,
      ...selector,
      steps: [click],
    });
    await assert.rejects(
      modelTool(
        { connect: async () => tools, call: assert.fail },
        step,
        new AbortController().signal,
        assert.fail,
      ),
      { code: "INVALID_BATCH_TARGET" },
    );
  }
});

test("schema discovery can finish before a cursor initializes, but input cannot", async () => {
  const driver = new Cua(".");
  driver.available = true;
  const gate = Promise.withResolvers(),
    seen = [];
  driver.start = async () => tools;
  driver.request = async (name) => seen.push(name);
  driver.cursor = () => gate.promise;
  const declarations = catalog(driver);
  const action = driver.call("click");
  assert((await declarations.ready).some((t) => t.name === "run_steps"));
  assert.deepEqual(seen, ["start_session"]);
  gate.resolve();
  await action;
  assert.deepEqual(seen, ["start_session", "click"]);
  await driver.close();
});
test("batch validation exposes separate wait and outcome fields", () => {
  const fields = definitions(tools).find((t) => t.name === "run_steps")
    .parameters.properties.steps.items.properties;
  assert.equal(fields.expect.items.properties.selected.type, "boolean");
  assert.equal(fields.expect.items.properties.enabled.type, "boolean");
  assert.equal(fields.wait_for.properties.selected, undefined);
});
test("a failed read goes back to the model; a failed action still stops", async () => {
  const step = (tool, args) => actions(definitions(tools), tool, args)[0];
  const failing = {
    connect: async () => tools,
    call: async () => {
      throw Error("Cua Driver · No window with window_id 0 exists.");
    },
  };
  const out = await modelTool(
    failing,
    step("get_window_state", { pid: 0 }),
    new AbortController().signal,
    async () => {},
  );
  assert.match(out, /changed nothing/);
  assert.match(out, /window_id 0/);
  await assert.rejects(
    modelTool(
      failing,
      request(valid),
      new AbortController().signal,
      async () => {},
    ),
    /^Error: Cua Driver/,
  );
});
