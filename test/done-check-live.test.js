const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { setImmediate: tick } = require("node:timers/promises");
const { Gemini } = require("../app/gemini");
const Live = require("../app/realtime");
const { Subscription } = require("../app/codex");
const { TaskStore } = require("../app/persistence");
const { defaults } = require("../app/providers");

const frame = "data:image/jpeg;base64,Ymx1ZQ==";
const steps = (x) => ({ steps: [{ action: "click", x, y: 500 }] });
const plan = { conditions: ["A sun with rays"], todo: ["circle", "rays"] };
const met = { verdicts: [{ met: true, evidence: "rays all around" }] };
const unmet = { verdicts: [{ met: false, evidence: "only a circle" }] };
const settle = async () => {
  for (let i = 0; i < 12; i++) await tick();
};

function shared(t, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-live-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new TaskStore(dir);
  const log = { acts: [], done: [], errors: [], store };
  const options = {
    preferences: "",
    arm() {},
    cancel() {},
    status() {},
    frame: async () => frame,
    act: async (s) => {
      log.acts.push(s);
      return "Executed";
    },
    done: (message, answer, outcome) => log.done.push({ message, outcome }),
    error: (m) => log.errors.push(m),
    persist: { store, takeResume: () => null },
    ...extra,
  };
  return { log, options };
}
class Socket extends EventEmitter {
  readyState = 0;
  sent = [];
  constructor(url) {
    super();
    this.url = url;
  }
  open() {
    this.readyState = 1;
    this.emit("open");
  }
  send(json) {
    this.sent.push(JSON.parse(json));
  }
  message(event) {
    this.emit("message", Buffer.from(JSON.stringify(event)));
  }
  close() {
    this.readyState = 3;
  }
}

// Each driver hides one provider's protocol behind the same four verbs.
async function gemini(t, extra) {
  const { log, options } = shared(t, extra);
  const sockets = [];
  class Tracked extends Socket {
    constructor(...args) {
      super(...args);
      sockets.push(this);
    }
  }
  const bot = new Gemini(
    "google-test",
    { ...options, provider: "gemini", model: defaults.gemini },
    Tracked,
  );
  t.after(() => bot.close());
  const ready = bot.voiceReady();
  const [ws] = sockets;
  ws.open();
  ws.message({ setupComplete: {} });
  await ready;
  let id = 0;
  return {
    bot,
    log,
    ws,
    setup: ws.sent[0].setup,
    ask: (text) => bot.ask(text),
    async call(name, args) {
      ws.message({
        toolCall: { functionCalls: [{ id: "c" + ++id, name, args }] },
      });
      await settle();
      return ws.sent.at(-1).toolResponse?.functionResponses.at(-1).response
        .output;
    },
    async say(text) {
      ws.message({
        serverContent: {
          outputTranscription: { text },
          turnComplete: true,
          interactionStatus: "COMPLETED",
        },
      });
      await settle();
    },
    reviews: () => sockets.length - 1,
    async verdict(result) {
      const judge = sockets.at(-1);
      if (!result) judge.emit("error", Error("down"));
      else {
        judge.open();
        assert.deepEqual(
          judge.sent[0].setup.tools[0].functionDeclarations.map((f) => f.name),
          ["verdict"],
        );
        judge.message({ setupComplete: {} });
        const { parts } = judge.sent[1].clientContent.turns[0];
        assert.equal(parts[0].inlineData.data, "Ymx1ZQ==");
        assert.match(parts[1].text, /A sun with rays/);
        judge.message({
          toolCall: {
            functionCalls: [{ id: "v", name: "verdict", args: result }],
          },
        });
      }
      assert.equal(judge.readyState, 3, "the review session closes");
      await settle();
    },
    lastText: () => JSON.stringify(ws.sent.at(-1)),
  };
}
async function realtime(t, extra) {
  const { log, options } = shared(t, extra);
  const bot = new Live("fake", options, Socket);
  t.after(() => bot.close());
  const { ws } = bot;
  ws.open();
  await settle();
  let id = 0;
  const respond = async (output) => {
    const { turn } = ws.sent.findLast((m) => m.type === "response.create")
      .response.metadata;
    ws.message({
      type: "response.done",
      response: {
        id: "r" + ++id,
        status: "completed",
        metadata: { turn },
        output,
      },
    });
    await settle();
  };
  const reviews = () =>
    ws.sent.filter((m) => m.response?.conversation === "none");
  return {
    bot,
    log,
    ws,
    setup: ws.sent[0].session,
    ask: (text) => bot.ask(text),
    async call(name, args) {
      await respond([
        {
          type: "function_call",
          call_id: "c" + ++id,
          name,
          arguments: JSON.stringify(args),
        },
      ]);
      return ws.sent.findLast((m) => m.item?.type === "function_call_output")
        .item.output;
    },
    say: (text) =>
      respond([{ type: "message", content: [{ type: "output_text", text }] }]),
    reviews: () => reviews().length,
    async verdict(result) {
      const request = reviews().at(-1);
      assert.match(JSON.stringify(request.response.input), /A sun with rays/);
      assert.deepEqual(request.response.tools, []);
      if (!result)
        ws.message({ type: "error", error: { event_id: request.event_id } });
      else
        ws.message({
          type: "response.done",
          response: {
            status: "completed",
            metadata: request.response.metadata,
            output: [
              {
                type: "message",
                content: [
                  { type: "output_text", text: JSON.stringify(result) },
                ],
              },
            ],
          },
        });
      await settle();
    },
    lastText: () => JSON.stringify(ws.sent.slice(-2)),
  };
}
async function chatgpt(t, extra) {
  const { log, options } = shared(t, extra);
  const sent = [];
  let threads = 0,
    turns = 0;
  class Server {
    account() {
      return true;
    }
    async request(method, p) {
      sent.push({ method, p });
      if (method === "model/list")
        return {
          data: [{ model: "mock", inputModalities: ["audio", "image"] }],
        };
      if (method === "thread/start")
        return { thread: { id: "thread" + ++threads } };
      if (method === "turn/start") return { turn: { id: "turn" + ++turns } };
    }
    send(message) {
      sent.push(message);
    }
    close() {}
  }
  const bot = new Subscription(null, options, Server);
  t.after(() => bot.close());
  await bot.ready;
  let id = 0;
  const main = () => ({ threadId: "thread1", turnId: bot.current?.id });
  const judge = () => ({
    threadId: bot.reviewing.threadId,
    turnId: bot.reviewing.turnId,
  });
  const finish = async (at, text) => {
    const { threadId, turnId } = at;
    const item = { type: "agentMessage", id: "m" + ++id, text };
    bot.server.onEvent({ method: "item/completed", params: { ...at, item } });
    bot.server.onEvent({
      method: "turn/completed",
      params: { threadId, turn: { id: turnId, status: "completed" } },
    });
    await settle();
  };
  return {
    bot,
    log,
    setup: sent.find((m) => m.method === "thread/start").p,
    ask: (text) => bot.ask(text),
    async call(name, args) {
      bot.server.onEvent({
        id: ++id,
        method: "item/tool/call",
        params: { ...main(), tool: name, arguments: args },
      });
      await settle();
      return sent.findLast((m) => m.result).result.contentItems[0].text;
    },
    say: (text) => finish(main(), text),
    reviews: () => threads - 1,
    async verdict(result) {
      const request = sent.findLast((m) => m.method === "turn/start").p;
      assert.match(JSON.stringify(request.input), /A sun with rays/);
      assert.equal(request.outputSchema.additionalProperties, false);
      if (result) await finish(judge(), JSON.stringify(result));
      else {
        bot.server.onEvent({
          method: "error",
          params: { ...judge(), error: { message: "down" } },
        });
        await settle();
      }
    },
    lastText: () => JSON.stringify(sent.at(-1)),
  };
}

for (const [name, connect] of Object.entries({ gemini, realtime, chatgpt })) {
  const run = async (t, extra) => {
    const c = await connect(t, extra);
    await c.ask("Draw a sun in Paint");
    await settle();
    return c;
  };
  test(
    name + ": a rejected finish goes back to work, then passes",
    async (t) => {
      const c = await run(t);
      assert.match(await c.call("plan", plan), /Contract saved/);
      assert.equal(c.log.acts.length, 0, "plan never acts");
      assert.match(
        await c.call("desktop", steps(100)),
        name === "realtime" ? /Executed/ : /\[ \] A sun with rays/,
      );
      await c.say("Drew a sun.");
      assert.equal(c.reviews(), 1);
      assert.deepEqual(c.log.done, [], "nothing is shown before the check");
      await c.verdict(unmet);
      assert.match(c.lastText(), /only a circle/);
      assert.match(c.lastText(), /do not undo, delete or redo/);
      await c.call("desktop", steps(200));
      await c.say("Added the rays.");
      await c.verdict(met);
      assert.deepEqual(c.log.errors, []);
      assert.equal(c.log.acts.length, 2);
      assert.deepEqual(c.log.done, [
        { message: "Added the rays.", outcome: "Finished" },
      ]);
      assert.equal(c.log.store.resumable(), null);
    },
  );
  test(name + ": three rejected finishes end as not done", async (t) => {
    const c = await run(t);
    await c.call("plan", plan);
    await c.call("desktop", steps(100));
    for (let i = 0; i < 3; i++) {
      await c.say("Done.");
      await c.verdict(unmet);
    }
    assert.equal(c.log.done.length, 1);
    assert.equal(c.log.done[0].outcome, "Not done");
    assert.equal(c.log.store.resumable().goal, "Draw a sun in Paint");
  });
  test(name + ": work in between earns another try, up to a cap", async (t) => {
    let result = "The screen changed.";
    const c = await run(t, {
      stepLimit: 60,
      act: async () => result,
    });
    await c.call("plan", plan);
    let x = 0;
    for (let i = 0; i < 6; i++) {
      await c.call("desktop", steps(++x));
      await c.say("Done.");
      await c.verdict(unmet);
      assert.deepEqual(c.log.done, [], "sent back " + (i + 1));
    }
    await c.call("desktop", steps(++x));
    await c.say("Done.");
    await c.verdict(unmet);
    assert.equal(c.log.done[0].outcome, "Not done");
    // Input that changed nothing earns nothing.
    result = "No visible change. Inspect the next image.";
    await c.ask("Draw a sun in Paint");
    await settle();
    await c.call("plan", plan);
    for (let i = 0; i < 3; i++) {
      await c.call("desktop", steps(++x));
      await c.say("Done.");
      await c.verdict(unmet);
    }
    assert.equal(c.log.done.length, 2);
    assert.equal(c.log.done[1].outcome, "Not done");
  });
  test(name + ": a position off the screen can be corrected", async (t) => {
    const c = await run(t);
    await c.call("plan", plan);
    const text = await c.call("desktop", steps(1450));
    assert.match(text, /nothing ran: Invalid position/);
    assert.match(text, /step 1, click, x 1450, y 500/);
    await c.call("desktop", steps(null));
    assert.equal(c.log.acts.length, 0);
    await c.call("desktop", steps(300));
    assert.equal(c.log.acts.length, 1);
    // Only failures in a row count.
    await c.call("desktop", steps(1450));
    await c.call("desktop", steps(1450));
    assert.deepEqual(c.log.errors, []);
    await c.call("desktop", steps(1450));
    assert.match(c.log.errors[0], /Invalid position/);
    assert.equal(c.log.acts.length, 1);
  });
  test(
    name + ": an unreachable reviewer never sends the model back",
    async (t) => {
      const c = await run(t);
      await c.call("plan", plan);
      await c.call("desktop", steps(100));
      await c.say("Drew a sun.");
      await c.verdict(null);
      assert.equal(c.reviews(), 2, "tried once more");
      await c.verdict(null);
      assert.deepEqual(c.log.errors, []);
      assert.equal(c.log.acts.length, 1);
      assert.equal(c.log.done[0].outcome, "Check result");
      assert.match(c.log.done[0].message, /couldn’t check/);
    },
  );
  test(
    name + ": plain answers and single actions are not reviewed",
    async (t) => {
      const c = await run(t);
      await c.say("It is blue.");
      assert.equal(c.log.done.length, 1);
      assert.equal(c.log.store.names().length, 0, "no trace of a question");
      await c.ask("Click it");
      await settle();
      await c.call("desktop", steps(100));
      await c.say("Clicked.");
      assert.equal(c.log.done.length, 2);
      assert.equal(c.reviews(), 0);
    },
  );
  test(name + ": a second action without a plan waits for one", async (t) => {
    const c = await run(t);
    await c.call("desktop", steps(100));
    assert.match(await c.call("desktop", steps(200)), /call plan with/);
    assert.equal(c.log.acts.length, 1);
  });
  test(name + ": the step limit ends as resumable", async (t) => {
    const c = await run(t, { stepLimit: 2 });
    await c.call("plan", plan);
    await c.call("desktop", steps(100));
    await c.call("desktop", steps(200));
    await c.call("desktop", steps(300));
    assert.equal(c.log.acts.length, 2);
    assert.match(c.log.errors[0], /Step limit. Budget used up after 2 steps/);
    const found = c.log.store.resumable();
    assert.equal(found.contract[0].text, "A sun with rays");
  });
  test(name + ": Stop during the check shows nothing", async (t) => {
    const c = await run(t);
    await c.call("plan", plan);
    await c.call("desktop", steps(100));
    await c.say("Drew a sun.");
    c.bot.interrupt();
    await settle();
    assert.deepEqual(c.log.done, []);
    assert.deepEqual(c.log.errors, []);
    assert.equal(c.log.store.resumable().status, "paused");
  });
  test(name + ": continue seeds the contract", async (t) => {
    const first = await run(t);
    await first.call("plan", plan);
    await first.call("desktop", steps(100));
    first.bot.interrupt();
    const snapshot = first.log.store.resumable();
    const c = await connect(t, {
      persist: { store: first.log.store, takeResume: () => snapshot },
    });
    await c.ask("Continue the unfinished task.");
    await settle();
    await c.say("It is all there.");
    assert.equal(c.reviews(), 1, "a resumed task is checked before Done");
    await c.verdict(met);
    assert.equal(c.log.done[0].message, "It is all there.");
  });
}
const round = (progress, changed) => ({
  verdicts: [{ met: false, evidence: "only a circle" }],
  progress,
  changed,
});
const auto = { stepLimit: 2, maxSteps: 5, maxTokens: 1000 };
async function working(t, extra) {
  const c = await chatgpt(t, { ...auto, ...extra });
  await c.ask("Draw a sun in Paint");
  await settle();
  await c.call("plan", plan);
  await c.call("desktop", steps(100));
  await c.call("desktop", steps(200));
  assert.equal(c.reviews(), 0);
  return c;
}

test("ChatGPT goes on in rounds while there is progress, up to the total", async (t) => {
  const c = await working(t);
  await c.call("desktop", steps(300));
  assert.equal(c.reviews(), 1, "a round is used up");
  assert.equal(c.log.acts.length, 2, "the next action waits for the check");
  // A second call in the meantime is answered, not run.
  await c.call("desktop", steps(350));
  assert.equal(c.log.acts.length, 2);
  await c.verdict(round(true, "a circle"));
  assert.equal(c.log.acts.length, 3);
  assert.match(c.lastText(), /Checkpoint after 2 steps/);
  await c.call("desktop", steps(400));
  await c.call("desktop", steps(500));
  await c.verdict(round(true, "two rays"));
  assert.equal(c.log.acts.length, 5);
  await c.call("desktop", steps(600));
  assert.equal(c.reviews(), 2, "the total needs no check");
  assert.equal(c.log.acts.length, 5);
  assert.match(c.log.errors[0], /Step limit. Budget used up after 5 steps/);
});

test("ChatGPT stops after a round without progress or a clear check", async (t) => {
  let c = await working(t);
  await c.call("desktop", steps(300));
  await c.verdict(round(false, ""));
  assert.equal(c.log.acts.length, 2);
  assert.match(c.log.errors[0], /No progress. The last 2 steps/);
  assert.equal(c.log.store.resumable().goal, "Draw a sun in Paint");
  c = await working(t);
  await c.call("desktop", steps(300));
  await c.verdict(null);
  await c.verdict(null);
  assert.equal(c.log.acts.length, 2);
  assert.match(c.log.errors[0], /Step limit/);
});

test("ChatGPT stops at the token cap, at a chosen limit and in a background window", async (t) => {
  for (const extra of [
    { tokens: 1000 },
    { maxSteps: undefined, maxTokens: undefined },
    { bound: true },
  ]) {
    const c = await working(t, extra);
    if (extra.tokens)
      c.bot.server.onEvent({
        method: "thread/tokenUsage/updated",
        params: {
          threadId: "thread1",
          turnId: c.bot.current.id,
          tokenUsage: { last: { totalTokens: 1000 } },
        },
      });
    await settle();
    await c.call("desktop", steps(300));
    assert.equal(c.reviews(), 0);
    assert.equal(c.log.acts.length, 2);
    assert.match(c.log.errors[0], /Step limit/);
  }
});

test("Stop during ChatGPT's round check runs nothing", async (t) => {
  const c = await working(t);
  await c.call("desktop", steps(300));
  c.bot.interrupt();
  await settle();
  assert.equal(c.reviews(), 1);
  assert.equal(c.log.acts.length, 2);
  assert.deepEqual(c.log.errors, []);
  assert.equal(c.log.store.resumable().status, "paused");
});

test("Gemini Live and Realtime keep one round", async (t) => {
  for (const connect of [gemini, realtime]) {
    const c = await connect(t, auto);
    await c.ask("Draw a sun in Paint");
    await settle();
    await c.call("plan", plan);
    for (const x of [100, 200, 300]) await c.call("desktop", steps(x));
    assert.equal(c.log.acts.length, 2);
    assert.match(c.log.errors[0], /Step limit/);
  }
});

test("a background window is never judged from its placeholder image", async (t) => {
  for (const connect of [gemini, realtime, chatgpt]) {
    const c = await connect(t, { bound: true });
    await c.ask("Fill in the form");
    await settle();
    await c.call("plan", plan);
    await c.call("desktop", steps(100));
    await c.say("Filled in.");
    assert.equal(c.reviews(), 0);
    assert.equal(c.log.done[0].outcome, "Check result");
  }
});
test("Gemini survives speech during the check's capture and answers late calls", async (t) => {
  let release;
  const c = await gemini(t);
  await c.ask("Draw a sun");
  await c.call("plan", plan);
  await c.call("desktop", steps(100));
  c.bot.screen.frame = () => new Promise((resolve) => (release = resolve));
  await c.say("Drew a sun.");
  c.bot.barge();
  release("");
  await settle();
  assert.deepEqual(c.log.errors, []);
  assert.equal(c.bot.closed, undefined);

  c.bot.screen.frame = async () => frame;
  await c.ask("Draw a sun");
  await c.call("plan", plan);
  await c.call("desktop", steps(100));
  await c.say("Drew a sun.");
  await c.call("desktop", steps(300));
  await c.verdict(met);
  assert.equal(c.log.acts.length, 2, "a call during the check never runs");
  assert.match(c.lastText(), /Not executed/);
  assert.equal(c.log.done.at(-1).message, "Drew a sun.");
});
test("Gemini calls sent together cannot pass the step limit", async (t) => {
  const { bot, log, ws } = await gemini(t, { stepLimit: 2 });
  await bot.ask("Draw a sun");
  const call = (id, x) => ({ id, name: "desktop", args: steps(x) });
  ws.message({
    toolCall: { functionCalls: [{ id: "p", name: "plan", args: plan }] },
  });
  await settle();
  ws.message({ toolCall: { functionCalls: [call("a", 100)] } });
  await settle();
  ws.message({ toolCall: { functionCalls: [call("b", 200), call("c", 300)] } });
  await settle();
  assert.equal(log.acts.length, 1);
  assert.match(JSON.stringify(ws.sent.at(-1)), /Actions left in this task: 1/);
  assert.deepEqual(log.errors, []);
});
test("a chosen context window reaches each connection", async (t) => {
  const window = { contextWindow: 64000 };
  const g = await gemini(t, window);
  assert.deepEqual(g.setup.contextWindowCompression, {
    triggerTokens: 64000,
    slidingWindow: {},
  });
  const r = await realtime(t, window);
  assert.equal(r.setup.truncation.token_limits.post_instructions, 64000);
  const c = await chatgpt(t, window);
  assert.equal(c.setup.config.model_context_window, 64000);
  for (const connect of [gemini, realtime, chatgpt]) {
    const { setup } = await connect(t);
    assert.equal(
      setup.truncation ?? setup.config?.model_context_window,
      undefined,
    );
  }
});

test("Realtime skips the calls planned after a held one", async (t) => {
  const { bot, log, ws } = await realtime(t);
  await bot.ask("Draw a line");
  await settle();
  const drag = { action: "drag", x: 1, y: 1, toX: 9, toY: 9 };
  const call = (id, step) => ({
    type: "function_call",
    call_id: id,
    name: "desktop",
    arguments: JSON.stringify({ steps: [step] }),
  });
  const { turn } = ws.sent.at(-1).response.metadata;
  ws.message({
    type: "response.done",
    response: {
      status: "completed",
      metadata: { turn },
      output: [
        { ...call("p", drag), name: "plan", arguments: JSON.stringify(plan) },
        call("a", drag),
        call("b", { action: "press", text: "escape" }),
        call("c", { action: "click", x: 5, y: 5 }),
      ],
    },
  });
  await settle();
  assert.deepEqual(log.errors, []);
  assert.deepEqual(log.acts, [[drag]]);
  const outputs = ws.sent
    .filter((m) => m.item?.type === "function_call_output")
    .map((m) => m.item.output);
  assert.equal(outputs.length, 4);
  assert.match(outputs[2], /Escape right after a drag/);
  assert.match(outputs[3], /^Not executed/);
});
test("Gemini answers a plan sent together with a rejected destination", async (t) => {
  const { bot, log, ws } = await gemini(t);
  await bot.ask("Open the site");
  const visit = { steps: [{ action: "visit", text: "http://127.0.0.1" }] };
  ws.message({
    toolCall: {
      functionCalls: [
        { id: "p", name: "plan", args: plan },
        { id: "v", name: "desktop", args: visit },
      ],
    },
  });
  await settle();
  assert.deepEqual(log.errors, []);
  assert.deepEqual(
    ws.sent.at(-1).toolResponse.functionResponses.map((r) => r.id),
    ["p", "v"],
  );
});
