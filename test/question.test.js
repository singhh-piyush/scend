const test = require("node:test");
const assert = require("node:assert/strict");
const q = require("../app/question");
const native = require("../app/driver-tools");
const { validate, modelSteps } = require("../app/commands");
const { TaskRun, pointing } = require("../app/task-run");
const { TaskState } = require("../app/persistence");
const { saveOptions } = require("../app/providers");
const { approve, ask } = (() => {
  // Only the exports are needed here. The window itself is in
  // review-morph.test.js.
  const electron = require.resolve("electron");
  require.cache[electron] ??= {
    id: electron,
    filename: electron,
    loaded: true,
    exports: {},
  };
  return require("../app/controls/review");
})();

const options = [
  { label: "On the screen", detail: "The file stays as it is." },
  { label: "Inside Paint" },
];
const args = { question: "Where should the labels go?", options };
const tools = [q.askTool("matters")];

test("the ask tool is offered only while the setting allows it", async () => {
  const cua = { available: false };
  const names = async (extra) =>
    (await native.catalog(cua, false, 1, false, extra))?.map((t) => t.name);
  assert.equal(await names([]), undefined);
  assert.ok((await names(tools)).includes("ask"));
  assert.equal(native.supports([], "ask"), false);
  assert.throws(() => native.actions([], "ask", args), /Unknown tool/);
  assert.notEqual(
    q.askTool("often").description,
    q.askTool("matters").description,
  );
  assert.equal(q.questionLevel("nonsense"), "matters");
});

test("a question becomes one clean step on its own", () => {
  const [step] = native.actions(tools, "ask", {
    question: "  Where\nshould \u202ethey go? ",
    options: ["Here", { label: "There", detail: "x".repeat(200) }],
  });
  assert.equal(step.question, "Where should they go?");
  assert.equal(step.options[0].label, "Here");
  assert.ok([...step.options[1].detail].length <= 90);
  for (const bad of [
    { ...args, question: "" },
    { ...args, options: [options[0]] },
    { ...args, options: ["Yes", "yes!"] },
  ])
    assert.throws(() => native.actions(tools, "ask", bad));
  assert.throws(
    () => validate([{ action: "ask", ...args }, { action: "wait" }]),
    /on its own/,
  );
});

test("an answer is a pick, the same words, a number, or their own words", () => {
  assert.equal(q.answerText({ choice: 1 }, options), "Inside Paint");
  assert.equal(
    q.answerText({ text: "inside paint." }, options),
    "Inside Paint",
  );
  assert.equal(
    q.answerText({ text: "The first one" }, options),
    options[0].label,
  );
  assert.equal(q.answerText({ text: "option 2" }, options), "Inside Paint");
  assert.equal(
    q.answerText({ text: "neither, use a\nnew file" }, options),
    "neither, use a new file",
  );
  assert.equal(q.answerText({ choice: 9 }, options), "");
});

test("the answer joins the request for the reviewer and for continue", () => {
  const steps = modelSteps([{ action: "ask", ...args }]);
  const reply = q.answered('On "top"');
  assert.equal(q.answerIn(reply), 'On "top"');
  const state = new TaskState("label the sun");
  state.hear(steps, reply);
  assert.match(state.goal, /^label the sun \(Asked .*answered “On "top"”\.\)$/);
  assert.match(state.snapshot().goal, /answered/);
  const same = state.goal;
  state.hear(steps, q.declined.off);
  state.hear([{ action: "click" }], reply);
  assert.equal(state.goal, same);
});

test("asking needs no plan and no done-check", () => {
  const steps = modelSteps([{ action: "ask", ...args }]);
  assert.equal(pointing(steps), true);
  const run = new TaskRun({ persist: {} }, "label the sun");
  assert.ok(!run.hold(steps));
  run.acted(run.intent(steps), steps, q.answered("On the screen"));
  assert.match(run.state.goal, /On the screen/);
  assert.equal(run.needsReview("Done."), false);
});

test("the setting is saved, and an older form keeps it", () => {
  const prefs = { preferences: "", reviewMode: "risky" };
  assert.equal(saveOptions({}, prefs).questions, "matters");
  assert.equal(
    saveOptions({}, { ...prefs, questions: "off" }).questions,
    "off",
  );
  assert.equal(saveOptions({ questions: "often" }, prefs).questions, "often");
});

test("a question can never come back as an approval", async () => {
  const signal = new AbortController().signal;
  assert.equal(
    await approve({ step: { action: "ask", ...args }, signal }, String),
    false,
  );
  assert.equal(
    await ask(
      { step: { action: "ask", ...args }, signal: AbortSignal.abort() },
      String,
    ),
    null,
  );
});

test("a spoken answer comes back as the words that were said", async () => {
  const { Answer } = require("../app/controls/answer");
  const block = (level) => {
    const data = Buffer.alloc(24000 / 25);
    for (let i = 0; i < data.length; i += 2)
      data.writeInt16LE(i % 4 ? level : -level, i);
    return data;
  };
  const said = await new Promise((resolve) => {
    const ear = new Answer({
      rate: 24000,
      transcribe: async () => " Put them on the left. ",
      answer: resolve,
    });
    for (const [level, count] of [
      [0, 10],
      [6000, 30],
      [0, 40],
    ])
      for (let i = 0; i < count; i++) ear.audio(block(level));
  });
  assert.equal(said, "Put them on the left.");
});

test("a mic opened for the answer hears its first words, but not noise", () => {
  const { Answer } = require("../app/controls/answer");
  const noise = Buffer.alloc(24000 / 25, 100);
  const hears = (options, talking) => {
    const ear = new Answer({
      rate: 24000,
      transcribe: async () => "",
      ...options,
    });
    for (let i = 0; i < 6; i++) ear.audio(noise, talking);
    return ear.speech.active;
  };
  assert.equal(hears({ opened: true }, true), true);
  assert.equal(hears({ opened: true }, false), false);
  assert.equal(hears({}, true), false, "older speech isn't the answer");
});

test("a question needs no done-check, but hides no failed drawing", () => {
  const { TaskRun } = require("../app/task-run");
  const review = (drawn) => {
    const run = new TaskRun(
      { persist: {}, platform: "win32" },
      "label the sun",
    );
    run.plan({ conditions: ["The sun has labels"], todo: ["Label it"] });
    const mark = [{ action: "annotate" }];
    run.intent(mark);
    mark[0].drawn = drawn;
    run.intent([{ action: "ask", question: "Where?", options: [] }]);
    return run.needsReview("Done.");
  };
  assert.equal(review(true), false);
  assert.equal(review(false), true);
});

test("the model is told to ask through the tool, only where it has it", () => {
  const { createAgent } = require("../app/agent");
  const cua = { available: false };
  const made = (questions, bound = false, autopilot = false) =>
    createAgent("key", cua, {
      provider: "custom",
      baseUrl: "http://127.0.0.1:1/v1",
      model: "m",
      preferences: "Mine.",
      questions,
      bound,
      autopilot,
    }).preferences;
  assert.equal(made("matters"), q.askGuide + "\nMine.");
  assert.equal(made("off"), "Mine.");
  assert.equal(made("off", false, true), q.autopilotGuide + "\nMine.");
  for (const level of ["matters", "often"])
    assert.match(q.askTool(level).description, /when the user tells you to/);
});
