// Optional, local stdio transport. No listener, credentials or background capture.
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const {
  StdioServerTransport,
} = require("@modelcontextprotocol/sdk/server/stdio.js");
const { PassThrough, Writable } = require("node:stream");
const { randomUUID } = require("node:crypto");
const { z } = require("zod");
const { validate } = require("./commands");

const coord = z.number().int().min(0).max(1000);
const input = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("click"), x: coord, y: coord }),
  z.strictObject({
    action: z.literal("type"),
    text: z.string().min(1).max(5000),
  }),
  z.strictObject({
    action: z.literal("scroll"),
    dy: z
      .number()
      .int()
      .min(-3000)
      .max(3000)
      .refine((n) => n !== 0),
  }),
  z.strictObject({
    action: z.literal("launch"),
    text: z.string().min(1).max(96),
  }),
]);
const text = (value) => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
});
const refused = (message) => ({ ...text({ message }), isError: true });

function createServer(desktop) {
  const server = new McpServer({
    name: "scend",
    version: require("../package.json").version,
  });
  let pending = false,
    paused = false,
    observation,
    timer,
    generation = 0;
  function clear() {
    clearTimeout(timer);
    observation = undefined;
  }
  function stop() {
    clear();
    generation++;
    paused = true;
    desktop.stop();
  }
  desktop.onStop(() => {
    clear();
    generation++;
    paused = true;
  });
  function register(name, description, inputSchema, run) {
    server.registerTool(
      name,
      { description, inputSchema },
      async (args, { signal }) => {
        if (pending) return refused("Another request is pending.");
        if (paused && name !== "resume")
          return refused("Stopped. Request resume first.");
        pending = true;
        signal.addEventListener("abort", stop, { once: true });
        try {
          signal.throwIfAborted();
          const result = await run(args);
          signal.throwIfAborted();
          if (paused) return refused("Stopped.");
          return result;
        } catch {
          stop();
          return refused(
            "Request stopped or declined. Check Scend before continuing. Never replay a previous action.",
          );
        } finally {
          signal.removeEventListener("abort", stop);
          pending = false;
        }
      },
    );
  }
  register(
    "desktop_observe",
    "Ask the user to share one image of the screen in use and foreground app. The observation expires in 30 seconds.",
    {},
    async () => {
      clear();
      const { image, app } = await desktop.observe();
      if (paused || !image?.startsWith("data:image/jpeg;base64,"))
        throw Error();
      observation = randomUUID();
      timer = setTimeout(stop, 30000);
      timer.unref();
      return {
        content: [
          ...text({ observation, app }).content,
          { type: "image", mimeType: "image/jpeg", data: image.split(",")[1] },
        ],
      };
    },
  );
  register(
    "desktop_act",
    "Request one reviewed Cua action for the latest observation. Click positions are 0–1000 relative to the screen in that image. Launch uses an installed display name. Observe again after acting.",
    { observation: z.string().uuid(), step: input },
    async (args) => {
      if (args.observation !== observation)
        return refused("Observe again first.");
      clear();
      const [step] = validate([args.step]);
      return text({ result: await desktop.act(step) });
    },
  );
  server.registerTool(
    "session_status",
    {
      description:
        "Only this MCP session's recent action types, durations and states.",
      inputSchema: {},
    },
    async () =>
      text({
        paused,
        pending,
        canAct: !!observation,
        activity: desktop.activity(),
      }),
  );
  server.registerTool(
    "stop",
    {
      description:
        "Cancel pending MCP work and invalidate the last observation.",
      inputSchema: {},
    },
    async () => {
      stop();
      return text({ paused: true });
    },
  );
  register(
    "resume",
    "Ask the user to resume. Never replays an action or restores a screenshot.",
    {},
    async () => {
      if (paused) {
        const before = generation;
        await desktop.resume();
        if (before === generation) paused = false;
      }
      return text({ paused: false, canAct: !!observation });
    },
  );
  server.server.onclose = () => {
    stop();
    desktop.close();
  };
  return server;
}
async function start(desktop) {
  const server = createServer(desktop);
  let stream = process.stdin,
    output = process.stdout;
  if (process.send) {
    stream = new PassThrough();
    output = new Writable({
      write(data, _encoding, next) {
        if (!process.connected) return next(Error("MCP disconnected"));
        process.send(data.toString("base64"), next);
      },
    });
    process.on("message", (data) => {
      if (typeof data === "string") stream.write(Buffer.from(data, "base64"));
    });
    process.once("disconnect", () => stream.end());
  }
  stream.once("end", () => server.close());
  await server.connect(new StdioServerTransport(stream, output));
  if (process.send) process.send("ready");
  return server;
}
module.exports = { createServer, start };
