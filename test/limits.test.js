const test = require("node:test");
const assert = require("node:assert/strict");
const { limits, trim, estimate } = require("../app/limits");
const { saveOptions } = require("../app/providers");

test("automatic limits follow the model, and a chosen size wins", () => {
  assert.deepEqual(limits({}, "deepseek", "deepseek-flash"), {
    stepLimit: 30,
    maxSteps: 120,
    maxTokens: 4000000,
    contextWindow: 128000,
  });
  assert.equal(limits({}, "custom", "qwen3-vl").contextWindow, 32000);
  assert.equal(limits({}, "custom", "something").contextWindow, 64000);
  for (const id of ["api", "gemini", "routerlive", "chatgpt"])
    assert.equal(limits({}, id, "gemini-4-live").contextWindow, 0);
  assert.deepEqual(
    limits({ stepLimit: 60, contextWindow: 32000 }, "api", "x"),
    { stepLimit: 60, contextWindow: 32000 },
  );
  assert.equal(limits({ stepLimit: 9999 }, "api", "x").stepLimit, 30);
});

test("Settings save only listed limits and keep them when not shown", () => {
  const base = { preferences: "" };
  let next = saveOptions({}, { ...base, stepLimit: 60, contextWindow: 7 });
  assert.equal(next.stepLimit, 60);
  assert.equal(next.contextWindow, undefined);
  next = saveOptions(next, base);
  assert.equal(next.stepLimit, 60);
  next = saveOptions(next, { ...base, stepLimit: 0 });
  assert.equal("stepLimit" in next, false);
  // The caps of the automatic limit are the person's to change.
  next = saveOptions(next, { ...base, autoSteps: 240, autoTokens: 1000000 });
  let used = limits(next, "deepseek", "x");
  assert.deepEqual([used.maxSteps, used.maxTokens], [240, 1000000]);
  next = saveOptions(next, { ...base, stepLimit: 30 });
  assert.equal(next.autoSteps, 240, "kept while a fixed limit is chosen");
  assert.equal(limits(next, "deepseek", "x").maxSteps, undefined);
  next = saveOptions(next, { ...base, stepLimit: 0, autoSteps: 7 });
  used = limits(next, "deepseek", "x");
  assert.deepEqual([used.maxSteps, used.maxTokens], [120, 1000000]);
});

test("a full context drops the oldest rounds and keeps request and results paired", () => {
  const user = (text) => ({ role: "user", content: [{ type: "text", text }] });
  const messages = [
    { role: "system", content: "rules" },
    { role: "assistant", content: "an earlier answer" },
    user("Draw a sun"),
  ];
  for (let i = 0; i < 12; i++)
    messages.push(
      { role: "assistant", content: "round " + i, tool_calls: [{ id: i }] },
      { role: "tool", tool_call_id: i, content: "x".repeat(4000) },
      user("Updated screen"),
    );
  assert.equal(trim(messages, 2, 0), 0);
  assert.equal(trim(messages, 2, 100000), 0);
  const dropped = trim(messages, 2, 10000);
  assert.ok(dropped > 0);
  assert.ok(estimate(messages) <= 6000);
  assert.equal(messages[1].content, "an earlier answer");
  assert.equal(messages[2].content[0].text, "Draw a sun");
  assert.match(messages[2].content[1].text, /left out/);
  assert.equal(messages[3].role, "assistant");
  assert.equal(messages[4].tool_call_id, messages[3].tool_calls[0].id);
  assert.equal(messages.at(-3).content, "round 11");
  // Four rounds always stay, however small the window.
  trim(messages, 2, 10);
  assert.equal(messages.filter((m) => m.role === "tool").length, 4);
});

test("a reasoning level belongs to the model it was chosen for", () => {
  const base = { preferences: "" };
  const config = { models: { chatgpt: "terra" } };
  let next = saveOptions(config, { ...base, reasoning: "medium" }, "chatgpt");
  assert.deepEqual(next.reasoning, { "chatgpt:terra": "medium" });
  assert.equal(limits(next, "chatgpt", "terra").reasoning, "medium");
  assert.equal("reasoning" in limits(next, "chatgpt", "sol"), false);
  assert.equal("reasoning" in limits(next, "custom", "terra"), false);
  // Kept when Settings doesn't show it, and never an unknown level.
  next = saveOptions(next, base, "chatgpt");
  assert.deepEqual(next.reasoning, { "chatgpt:terra": "medium" });
  next = saveOptions(
    next,
    { ...base, model: "sol", reasoning: "ultra" },
    "chatgpt",
  );
  assert.deepEqual(next.reasoning, { "chatgpt:terra": "medium" });
  next = saveOptions(next, { ...base, reasoning: "" }, "chatgpt");
  assert.equal("reasoning" in next, false);
});

test("Settings offers only the reasoning levels a model lists", () => {
  const { codexModels, routerModels } = require("../app/providers");
  const codex = (efforts) =>
    codexModels([
      {
        model: "m",
        inputModalities: ["image"],
        supportedReasoningEfforts: efforts?.map((reasoningEffort) => ({
          reasoningEffort,
        })),
      },
    ])[0].levels;
  assert.deepEqual(codex(["low", "medium", "high", "xhigh", "ultra"]), [
    "low",
    "medium",
    "high",
  ]);
  assert.deepEqual(codex(undefined), []);
  const router = (reasoning) =>
    routerModels([
      {
        id: "a/b",
        architecture: { input_modalities: ["image"] },
        supported_parameters: ["tools"],
        reasoning,
      },
    ])[0].levels;
  assert.deepEqual(router({ supported_efforts: ["max", "high", "none"] }), [
    "none",
    "high",
  ]);
  assert.deepEqual(router({ supported_efforts: ["high"] }), []);
  assert.deepEqual(router({ mandatory: true }), []);
  assert.deepEqual(router(undefined), []);
});
