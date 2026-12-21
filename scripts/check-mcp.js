// Start the real bar in an empty profile. Never approve a request, access
// the desktop or send a provider request in this test.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");
async function run() {
  const profile = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "scend-mcp-"),
  );
  const client = new Client({ name: "local-smoke", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve(__dirname, "../bin/scend.cjs"), "mcp"],
    env: { ...process.env, SCEND_TEST_PROFILE: profile },
    stderr: "ignore",
  });
  const timeout = setTimeout(() => {
    console.error("MCP startup timed out");
    client.close();
    process.exitCode = 1;
  }, 45000);
  try {
    await client.connect(transport);
    assert.deepEqual(
      (await client.listTools()).tools.map((t) => t.name).sort(),
      ["desktop_act", "desktop_observe", "resume", "session_status", "stop"],
    );
    const call = (name) => client.callTool({ name, arguments: {} });
    const get = async () =>
      JSON.parse((await call("session_status")).content[0].text);
    assert.deepEqual(await get(), {
      paused: false,
      pending: false,
      canAct: false,
      activity: [],
    });
    await call("stop");
    assert.equal((await get()).paused, true);
    assert.equal((await call("desktop_observe")).isError, true);
    console.log("MCP stdio handshake, tools, stop and denied capture passed");
  } finally {
    clearTimeout(timeout);
    await client.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
