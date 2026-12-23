const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const p = require("../app/persistence");
const { TaskRun } = require("../app/task-run");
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
  assert.match(f.done[0].message, /^Couldn’t confirm: A sun with rays\./);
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

test("reviewers accept a moving counter and don't ask for a screen they can't see", async () => {
  const state = new p.TaskState("Play all 40 rounds");
  let round = "";
  await p.checkpoint(state, async (request) => {
    round = request.system;
    return "";
  });
  assert.match(round, /A counter, round, page or list that has moved on/);
  for (const system of [round, p.judgeSystem]) {
    assert.match(system, /A screen that is not shown is never a reason/);
    assert.match(system, /closed or removed, it is met when a recorded step/);
  }
});

test("an unmet condition's own full stop isn't doubled", () => {
  const state = new p.TaskState("Close Chrome");
  state.setPlan({ conditions: ["Chrome is closed."] });
  assert.equal(
    p.notDone(state),
    "Couldn’t confirm: Chrome is closed. Say continue to keep going.",
  );
  assert.match(p.budget(state), /unmet: Chrome is closed\. Say continue/);
});

test("several unmet conditions are a list, without doubled marks", () => {
  const state = new p.TaskState("Send the meme");
  state.setPlan({
    conditions: ["A meme is downloaded.", "The meme is sent to Robin."],
  });
  assert.equal(
    p.notDone(state),
    "Couldn’t confirm:\n- A meme is downloaded\n- The meme is sent to Robin\n\nSay continue to keep going.",
  );
  assert.match(
    p.budget(state),
    /unmet: A meme is downloaded; The meme is sent to Robin\. Say continue/,
  );
});

test("the reviewer hears about early steps, and never about waiting", () => {
  const state = new p.TaskState("Send the meme");
  state.note('type (typed "meme.png")', "");
  for (let i = 0; i < 30; i++) {
    state.note("click", "");
    state.note("wait", "");
    state.note("wait x2", "");
  }
  const prompt = p.judgePrompt(state, "Sent.");
  assert.match(prompt, /1\. type \(typed "meme\.png"\)/);
  assert.doesNotMatch(prompt, /wait/);
  for (let i = 0; i < 60; i++) state.note("click", "");
  assert.equal(state.ledger.length, 40);
});

test("a check between rounds still hears only the latest steps", async () => {
  const state = new p.TaskState("Play");
  for (let i = 0; i < 30; i++) state.note("step" + i, "");
  let prompt;
  await p.checkpoint(state, async (q) => ((prompt = q.prompt), ""));
  assert.match(prompt, /step16; .*step29/);
  assert.doesNotMatch(prompt, /step15/);
});

test("a finished earlier step and a message with one check mark can be met", () => {
  assert.match(p.judgeSystem, /with one check mark, is sent and delivered/);
  assert.match(p.judgeSystem, /Without such a result, .* it is unmet/);
  const plan = p.planTool.description;
  assert.match(plan, /Cover every part of the request/);
  assert.match(plan, /a message is sent, not delivered or read/);
  assert.match(plan, /you are Scend: name Scend/);
});

test("the reviewer learns what was typed, and the log doesn't", (t) => {
  const native = (tool, args) => ({
    action: "cua",
    text: JSON.stringify({ tool, arguments: args }),
  });
  const typed = [
    { action: "type", text: "Robin" },
    native("type_text", { text: "at\nnine" }),
    native("run_steps", {
      steps: [{ tool: "set_value", args: { value: "blue" } }, null],
    }),
  ];
  assert.equal(p.typedIn(typed), ' (typed "Robin | at\\nnine | blue")');
  assert.equal(p.typedIn([{ action: "cua", text: "{" }, drag]), "");
  const dir = tmp(t);
  const run = new TaskRun({ persist: { store: new p.TaskStore(dir) } }, "Send");
  run.intent([typed[0]], "");
  assert.match(p.judgePrompt(run.state, "Sent."), /1\. type \(typed "Robin"\)/);
  run.store.save(run.state);
  for (const file of fs.readdirSync(dir))
    assert.doesNotMatch(
      fs.readFileSync(path.join(dir, file), "utf8"),
      /Robin/,
      file,
    );
});

test("nothing is sent a second time for a check or a continue", () => {
  assert.match(p.judgeSystem, /a confirmation from the app in the image/);
  assert.match(
    p.sendBack({ critique: "- x: y" }),
    /Never send, submit, post, pay or order anything a second time/,
  );
  assert.match(
    p.resumeRequest({ goal: "Send it", status: "failed" }),
    /If it may have, ask the person instead of doing it again/,
  );
  // What the last check saw helps to tell what already went out.
  assert.match(
    p.resumeRequest({
      goal: "Send it",
      status: "failed",
      contract: [
        { text: "It is sent", met: false, evidence: "one check mark" },
      ],
    }),
    /\[ \] It is sent \(last check: one check mark\)/,
  );
});
