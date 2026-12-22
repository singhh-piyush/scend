const test = require("node:test");
const assert = require("node:assert/strict");
const { setupStep, progress } = require("../app/onboarding");
const { saveOptions } = require("../app/providers");
test("voice opt-in applies only on completion with a connected model", () => {
  const model = { provider: "chatgpt", autoListen: false };
  const draft = progress(model, 2, { autoListen: true });
  assert.equal(draft.autoListen, false);
  assert.equal(progress(draft, 4).autoListen, true);
  assert.equal(progress(draft, 4, { skipped: true }).autoListen, false);
  assert.equal(
    progress(draft, 4, { skipped: true, reviewMode: "auto" }, "win32")
      .reviewMode,
    "risky",
  );
  assert.equal(
    progress(progress(draft, 2, { autoListen: false }), 4).autoListen,
    false,
  );
});
test("independent settings keep credentials, model and voice consent", () => {
  const before = {
    provider: "custom",
    models: { custom: "vision" },
    customBaseUrl: "https://example.org/v1",
    autoListen: true,
    memories: { custom: "one" },
  };
  const next = saveOptions(
    before,
    {
      preferences: "abc",
      reviewMode: "everything",
      provider: "api",
      autoListen: false,
    },
    "custom",
  );
  for (const key of Object.keys(before))
    assert.deepEqual(next[key], before[key]);
  assert.equal(next.reviewMode, "everything");
  assert.equal(
    saveOptions({}, { reviewMode: "auto", preferences: "" }, null, "win32")
      .reviewMode,
    "risky",
  );
});
const { LocalCommands } = require("../app/commands");
test("existing setup progress migrates by screen without reopening finished setup", () => {
  assert.equal(setupStep({ onboarded: true }), null);
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((setupStepIndex) =>
      setupStep({ setupStep: setupStepIndex }),
    ),
    [0, 0, 1, 1, 3],
  );
  assert.equal(setupStep({ setupVersion: 2, setupStep: 2 }), 2);
  assert.throws(() => progress({}, 5));
});
test("skip finishes without connection, microphone or Auto and keeps local commands", () => {
  let config = { theme: "light" };
  for (let step = 1; step <= 4; step++) {
    config = progress(
      config,
      step,
      { skipped: true, reviewMode: "auto" },
      "win32",
    );
    assert.equal(setupStep(config), step === 4 ? null : step);
  }
  assert.equal(config.theme, "light");
  assert.equal(config.provider, undefined);
  assert.equal(config.reviewMode, "risky");
  assert.equal(config.autoListen, false);
  assert.equal(config.onboarded, true);
  assert.equal(new LocalCommands().match("open Notepad", "en").action, "open");
});
test("draft permissions do not activate before completion or override the platform", () => {
  const source = { provider: "chatgpt", reviewMode: "everything" };
  // Neither hands-off level carries over from a skipped model.
  for (const reviewMode of ["auto", "autopilot"])
    assert.equal(
      progress({}, 4, { skipped: true, reviewMode }, "win32").reviewMode,
      "risky",
    );
  const draft = progress(source, 3, { reviewMode: "autopilot" }, "win32");
  assert.equal(draft.reviewMode, "everything");
  assert.equal(draft.setupReview, "autopilot");
  assert.equal(
    progress(draft, 4, { reviewMode: "autopilot" }, "win32").reviewMode,
    "autopilot",
  );
  assert.equal(
    progress(draft, 4, { reviewMode: "auto" }, "linux").reviewMode,
    "risky",
  );
});
