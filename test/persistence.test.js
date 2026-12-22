const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const p = require("../app/persistence");
const { CustomGateway } = require("../app/vercel");
const { memoryCommand } = require("../app/session-memory");

const tmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-state-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test("the contract is written once and capped, and the todo can be rewritten", () => {
  const state = new p.TaskState("Draw a sun in Paint");
  assert.match(state.setPlan({ conditions: [] }), /at least one/);
  state.setPlan({
    conditions: [
      "A yellow circle",
      { text: "Rays around it" },
      ...Array.from({ length: 9 }, (_, i) => "extra " + i),
    ],
    todo: ["Open Paint", "Draw circle"],
  });
  assert.equal(state.contract.length, 6);
  state.setPlan({ conditions: ["a different goal"], todo: ["Draw rays"] });
  assert.equal(state.contract[0].text, "A yellow circle");
  assert.deepEqual(state.todo, ["Draw rays"]);
  assert.match(state.block(), /\[ \] A yellow circle[\s\S]*- Draw rays/);
});

test("three identical actions force a replan, and a second replan stops", () => {
  const state = new p.TaskState("x");
  assert.equal(state.repeat("a"), null);
  assert.equal(state.repeat("a"), null);
  assert.equal(state.repeat("a"), "replan");
  assert.equal(state.repeat("a"), null);
  assert.equal(state.repeat("b"), null);
  assert.equal(state.repeat("b"), null);
  assert.equal(state.repeat("b"), "stop");
});

test("a file check beats the judge, and a missing contract still gets checked", async (t) => {
  const dir = tmp(t);
  const file = path.join(dir, "report.csv");
  const state = new p.TaskState("Save report.csv");
  state.setPlan({ conditions: [{ text: "report.csv exists", file }] });
  let judged = 0;
  const judge = async () => (judged++, []);
  let result = await p.gate(state, { judge });
  assert.equal(result.ok, false);
  assert.equal(judged, 0);
  fs.writeFileSync(file, "a,b");
  result = await p.gate(state, { judge });
  assert.equal(result.ok, true);
  assert.equal(judged, 0, "no judge call when every check is deterministic");

  const bare = new p.TaskState("Open Notepad");
  result = await p.gate(bare, {
    judge: async (c) => c.map(() => ({ met: false, evidence: "not open" })),
  });
  assert.equal(result.ok, false);
  assert.match(result.critique, /not open/);
});

test("a review counts only when every condition has a verdict with evidence", () => {
  const read = (verdicts, n) =>
    p.readVerdicts("sure " + JSON.stringify({ verdicts }), n);
  const yes = { met: true, evidence: "rays visible" };
  const no = { met: false, evidence: "no rays" };
  assert.deepEqual(read([yes, no], 2), [yes, no]);
  assert.equal(read([yes], 2), null, "one verdict is missing");
  assert.equal(read([yes, { met: true, evidence: "" }], 2), null);
  assert.equal(read([{ met: "true", evidence: "x" }], 1), null);
  assert.equal(p.readVerdicts("nonsense", 1), null);
});

test("the store logs ahead, finds unknown outcomes and resumes only unfinished tasks", (t) => {
  const store = new p.TaskStore(tmp(t), { keep: 2 });
  const state = new p.TaskState("Send the report");
  state.setPlan({ conditions: ["Report sent"], todo: ["Open mail"] });
  store.begin(state);
  store.event(state.id, "action_intent", { tool: "click", key: "k1" });
  store.event(state.id, "action_done", { key: "k1" });
  store.event(state.id, "action_intent", { tool: "press_key", key: "k2" });
  state.status = "paused";
  store.save(state);
  assert.deepEqual(
    store.unknown(state.id).map((e) => e.tool),
    ["press_key"],
  );
  const found = store.resumable();
  assert.equal(found.goal, "Send the report");
  const request = p.resumeRequest(found, store.unknown(state.id));
  assert.match(request, /\[ \] Report sent/);
  assert.match(request, /result is unknown: press_key/);
  assert.match(request, /Re-check every condition/);
  assert.equal(store.resumable(Date.now() + 25 * 3600 * 1000), null);
  state.status = "done";
  store.save(state);
  assert.equal(store.resumable(), null);
  // Pruning keeps the newest two tasks.
  for (let i = 0; i < 3; i++) store.begin(new p.TaskState("t" + i));
  assert.ok(store.names().length <= 2);
  store.clear();
  assert.equal(store.names().length, 0);
});

test("the log holds no typed text or arguments", async (t) => {
  const dir = tmp(t);
  const store = new p.TaskStore(dir);
  const f = fixture(t, store, [
    call("plan", { conditions: ["Typed"] }),
    call("desktop", { steps: [{ action: "type", text: "hunter2-secret" }] }),
    text("Typed it."),
  ]);
  f.judge.push({ met: true, evidence: "text visible" });
  await f.client.ask("Type my note");
  for (const name of fs.readdirSync(dir))
    assert.doesNotMatch(
      fs.readFileSync(path.join(dir, name), "utf8"),
      /hunter2/,
    );
});

// A scripted gateway: main requests (with tools) pop `script`, reviewer
// requests (no tools) pop `judge`.
function call(name, args) {
  return {
    role: "assistant",
    tool_calls: [
      {
        id: "c" + Math.random(),
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  };
}
const text = (content) => ({ role: "assistant", content });
function fixture(t, store, script, options = {}) {
  const judge = [],
    seen = { main: 0, judge: 0 },
    done = [],
    errors = [],
    acts = [];
  const client = new CustomGateway(
    "k",
    {
      baseUrl: "http://127.0.0.1:8081/v1",
      model: "m",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,AA==",
      act: async (steps) => acts.push(steps),
      done: (message, answer, outcome) => done.push({ message, outcome }),
      error: (m) => errors.push(m),
      persist: { store, takeResume: () => null },
      ...options,
    },
    async (url, options) => {
      const body = JSON.parse(options.body);
      if (!body.tools) {
        seen.judge++;
        const next = judge.shift() ?? { met: false, evidence: "nothing" };
        const { progress, changed, ...v } = next;
        const reply = { verdicts: [v], progress, changed };
        return Response.json({
          choices: [{ message: { content: JSON.stringify(reply) } }],
        });
      }
      seen.main++;
      const next = script.shift();
      return Response.json({
        choices: [
          {
            finish_reason: next.tool_calls ? "tool_calls" : "stop",
            message: next,
          },
        ],
      });
    },
  );
  t.after(() => client.close());
  return { client, judge, seen, done, errors, acts };
}
const click = { steps: [{ action: "click", x: 500, y: 500 }] };
const clickAt = (x) => ({ steps: [{ action: "click", x, y: 500 }] });
// One reply with several tool calls.
const together = (...messages) => ({
  role: "assistant",
  tool_calls: messages.flatMap((m) => m.tool_calls),
});

test("a long task outlives one refused request, and the log keeps the reason", async (t) => {
  for (const refusals of [1, 9]) {
    const dir = tmp(t);
    const store = new p.TaskStore(dir);
    const f = fixture(t, store, [
      call("plan", { conditions: ["Paint is open"] }),
      call("desktop", click),
      text("Done."),
    ]);
    f.judge.push({ met: true, evidence: "Paint" });
    f.client.key = "sk-secret";
    const { request } = f.client;
    let tries = 0;
    f.client.request = (url, options) => {
      if (f.seen.main !== 1 || tries >= refusals) return request(url, options);
      tries++;
      return Response.json(
        {
          error: {
            message:
              'Can\'t read the call \'type\' for sk-secret in data:image/jpeg;base64,AA== at "Dear Ann": {"text":"private',
          },
        },
        { status: 400 },
      );
    };
    await f.client.ask("open Paint");
    const log = fs
      .readdirSync(dir)
      .filter((n) => n.endsWith(".jsonl"))
      .map((n) => fs.readFileSync(path.join(dir, n), "utf8"))
      .join("")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .filter((e) => e.type === "refused");
    assert.equal(log[0].status, 400);
    assert.equal(
      log[0].why,
      "Can't read the call [quoted] for [key] in [picture] at [quoted]: [quoted]",
    );
    if (refusals === 1) {
      assert.deepEqual(f.errors, []);
      assert.equal(f.acts.length, 1);
      assert.equal(f.done.length, 1);
    } else {
      // The same way again, then as a whole reply, then no more.
      assert.equal(tries, 3);
      assert.equal(log.length, 3);
      assert.equal(f.acts.length, 0);
      assert.match(f.errors[0], /returned 400/);
    }
  }
});

test("calls of one reply run in order until one needs a new look", async (t) => {
  for (const [pending, expected] of [
    [() => false, [100, 200, 300]],
    [(acts) => acts.length === 2, [100, 200]],
  ]) {
    const f = fixture(t, new p.TaskStore(tmp(t)), [
      together(
        call("plan", { conditions: ["Three boxes ticked"] }),
        ...[100, 200, 300].map((x) => call("desktop", clickAt(x))),
      ),
      text("Ticked."),
    ]);
    f.client.needsScreen = () => pending(f.acts);
    const { request } = f.client;
    let replies;
    f.client.request = async (url, options) => {
      const { messages } = JSON.parse(options.body);
      if (f.seen.main === 1)
        replies ??= messages.filter((m) => m.role === "tool");
      return request(url, options);
    };
    f.judge.push({ met: true, evidence: "three ticks" });
    await f.client.ask("Tick the three boxes");
    assert.deepEqual(f.errors, []);
    assert.deepEqual(
      f.acts.map((steps) => steps[0].x),
      expected,
    );
    assert.equal(f.seen.main, 2, "one reply did all of it");
    assert.equal(replies.length, 4, "every call gets its result");
    assert.equal(
      replies.filter((m) => /Not executed/.test(m.content)).length,
      3 - expected.length,
    );
  }
});

test("a held call stops the calls after it, and each action counts as a step", async (t) => {
  const f = fixture(t, new p.TaskStore(tmp(t)), [
    call("plan", { conditions: ["Drawn"] }),
    together(
      call("desktop", { steps: [drag] }),
      call("desktop", { steps: [press("escape")] }),
      call("desktop", clickAt(300)),
    ),
    text("Which colour?"),
  ]);
  f.client.needsScreen = () => false;
  await f.client.ask("Draw a line");
  assert.deepEqual(f.acts, [[drag]]);

  const g = fixture(t, new p.TaskStore(tmp(t)), [
    call("plan", { conditions: ["Clicked"] }),
    together(...[1, 2, 3, 4].map((x) => call("desktop", clickAt(x * 100)))),
  ]);
  g.client.needsScreen = () => false;
  g.client.stepLimit = 3;
  await g.client.ask("Click along the row");
  assert.equal(g.acts.length, 3);
  assert.match(g.errors[0], /Budget used up after 3 steps/);
});

test("a claimed finish that the reviewer rejects goes back to work, then passes", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const f = fixture(t, store, [
    call("plan", { conditions: ["A sun with rays"], todo: ["circle", "rays"] }),
    call("desktop", click),
    text("Drew a sun."),
    call("desktop", { steps: [{ action: "click", x: 600, y: 500 }] }),
    text("Added the rays."),
  ]);
  f.judge.push(
    { met: false, evidence: "only a circle, no rays" },
    { met: true, evidence: "rays visible around the circle" },
  );
  await f.client.ask("Draw a sun in Paint");
  assert.deepEqual(f.errors, []);
  assert.equal(f.acts.length, 2);
  assert.equal(f.seen.judge, 2);
  assert.equal(f.done.length, 1);
  assert.equal(f.done[0].message, "Added the rays.");
  assert.equal(store.resumable(), null, "a verified task is not resumable");
});

test("after the retry budget the task ends as not done and can be continued", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const f = fixture(t, store, [
    call("plan", { conditions: ["A sun with rays"] }),
    call("desktop", click),
    text("Done."),
    text("Done."),
    text("Done."),
  ]);
  await f.client.ask("Draw a sun in Paint");
  assert.equal(f.done.length, 1);
  assert.equal(f.done[0].outcome, "Not done");
  assert.match(f.done[0].message, /^Not done: A sun with rays/);
  assert.equal(f.seen.judge, 3);
  const found = store.resumable();
  assert.equal(found.status, "failed");
  assert.equal(found.goal, "Draw a sun in Paint");
});

test("a second action without a contract is sent back once, and a question skips the gate", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const f = fixture(t, store, [
    call("desktop", click),
    call("desktop", clickAt(600)),
    together(
      call("plan", { conditions: ["Dialog answered"] }),
      call("desktop", clickAt(600)),
    ),
    text("Which account should I use?"),
  ]);
  await f.client.ask("Sign me in");
  assert.equal(f.acts.length, 2);
  assert.equal(f.seen.judge, 0);
  assert.equal(f.done.length, 1);
  assert.equal(store.resumable().status, "awaiting_user");
});

test("one action needs no plan or review, several inputs in one call still do", async (t) => {
  const one = fixture(t, new p.TaskStore(tmp(t)), [
    call("desktop", click),
    text("Clicked."),
  ]);
  await one.client.ask("Click the button");
  assert.deepEqual(one.seen, { main: 2, judge: 0 });
  assert.deepEqual(one.done, [{ message: "Clicked.", outcome: undefined }]);

  const many = fixture(t, new p.TaskStore(tmp(t)), [
    call("desktop", {
      steps: [...clickAt(100).steps, { action: "type", text: "hello" }],
    }),
    text("Typed."),
  ]);
  many.judge.push({ met: true, evidence: "hello is visible" });
  await many.client.ask("Type hello in the box");
  assert.deepEqual(many.seen, { main: 2, judge: 1 });
  assert.equal(many.done[0].message, "Typed.");
});

test("a finish sent with the last action goes straight to the reviewer", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const script = () => [
    together(
      call("plan", { conditions: ["Box ticked"], finish: "Ticked the box." }),
      call("desktop", click),
    ),
    text("Ticked it now."),
  ];
  const f = fixture(t, store, script());
  const looked = [];
  f.client.observe = async (url) => (looked.push(url), "");
  f.judge.push({ met: true, evidence: "the box is ticked" });
  await f.client.ask("Tick the box");
  assert.deepEqual(f.errors, []);
  assert.deepEqual(f.seen, { main: 1, judge: 1 });
  assert.equal(looked.length, 2, "the input checks get the reviewed screen");
  assert.deepEqual(f.done, [
    { message: "Ticked the box.", outcome: undefined },
  ]);
  assert.equal(store.resumable(), null);
  assert.equal(f.client.history.at(-1).content, "Ticked the box.");

  // Not met: the model hears why, and keeps all its retries.
  const g = fixture(t, store, script());
  g.judge.push(
    { met: false, evidence: "still empty" },
    { met: true, evidence: "ticked" },
  );
  const { request } = g.client;
  let last;
  g.client.request = (url, options) => {
    const body = JSON.parse(options.body);
    if (body.tools) last = JSON.stringify(body.messages);
    return request(url, options);
  };
  await g.client.ask("Tick the box");
  assert.deepEqual(g.seen, { main: 2, judge: 2 });
  assert.match(last, /still empty/);
  assert.equal(g.done[0].message, "Ticked it now.");
});

test("a result Scend can check itself needs no reviewer request", async (t) => {
  const dir = tmp(t);
  const file = path.join(dir, "todo.txt");
  const f = fixture(t, new p.TaskStore(tmp(t)), [
    together(
      call("plan", {
        conditions: [{ text: "Saved", file, contains: "Buy stamps" }],
        finish: "Saved your note.",
      }),
      call("desktop", { steps: [press("primary+s")] }),
    ),
  ]);
  f.client.act = async () => fs.writeFileSync(file, "Buy stamps");
  await f.client.ask("Save the note");
  assert.deepEqual(f.errors, []);
  assert.deepEqual(f.seen, { main: 1, judge: 0 });
  assert.equal(f.done[0].message, "Saved your note.");
});

test("a finishing plan with no action left is the answer, not another request", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const act = together(
    call("plan", { conditions: ["Box ticked"] }),
    call("desktop", click),
  );
  const finish = (answer) =>
    together(call("plan", { conditions: ["Box ticked"], finish: answer }));
  const f = fixture(t, store, [act, finish("Ticked the box.")]);
  f.judge.push({ met: true, evidence: "the box is ticked" });
  await f.client.ask("Tick the box");
  assert.deepEqual(f.errors, []);
  assert.deepEqual(f.seen, { main: 2, judge: 1 });
  assert.deepEqual(f.done, [
    { message: "Ticked the box.", outcome: undefined },
  ]);

  // It is checked like any other answer.
  const g = fixture(t, store, [act, finish("Done."), text("Ticked it now.")]);
  g.judge.push(
    { met: false, evidence: "still empty" },
    { met: true, evidence: "ticked" },
  );
  await g.client.ask("Tick the box");
  assert.deepEqual(g.errors, []);
  assert.deepEqual(g.seen, { main: 3, judge: 2 });
  assert.equal(g.done[0].message, "Ticked it now.");

  // Before anything has run, it is only a plan.
  const h = fixture(t, store, [finish("Done."), act, text("Ticked it.")]);
  h.judge.push({ met: true, evidence: "ticked" });
  await h.client.ask("Tick the box");
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.seen, { main: 3, judge: 1 });
  assert.equal(h.done[0].message, "Ticked it.");
});

test("the development log counts local checks without what they say", async (t) => {
  const timing = require("../app/step-timing");
  const { file: log, write } = timing;
  const lines = [];
  timing.file = "timing.jsonl";
  timing.write = (_, line) => lines.push(line);
  t.after(() => Object.assign(timing, { file: log, write }));
  const file = path.join(tmp(t), "private-name.txt");
  fs.writeFileSync(file, "x");
  const f = fixture(t, new p.TaskStore(tmp(t)), [
    together(
      call("plan", {
        conditions: [{ text: "Private wording", file }, "Box ticked"],
        finish: "Ticked the box.",
      }),
      call("desktop", click),
    ),
    text("Ticked the box."),
  ]);
  f.judge.push({ met: true, evidence: "a" }, { met: true, evidence: "b" });
  await f.client.ask("Tick the box");
  const steps = lines.map((line) => JSON.parse(line));
  const counted = steps.find((s) => s.checks);
  // The file was there before the task, so it proves nothing yet.
  assert.deepEqual(counted.checks, { conditions: 2, local: 1, sure: 0 });
  assert.equal(counted.finish, "acting");
  assert.doesNotMatch(lines.join(""), /private/i);
});

test("an early finish waits when part of the reply did not run", async (t) => {
  const f = fixture(t, new p.TaskStore(tmp(t)), [
    together(
      call("plan", { conditions: ["Both ticked"], finish: "Ticked both." }),
      call("desktop", clickAt(100)),
      call("desktop", clickAt(200)),
    ),
    text("Which one next?"),
  ]);
  f.client.needsScreen = () => true;
  await f.client.ask("Tick both boxes");
  assert.equal(f.acts.length, 1);
  assert.deepEqual(f.seen, { main: 2, judge: 0 });

  // One call whose steps stopped halfway, say when a window opened.
  const g = fixture(t, new p.TaskStore(tmp(t)), [
    together(
      call("plan", { conditions: ["Typed"], finish: "Typed it." }),
      call("desktop", { steps: [...clickAt(1).steps, ...clickAt(2).steps] }),
    ),
    text("Which one next?"),
  ]);
  g.client.needsScreen = () => true;
  await g.client.ask("Type it");
  assert.deepEqual(g.seen, { main: 2, judge: 0 });
});

test("the same action repeated stops with no progress and keeps a snapshot", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const script = [call("plan", { conditions: ["Button works"] })];
  for (let i = 0; i < 12; i++) script.push(call("desktop", click));
  const f = fixture(t, store, script);
  await f.client.ask("Press the button");
  assert.equal(
    f.acts.length,
    2 + 2,
    "two runs of two allowed, third forces replan",
  );
  assert.match(f.errors[0], /^Stopped · No progress/);
  assert.equal(store.resumable().status, "failed");
});

test("continue is recognised and a resume seeds the contract", async (t) => {
  assert.equal(memoryCommand("continue"), "continue");
  const store = new p.TaskStore(tmp(t));
  const state = new p.TaskState("Draw a sun");
  state.setPlan({ conditions: ["A sun with rays"], todo: ["Draw rays"] });
  state.status = "paused";
  store.begin(state);
  const snapshot = store.resumable();
  const f = fixture(t, store, [text("Looks done.")]);
  f.client.persist.takeResume = () => snapshot;
  f.judge.push({ met: true, evidence: "rays" });
  // Nothing acted yet in this run, so a text answer is not gated; the seeded
  // contract is still in the state block the model sees.
  let body;
  const request = f.client.request;
  f.client.request = async (url, options) => {
    body = JSON.parse(options.body);
    return request(url, options);
  };
  await f.client.ask("Continue the unfinished task.");
  assert.match(JSON.stringify(body.messages), /\[ \] A sun with rays/);
  assert.match(JSON.stringify(body.messages), /Resumed: look at the screen/);
});

const drag = { action: "drag", x: 500, y: 300, toX: 500, toY: 200 };
const press = (text) => ({ action: "press", text });
test("Escape right after a drag is held once, because it can delete the shape", async (t) => {
  const state = new p.TaskState("Draw a sun");
  assert.equal(state.discards([press("escape")]), false);
  assert.equal(state.discards([drag, { action: "wait" }]), false);
  assert.equal(state.discards([press("escape")]), true);
  assert.equal(state.discards([press("escape")]), false, "sent again: it runs");
  assert.equal(state.discards([drag, press("esc")]), true);
  assert.equal(state.discards([drag]), false);
  assert.equal(
    state.discards([{ action: "click", x: 1, y: 1 }, press("escape")]),
    false,
    "a click elsewhere commits the shape",
  );
  assert.equal(state.discards([drag]), false);
  assert.equal(
    state.discards([
      {
        action: "cua",
        text: '{"tool":"press_key","arguments":{"key":"escape"}}',
      },
    ]),
    true,
  );

  // The run from 21 December: rays, Escape, then Done.
  const store = new p.TaskStore(tmp(t));
  const f = fixture(t, store, [
    call("plan", { conditions: ["A sun with rays"] }),
    call("desktop", { steps: [drag, drag] }),
    call("desktop", { steps: [press("escape")] }),
    text("Drew a sun."),
  ]);
  f.judge.push({ met: true, evidence: "12 rays" });
  await f.client.ask("Open Paint and draw a sun");
  assert.deepEqual(f.acts, [[drag, drag]]);
  assert.equal(f.done[0].message, "Drew a sun.");
});

test("a reviewer that fails leaves finished work alone", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const f = fixture(t, store, [
    call("plan", { conditions: ["A sun with rays"] }),
    call("desktop", click),
    text("Drew a sun."),
  ]);
  const { request } = f.client;
  let failed = 0;
  f.client.request = async (url, options) =>
    JSON.parse(options.body).tools
      ? request(url, options)
      : (failed++, new Response("", { status: 400 }));
  await f.client.ask("Draw a sun in Paint");
  assert.equal(failed, 2);
  assert.equal(f.acts.length, 1);
  assert.equal(f.done[0].outcome, "Check result");
  assert.match(f.done[0].message, /^Drew a sun\.\n\nScend couldn’t check/);
  assert.equal(store.resumable().status, "awaiting_user");
});

test("the reviewer and the log learn about keys that can remove work", (t) => {
  assert.equal(
    p.describe([drag, drag, press("primary+z"), press("a")]),
    "drag x2, press primary+z, press",
  );
  const store = new p.TaskStore(tmp(t));
  const state = new p.TaskState("x");
  store.begin(state);
  p.logIntent(store, state, [press("Escape"), press("a")], {
    tool: "press",
    read: false,
  });
  assert.deepEqual(store.unknown(state.id)[0].pressed, ["escape"]);
});

const rocket = {
  kind: "sketch",
  strokes: [{ shape: "circle", x: 50, y: 50, r: 9 }],
};
test("a drawing that finishes the request ends the task, with no second look", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const f = fixture(t, store, [
    call("annotate", { marks: [rocket], done: true, say: "Here it is." }),
    text("Never asked for."),
  ]);
  f.client.act = async ([step]) => {
    step.drawn = true;
    return "drawn";
  };
  await f.client.ask("draw a rocket");
  assert.deepEqual(f.errors, []);
  assert.deepEqual(f.done, [{ message: "Here it is.", outcome: undefined }]);
  assert.deepEqual(f.seen, { main: 1, judge: 0 });
  assert.equal(store.resumable(), null);
  assert.equal(f.client.history.at(-1).content, "Here it is.");
});

test("a mark that is missing goes back to the model, and to the reviewer", async (t) => {
  const f = fixture(t, new p.TaskStore(tmp(t)), [
    call("plan", { conditions: ["A rocket"] }),
    call("annotate", { marks: [rocket], done: true }),
    text("Drawn."),
  ]);
  f.client.act = async ([step]) => {
    step.drawn = false;
    return "not drawn";
  };
  f.judge.push({ met: true, evidence: "rocket visible" });
  await f.client.ask("draw a rocket");
  assert.deepEqual(f.seen, { main: 3, judge: 1 });
  assert.equal(f.done.length, 1);
});

test("a drawing after work in an app still gets the full check", async (t) => {
  const f = fixture(t, new p.TaskStore(tmp(t)), [
    call("plan", { conditions: ["Paint is open and labelled"] }),
    call("desktop", { steps: [{ action: "open", text: "notepad" }] }),
    call("annotate", { marks: [rocket], done: true }),
    text("Labelled."),
  ]);
  f.client.act = async ([step]) => {
    step.drawn = true;
    return "ok";
  };
  f.judge.push({ met: true, evidence: "both visible" });
  await f.client.ask("open notepad and draw on it");
  assert.deepEqual(f.seen, { main: 4, judge: 1 });
});

// A long task: the plan, then one different click per step.
const steps = (n, from = 0) =>
  Array.from({ length: n }, (_, i) =>
    call("desktop", {
      steps: [{ action: "click", x: 10 * (from + i + 1), y: 500 }],
    }),
  );
const long = { stepLimit: 3, maxSteps: 9, maxTokens: 4000000 };
const closer = (changed) => ({
  met: false,
  evidence: "partly there",
  progress: true,
  changed,
});

test("automatic goes on in rounds while there is progress, then finishes", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const sizes = [];
  const f = fixture(
    t,
    store,
    [call("plan", { conditions: ["A house"] }), ...steps(7), text("Done.")],
    long,
  );
  const send = f.client.request;
  f.client.request = (url, options) => {
    const body = JSON.parse(options.body);
    if (body.tools) sizes.push(body.messages.length);
    return send(url, options);
  };
  f.judge.push(closer("walls"), closer("a roof"), {
    met: true,
    evidence: "a house",
  });
  await f.client.ask("Draw a house");
  assert.deepEqual(f.errors, []);
  assert.equal(f.acts.length, 7);
  assert.equal(f.done[0].message, "Done.");
  assert.equal(f.seen.judge, 3, "two round checks and the final review");
  // Each round starts again from the request, not from the whole history.
  assert.ok(sizes[4] < sizes[3], sizes.join());
});

test("automatic stops when a round brings nothing, and can be continued", async (t) => {
  const store = new p.TaskStore(tmp(t));
  const f = fixture(
    t,
    store,
    [call("plan", { conditions: ["A house"] }), ...steps(9)],
    long,
  );
  f.judge.push(closer("walls"), {
    met: false,
    evidence: "still only walls",
    progress: false,
    changed: "",
  });
  await f.client.ask("Draw a house");
  assert.equal(f.acts.length, 6);
  assert.match(f.errors[0], /^Stopped · No progress\. The last 3 steps/);
  assert.match(f.errors[0], /unmet: A house/);
  assert.equal(store.resumable().goal, "Draw a house");
});

test("automatic stops at its total steps, its tokens, or without a clear check", async (t) => {
  const go = async (judge, options, reply) => {
    const f = fixture(
      t,
      new p.TaskStore(tmp(t)),
      [call("plan", { conditions: ["A house"] }), ...steps(20)],
      { ...long, ...options },
    );
    f.judge.push(...judge);
    if (reply) {
      const send = f.client.request;
      f.client.request = async (...args) => {
        const body = await (await send(...args)).json();
        return Response.json({ ...body, usage: reply });
      };
    }
    await f.client.ask("Draw a house");
    assert.match(f.errors[0], /^Stopped · Step limit/);
    return f;
  };
  const all = await go([closer("a"), closer("b"), closer("c")]);
  assert.equal(all.acts.length, 9, "never past the total");
  assert.equal(all.seen.judge, 2);
  // An unreadable check is tried twice, then nothing more is spent.
  const blind = await go([{ met: false, evidence: "x" }]);
  assert.equal(blind.acts.length, 3);
  assert.equal(blind.seen.judge, 2);
  // 1,000 tokens a reply: the plan and two clicks reach the cap.
  const costly = await go([], { maxTokens: 3000 }, { total_tokens: 1000 });
  assert.equal(costly.acts.length, 2);
  assert.equal(costly.seen.judge, 0);
  // A number chosen in Settings is a hard stop.
  const chosen = await go([], { maxSteps: undefined, maxTokens: undefined });
  assert.equal(chosen.acts.length, 3);
  assert.equal(chosen.seen.judge, 0);
});
