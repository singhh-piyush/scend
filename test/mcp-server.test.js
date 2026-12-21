const test = require("node:test");
const assert = require("node:assert/strict");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");
const { createServer } = require("../app/mcp-server");
async function setup(t, overrides = {}) {
  const calls = [];
  let cancel;
  const server = createServer({
    onStop(cb) {
      cancel = cb;
    },
    close() {},
    stop() {
      calls.push("stop");
    },
    activity() {
      return [];
    },
    async resume() {
      calls.push("review");
    },
    async observe() {
      calls.push("share");
      return { image: "data:image/jpeg;base64,YQ==", app: "Fixture" };
    },
    async act(step) {
      calls.push(step.action);
      return { state: "Sent" };
    },
    ...overrides,
  });
  const [one, two] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "fixture", version: "1" });
  await server.connect(one);
  await client.connect(two);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  const observe = async () =>
    JSON.parse((await call("desktop_observe")).content[0].text).observation;
  return { calls, call, observe, cancel, client };
}
test("MCP uses one observation per action and refuses stale, unsupported or malformed inputs", async (t) => {
  const { call, observe, calls, client } = await setup(t);
  assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), [
    "desktop_act",
    "desktop_observe",
    "resume",
    "session_status",
    "stop",
  ]);
  const observation = await observe();
  for (const step of [
    { action: "cua", text: "run_script" },
    { action: "press", text: "enter" },
    { action: "click", x: 1001, y: 0 },
    { action: "type", text: "hi", extra: true },
  ])
    assert.equal(
      (await call("desktop_act", { observation, step })).isError,
      true,
    );
  const next = await observe();
  const step = { action: "click", x: 250, y: 200 };
  assert.equal(
    (await call("desktop_act", { observation, step })).isError,
    true,
  );
  assert.ok(!(await call("desktop_act", { observation: next, step })).isError);
  assert.equal(
    (await call("desktop_act", { observation: next, step })).isError,
    true,
  );
  for (const step of [
    { action: "type", text: "demo" },
    { action: "scroll", dy: 60 },
    { action: "launch", text: "Notes" },
  ])
    assert.ok(
      !(await call("desktop_act", { observation: await observe(), step }))
        .isError,
    );
  assert.deepEqual(calls, [
    "share",
    "share",
    "click",
    "share",
    "type",
    "share",
    "scroll",
    "share",
    "launch",
  ]);
});
test("local stop, remote stop and a declined approval never replay or return sensitive diagnostics", async (t) => {
  const { call, cancel, observe, calls } = await setup(t, {
    async act() {
      throw Error("private-path");
    },
  });
  const observation = await observe();
  cancel();
  assert.ok((await call("desktop_observe")).isError);
  await call("resume");
  const step = { action: "type", text: "private text" };
  assert.ok((await call("desktop_act", { observation, step })).isError);
  const result = await call("desktop_act", {
    observation: await observe(),
    step,
  });
  assert.ok(result.isError);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  await call("stop");
  assert.ok((await call("desktop_observe")).isError);
  assert.deepEqual(calls, ["share", "review", "share", "stop", "stop"]);
});
test("an overlapping client request cannot bypass Stop or receive a late screenshot", async (t) => {
  const work = Promise.withResolvers(),
    entered = Promise.withResolvers();
  const { call } = await setup(t, {
    async observe() {
      entered.resolve();
      return await work.promise;
    },
  });
  const pending = call("desktop_observe");
  await entered.promise;
  assert.ok((await call("desktop_observe")).isError);
  await call("stop");
  work.resolve({ image: "data:image/jpeg;base64,c2VjcmV0" });
  const reply = await pending;
  assert.ok(reply.isError);
  assert.doesNotMatch(JSON.stringify(reply), /c2VjcmV0/);
});
