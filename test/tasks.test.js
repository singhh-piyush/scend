const test = require("node:test");
const assert = require("node:assert/strict");
const {
  Journal,
  Recovery,
  revise,
  preview,
  beforeInput,
  sameForeground,
  waitForIdle,
} = require("../app/tasks");
const { Guard } = require("../app/controls/guard");
const { launch, nativeStep } = require("../app/cua-actions");
const { readMessage } = require("../app/chat-stream");
const sleep = async () => {};
const signal = new AbortController().signal;
const idle = {
  sample: () => ({ x: 12, y: 27 }),
  signal,
  check() {},
  notify() {},
  sleep,
  sent: [],
};
test("no pointer movement: an approval popup or temporary null foreground must resolve to the original window", async () => {
  for (const initial of [null, 12n]) {
    let view = initial;
    const ok = await sameForeground(
      () => view,
      20n,
      signal,
      async () => {
        view = 20n;
      },
    );
    assert.equal(ok, true);
    assert.equal(
      await sameForeground(() => initial, 20n, signal, sleep),
      false,
    );
  }
});
test("focus changes without mouse movement: discard old click and dispatch only from a new observation", async () => {
  let hwnd = 1n,
    frame = "A";
  const guard = new Guard({
    active: () => hwnd,
    bounds: () => null,
    access: { close() {} },
    read: async () => frame,
    patchMatches: (a, b) => a === b,
    approve: async () => true,
    delay: sleep,
  });
  const recovery = new Recovery();
  const clicks = [];
  const cua = {
    connect: sleep,
    cursor: sleep,
    call: async (name, args) => {
      if (name === "get_screen_size") return { width: 1000, height: 1000 };
      clicks.push(args);
    },
  };
  const check = async () => {};
  const send = async (step) => {
    const proposal = await guard.before(step, check, { checkAtDispatch: true });
    await nativeStep(
      cua,
      step,
      {},
      { width: 1000, height: 1000 },
      signal,
      () => guard.recheck(proposal, step, { check }),
      proposal.item,
    );
  };
  await guard.observe(frame);
  hwnd = 2n;
  const feedback = await send({ action: "click", x: 100, y: 100 }).catch((e) =>
    recovery.replan(e, idle),
  );
  assert.match(feedback, /Inspect the new screen/);
  assert.deepEqual(clicks, []);
  frame = "B";
  await guard.observe(frame);
  await send({ action: "click", x: 200, y: 300 });
  assert.equal(clicks.length, 1);
});
test("an adjacent animation can change the preview but not the verified button", async () => {
  let same = true,
    approved = 0;
  const guard = new Guard({
    access: { close() {}, run: async () => same },
    read: async () => "animated",
    delay: sleep,
    approve: async () => {
      approved++;
      return false;
    },
    patchMatches: (a, b, step, area) => area?.width === 0.08,
  });
  const item = {
    role: "button",
    x: 140,
    y: 125,
    w: 80,
    h: 50,
    left: 100,
    top: 100,
    target: {},
  };
  const proposal = { item, target: item.target, frame: "initial" };
  const step = { action: "click", x: 140, y: 125 };
  await guard.recheck(proposal, step, { check: sleep });
  assert.equal(approved, 0);
  same = false;
  await assert.rejects(guard.recheck(proposal, step, { check: sleep }), {
    beforeInput: true,
  });
});
test("unidentified replacement requests a new screen and never reuses prior approval", async () => {
  const guard = new Guard({
    access: { close() {} },
    read: async () => "different",
    patchMatches: () => false,
    delay: sleep,
    approve: assert.fail,
  });
  await assert.rejects(
    guard.recheck(
      { frame: "prior" },
      { action: "click", x: 250, y: 200 },
      { check: sleep },
    ),
    { beforeInput: true },
  );
});
test("after a partial batch, protect the first click and never resend the second from stale coordinates", async () => {
  const recovery = new Recovery();
  const first = { action: "click", x: 100, y: 200 };
  recovery.protect([first]);
  let samples = 0;
  const feedback = await recovery.replan(beforeInput("moved"), {
    ...idle,
    sent: ["click"],
    sample: () => ({ x: ++samples < 4 ? 0 : 100, y: 12 }),
  });
  assert.match(feedback, /Already dispatched: click/);
  assert.ok(samples >= 10);
  assert.throws(
    () => recovery.assertFresh({ ...first, x: 101 }),
    /already sent/,
  );
  recovery.assertFresh({ ...first, x: 300 });
  // Holds go back to the model; only several in a row with nothing sent stop.
  for (let i = 0; i < 3; i++)
    await recovery.replan(beforeInput("repaint"), idle);
  await assert.rejects(
    recovery.replan(beforeInput("repaint"), idle),
    /still changing/,
  );
});
test("a window that settles later never stops the task: input in between resets the count", async () => {
  const recovery = new Recovery();
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < 4; i++)
      await recovery.replan(
        beforeInput("Paused · The target changed on screen."),
        idle,
      );
    recovery.progressed();
  }
  const look = Object.assign(
    beforeInput("Paused · The target changed on screen."),
    { look: true },
  );
  assert.match(await recovery.replan(look, idle), /after it settled/);
  // A click Windows refused before it was sent may be sent again.
  const refused = Object.assign(
    beforeInput(
      "Paused · Windows could not activate the target. No click was sent.",
    ),
    { refused: true },
  );
  recovery.progressed();
  assert.match(
    await recovery.replan(refused, idle),
    /^Not sent: .*send it again/,
  );
});
test("a blocked repeat goes back to the model, twice in a row is no progress, and only repeated no progress stops", () => {
  const r = new Recovery();
  const click = { action: "click", x: 100, y: 200 };
  const enter = { action: "press", text: "Enter" };
  assert.match(
    r.blocked(click),
    /^Not sent: the click at 100,200 was already sent/,
  );
  assert.match(r.blocked(click), /^No progress: the click at 100,200/);
  // Something else went out in a later call: the count starts again.
  r.progressed();
  assert.match(r.blocked(click), /^Not sent/);
  assert.match(r.blocked(enter), /^Not sent: the Enter key/);
  assert.match(r.blocked(enter), /^No progress/);
  assert.throws(() => r.blocked(enter), /^Error: Stopped · No progress/);
  assert.match(
    r.blocked({ action: "cua", text: JSON.stringify({ tool: "click" }) }),
    /the click call/,
  );
});
test("the blocked step travels with the error", () => {
  const r = new Recovery();
  const step = { action: "type", text: "hello" };
  r.protect([step]);
  assert.throws(
    () => r.assertFresh(step),
    (e) => e.code === "ALREADY_SENT" && e.step === step,
  );
});
test("recovery never retries uncertain dispatch, cancellation, input takeover or endless movement", async () => {
  const r = new Recovery();
  await assert.rejects(
    r.replan(beforeInput("uncertain"), { ...idle, dispatched: true }),
  );
  await assert.rejects(r.replan(Error("Action cancelled"), idle));
  await assert.rejects(
    waitForIdle({
      ...idle,
      check() {
        throw Error("typing");
      },
    }),
    /typing/,
  );
  await assert.rejects(waitForIdle({ ...idle, signal: AbortSignal.abort() }));
  let x = 0;
  assert.equal(
    await waitForIdle({ ...idle, sample: () => ({ x: (x += 5), y: 1 }) }),
    false,
  );
});
test("only confirmed unique catalog matches launch, with the original native object", async () => {
  const app = { name: "Adobe Photoshop 2026", launch_path: "native-id" };
  const apps = [
    app,
    { name: "WhatsApp" },
    { name: "Notepad++" },
    { name: "Uninstall Demo" },
  ];
  const calls = [];
  const cua = {
    apps: async () => apps,
    launch: async (a) => calls.push(a),
    call: assert.fail,
  };
  const run = (text, check = assert.fail) =>
    launch(cua, text, signal, false, null, check);
  await run("photoshop", (name) => assert.equal(name, app.name));
  await run("Whats app", (name) => assert.equal(name, "WhatsApp"));
  await assert.rejects(run("notepad"), /No exact/);
  await assert.rejects(run("uninstall demo 2"), /No exact/);
  await assert.rejects(
    run("photoshop", () => {
      throw Error("Cancelled");
    }),
    /Cancelled/,
  );
  apps.push({ name: "Photoshop 2024" });
  await assert.rejects(run("photoshop"), /Multiple/);
  assert.deepEqual(calls, apps.slice(0, 2));
});
test("history is bounded and redacted, revisions preserve pending instructions without action arguments", () => {
  const j = new Journal();
  for (let i = 0; i < 55; i++) j.start("chatgpt");
  const step = { action: "type", text: "private data" };
  j.step(step).state = "Dispatching";
  j.usage({ cost: 0.013, total_tokens: 101 });
  j.usage({ totalTokens: 2, cost: "n/a" });
  j.end("Revised");
  assert.equal(j.entries.length, 50);
  const latest = j.entries[0];
  assert.equal(latest.tokens, 103);
  assert.equal(latest.usd, 0.013);
  assert.equal(latest.steps[0].state, "Unconfirmed");
  assert.equal(j.entries[1].usd, null);
  assert.doesNotMatch(JSON.stringify(j.entries), /private data/);
  const revised = revise("Draft a reply", "In French", latest.steps);
  assert.match(revised, /Draft a reply/);
  assert.match(revised, /In French/);
  assert.doesNotMatch(revised, /private data/);
  assert.doesNotMatch(
    preview([
      step,
      {
        action: "cua",
        text: JSON.stringify({
          tool: "click",
          arguments: { value: "private data" },
        }),
      },
    ]),
    /private data/,
  );
});
test("usage from both JSON and streamed replies remains separate from text", async () => {
  const journal = new Journal();
  journal.start("openrouter");
  const cb = (data) => journal.usage(data);
  await readMessage(
    Response.json({
      choices: [{ message: { content: "hi" } }],
      usage: { total_tokens: 12, cost: 0.05 },
    }),
    signal,
    null,
    "router",
    cb,
  );
  const data = {
    choices: [{ delta: { content: "ok" }, finish_reason: "stop" }],
    usage: { total_tokens: 8, cost: 0.02 },
  };
  const reply = await readMessage(
    new Response("data: " + JSON.stringify(data) + "\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    }),
    signal,
    null,
    "router",
    cb,
  );
  assert.equal(reply.content, "ok");
  assert.equal(journal.active.tokens, 20);
  assert.equal(journal.active.usd, 0.07);
});

test("correction context expires and cannot attach to unrelated requests", () => {
  const { voiceRevision } = require("../app/tasks");
  let now = 0;
  const make = () => voiceRevision("old goal", [], () => now);
  const update = make(),
    other = make(),
    expired = make();
  assert.match(update("Actually, the second one"), /old goal/);
  assert.equal(update("Non, annule"), "Non, annule");
  assert.equal(other("Open notes"), "Open notes");
  assert.equal(other("Non, annule"), "Non, annule");
  now = 30001;
  assert.equal(expired("Non, annule"), "Non, annule");
});

test("compact reads only reuse a complete reviewed snapshot for this window and request", async () => {
  const { modelTool } = require("../app/cua-actions");
  const tool = "get_window_state",
    seen = [];
  let truncated = false;
  const cua = {
    connect: async () =>
      new Map([[tool, { inputSchema: { properties: { since: {} } } }]]),
    call: async (_, args) => {
      seen.push(args.since);
      return {
        pid: args.pid,
        window_id: args.window_id,
        snapshot_id: "s" + seen.length,
        tree_markdown: "contents",
        truncated,
      };
    },
  };
  const read = (extra = {}, s = signal) =>
    modelTool(
      cua,
      {
        text: JSON.stringify({
          tool,
          arguments: {
            pid: 1,
            window_id: 2,
            include_screenshot: false,
            ...extra,
          },
        }),
      },
      s,
      async (preview) =>
        assert.equal(preview.includes('"since"'), [1, 3].includes(seen.length)),
    );
  await read();
  await read();
  await read({ window_id: 3 });
  await read();
  await read({}, new AbortController().signal);
  await read({ full_output: true });
  truncated = true;
  await read();
  await read();
  assert.deepEqual(seen, [
    undefined,
    "s1",
    undefined,
    "s2",
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});
test("only a precise driver refusal proves that a stale click did not run", async () => {
  const { Cua } = require("../app/cua");
  const c = new Cua(".");
  c.tools = new Map(
    ["click", "double_click"].map((n) => [n, { inputSchema: {} }]),
  );
  const msg =
    "click refused: the window's tree changed since ui_tree_revision 11 (now 22). Read it again with get_window_state (since: <snapshot_id>) and plan the action from that read.";
  let text = msg;
  c.client = {
    callTool: async () => ({
      isError: true,
      content: [{ type: "text", text }],
    }),
  };
  await assert.rejects(c.request("click", {}), { code: "CUA_NO_MOUSE_INPUT" });
  await assert.rejects(
    c.request("double_click", {}),
    (e) => e.code !== "CUA_NO_MOUSE_INPUT",
  );
  text = msg + " It may have been sent.";
  await assert.rejects(
    c.request("click", {}),
    (e) => e.code !== "CUA_NO_MOUSE_INPUT",
  );
});
test("catalogs exclude malformed, batch, text-only and tool-less entries", () => {
  const { codexModels, routerModels } = require("../app/providers");
  const data = {
    id: "live-one",
    architecture: {
      input_modalities: ["image", "audio"],
      output_modalities: ["text"],
    },
    supported_parameters: ["tools"],
  };
  assert.deepEqual(
    routerModels([
      null,
      data,
      { ...data, id: "offline-batch" },
      { ...data, supported_parameters: "tools" },
      {
        ...data,
        architecture: {
          input_modalities: ["image"],
          output_modalities: ["image"],
        },
      },
      { ...data, architecture: { input_modalities: ["text"] } },
    ]),
    [{ id: "live-one", audio: true, levels: [] }],
  );
  assert.deepEqual(
    codexModels([
      { model: "test", inputModalities: "image" },
      { model: "good", inputModalities: ["image"], serviceTiers: "invalid" },
    ]).map((m) => m.id),
    ["good"],
  );
});

test("idle re-observation accelerates a stable desktop and backs off on focus changes", async () => {
  for (const moved of [false, true]) {
    let elapsed = 0;
    assert.equal(
      await waitForIdle({
        ...idle,
        active: () => (moved && elapsed >= 80 ? 2 : 1),
        sleep: async (ms) => {
          elapsed += ms;
        },
      }),
      true,
    );
    assert.equal(elapsed, moved ? 830 : 120);
  }
  assert.equal(await waitForIdle({ ...idle, active: () => null }), false);
  const abort = new AbortController();
  await assert.rejects(
    waitForIdle({
      ...idle,
      signal: abort.signal,
      sample: () => {
        abort.abort();
        return { x: 0, y: 0 };
      },
    }),
    { name: "AbortError" },
  );
});
test("partial native actions cannot be replayed by changing checks or key order", () => {
  const r = new Recovery();
  const batch = (steps) => ({
    action: "cua",
    text: JSON.stringify({
      tool: "run_steps",
      arguments: { pid: 2, window_id: 6, steps },
    }),
  });
  const sent = { tool: "click", args: { role: "button", name: "Save" } };
  const uncertain = { tool: "type_text", args: { text: "test" } };
  const next = { tool: "click", args: { name: "Next" } };
  r.partial(batch([sent, uncertain, next]), { sent: 1 });
  assert.throws(
    () =>
      r.assertFresh(
        batch([
          {
            tool: "click",
            args: { name: "Save", role: "button" },
            expect: [{ name: "different" }],
          },
        ]),
      ),
    { code: "ALREADY_SENT" },
  );
  assert.throws(() => r.assertFresh(batch([uncertain])), {
    code: "ALREADY_SENT",
  });
  r.assertFresh(batch([next]));
});
test("timings close on cancellation, without leaking content across requests", () => {
  const j = new Journal();
  const task = j.start("mock");
  const entry = j.step({ action: "type", text: "private" });
  j.dispatch(entry);
  j.end("Interrupted");
  assert.equal(entry.state, "Unconfirmed");
  assert.ok(task.firstDispatch >= 0 && entry.duration >= entry.checkMs);
  const fresh = j.start("mock");
  j.dispatch(entry);
  assert.equal(fresh.firstDispatch, undefined);
  assert.doesNotMatch(JSON.stringify(j.entries), /private/);
});
test("spoken corrections are single-use, explicit and never revive a cancelled goal", () => {
  const next = () =>
    require("../app/tasks").voiceRevision("private goal", [
      { action: "click", state: "Verified" },
    ]);
  for (const instruction of [
    "Je voulais dire le deuxième",
    "Make that tomorrow",
    "Garde le reste et change le titre",
    "Attends, utilise la deuxième colonne",
    "Hold on, change the name",
  ]) {
    const one = next();
    assert.match(one(instruction), /Previously dispatched actions: click/);
    assert.equal(one(instruction), instruction);
  }
  for (const instruction of ["Non, annule", "No, stop", "Open a browser"])
    assert.equal(next()(instruction), instruction);
});

test("interrupted plan keeps only operation names through waits and expires on progress", () => {
  const { nextStep } = require("../app/workspace");
  const journal = new Journal();
  const task = journal.start("custom");
  const plan = [
    { action: "click" },
    { action: "type", text: "private" },
    { action: "press", text: "enter" },
  ];
  journal.step(plan[0]).state = "Unconfirmed";
  journal.checkpoint(task, 0, plan);
  assert.deepEqual(task.remaining, ["type", "press"]);
  journal.step({ action: "wait" }).state = "Waited";
  journal.checkpoint(task, 1, [{ action: "wait" }]);
  assert.match(
    nextStep(task.steps, task.remaining),
    /Not executed.*type, press/,
  );
  assert.doesNotMatch(JSON.stringify(task), /private|enter/);
  journal.step(plan[1]).state = "Replanning";
  journal.checkpoint(task, 2, plan.slice(1));
  assert.deepEqual(task.remaining, ["type", "press"]);
  journal.step(plan[1]).state = "Verified";
  journal.checkpoint(task, 3, [plan[1]]);
  assert.equal(task.remaining, undefined);
  const fresh = journal.start("gemini");
  journal.checkpoint(task, 0, plan);
  assert.equal(fresh.remaining, undefined);
});
test("local onset adapts to a steady quiet floor and still reacts in four voice blocks", () => {
  const { SpeechOnset, Speech } = require("../app/speech");
  for (const rate of [16000, 24000]) {
    const onset = new SpeechOnset();
    let interrupts = 0;
    const speech = new Speech(
      () => interrupts++,
      () => {},
      () => {},
      rate,
    );
    function push(value) {
      const block = Buffer.alloc(rate / 25);
      for (let i = 0; i < block.length; i += 2)
        block.writeInt16LE(i % 4 ? value : -value, i);
      speech.push(block);
      return onset.push(block, rate);
    }
    for (let i = 0; i < 55; i++) assert(!push(310));
    for (let i = 0; i < 12; i++) assert(!push(410));
    assert.equal(interrupts, 0);
    for (let i = 0; i < 3; i++) assert(!push(980));
    assert(push(980));
    assert.equal(interrupts, 1);
  }
});

test("model transport repeats a request that got no answer, once, and respects cancellation", async () => {
  const { requestModel } = require("../app/live-recovery");
  for (const code of [
    "EAI_AGAIN",
    "ECONNREFUSED",
    "UND_ERR_CONNECT_TIMEOUT",
    "ECONNRESET",
    "ERR_HTTP2_PROTOCOL_ERROR",
    "ETIMEDOUT",
    "CERT_HAS_EXPIRED",
  ]) {
    const controller = new AbortController();
    let calls = 0;
    const request = async () => {
      if (++calls === 1)
        throw Object.assign(Error("network"), { cause: { code } });
      return "ok";
    };
    const result = requestModel(request, "fixture", {
      signal: controller.signal,
    });
    if (!["ETIMEDOUT", "CERT_HAS_EXPIRED"].includes(code)) {
      assert.equal(await result, "ok");
      assert.equal(calls, 2);
    } else {
      await assert.rejects(result, /network/);
      assert.equal(calls, 1);
    }
  }
  // A drop after a while may have cut off a reply, so it isn't repeated.
  let late = 0;
  await assert.rejects(
    requestModel(
      async () => {
        late++;
        await new Promise((resolve) => setTimeout(resolve, 30));
        throw Object.assign(Error("late"), { cause: { code: "ECONNRESET" } });
      },
      "fixture",
      { signal: new AbortController().signal },
      10,
    ),
    /late/,
  );
  assert.equal(late, 1);
  const controller = new AbortController();
  const result = requestModel(
    async () => {
      controller.abort();
      throw Object.assign(Error(), { cause: { code: "EAI_AGAIN" } });
    },
    "fixture",
    { signal: controller.signal },
  );
  await assert.rejects(result, { name: "AbortError" });
});

test("native recovery counts the failed step once and leaves unsent actions available", () => {
  const r = new Recovery();
  const batch = (steps) => ({
    action: "cua",
    text: JSON.stringify({
      tool: "run_steps",
      arguments: { pid: 1, window_id: 12, steps },
    }),
  });
  const sent = { tool: "click", args: { name: "Prepare" } };
  const next = { tool: "click", args: { name: "Review" } };
  r.partial(batch([sent, next]), { sent: 1, attempted: 1 });
  assert.throws(() => r.assertFresh(batch([sent])), { code: "ALREADY_SENT" });
  r.assertFresh(batch([next]));
});

test("each failure kind has a budget, then stops with its kind", () => {
  const { Recovery, FAILURES, stopReason } = require("../app/tasks");
  for (const [kind, { budget, stop }] of Object.entries(FAILURES)) {
    const recovery = new Recovery();
    for (let i = 1; i <= budget; i++) assert.equal(recovery.spend(kind), i);
    assert.throws(() => recovery.spend(kind), { message: stop });
  }
  assert.throws(() => new Recovery().spend("unknown"));
  assert.equal(stopReason(FAILURES.denied.stop), "Stopped · Not allowed");
  assert.equal(
    stopReason(FAILURES["invalid-call"].stop),
    "Stopped · Invalid calls",
  );
  assert.equal(
    stopReason("Stopped · Step limit. 20 steps without finishing."),
    "Stopped · Step limit",
  );
  assert.equal(
    stopReason("Stopped · No answer. Nothing was sent."),
    "Stopped · No answer",
  );
});

test("clicks and keys may repeat only after a new screenshot and an action that worked", () => {
  const cua = (tool, args) => ({
    action: "cua",
    text: JSON.stringify({ tool, arguments: args }),
  });
  const click = { action: "click", x: 100, y: 200 };
  const undo = { action: "press", text: "primary+z" };
  const line = cua("run_steps", {
    window_id: 1,
    steps: [{ tool: "click", args: { name: "Line" } }],
  });
  const drag = { action: "drag", x: 10, y: 10, toX: 50, toY: 50 };
  const typed = { action: "type", text: "hello" };
  const site = { action: "open", text: "https://example.com" };
  const mixed = cua("run_steps", {
    window_id: 1,
    steps: [
      { tool: "click", args: { name: "To" } },
      { tool: "type_text", args: { text: "Dana" } },
    ],
  });
  const all = [click, undo, line, drag, typed, site, mixed];
  const held = (r) =>
    all.filter((s) => {
      try {
        r.assertFresh({ ...s });
        return false;
      } catch (e) {
        assert.equal(e.code, "ALREADY_SENT");
        return true;
      }
    });
  const r = new Recovery();
  r.protect(all);
  assert.deepEqual(held(r), all, "straight after an unclear result");
  r.worked();
  assert.deepEqual(held(r), all, "no new screenshot yet");
  r.observed();
  assert.deepEqual(held(r), all, "a screenshot alone is not enough");
  r.worked();
  assert.deepEqual(held(r), [drag, typed, site, mixed]);
  // An unclear repeat is protected again.
  r.protect([click]);
  assert.deepEqual(held(r), [click, drag, typed, site, mixed]);
});
test("a native click that may have gone out follows the same rule, typing does not", () => {
  const r = new Recovery();
  const batch = (tool, args) => ({
    action: "cua",
    text: JSON.stringify({
      tool: "run_steps",
      arguments: { window_id: 1, steps: [{ tool, args }] },
    }),
  });
  const click = batch("click", { name: "Save" });
  const type = batch("type_text", { text: "x" });
  r.partial(click, { sent: 0 });
  r.partial(type, { sent: 0 });
  r.observed();
  assert.throws(() => r.assertFresh(click), { code: "ALREADY_SENT" });
  r.worked();
  r.assertFresh(click);
  assert.throws(() => r.assertFresh(type), { code: "ALREADY_SENT" });
});
test("only a checked result or a change where the input went counts as working", () => {
  const { clearlyWorked } = require("../app/tasks");
  const done = (inputs, state = "Dispatching") => ({
    entry: { state },
    inputs,
  });
  const drag = { action: "drag", x: 1, y: 1, toX: 9, toY: 9 };
  assert.equal(clearlyWorked(done([drag]), false), true);
  assert.equal(clearlyWorked(done([drag]), true), false);
  assert.equal(
    clearlyWorked(done([{ action: "cua" }], "Verified"), true),
    true,
  );
  for (const s of [
    { action: "press", text: "Enter" },
    { action: "scroll", dy: 3 },
    { action: "type", text: "x" },
    { action: "cua", text: "{}" },
  ])
    assert.equal(clearlyWorked(done([s]), false), false);
  assert.equal(clearlyWorked(done([]), false), false);
});
