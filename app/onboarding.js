const { availableLevel, unasked } = require("./approvals");

function setupStep(config) {
  const step = config.setupStep;
  if (!Number.isInteger(step)) return config.onboarded ? null : 0;
  if (config.setupVersion === 2) return Math.max(0, Math.min(3, step));
  // Old welcome and model pages both lead to Model. Access checks now
  // happen when needed. Keep saved connections and completed choices.
  return [0, 0, 1, 1, 3][step] ?? 0;
}

// Setup may finish with no connection. Only the regular provider save
// path can write a model, key or endpoint.
function progress(
  config,
  step,
  { reviewMode, skipped, localVoice, autoListen } = {},
  platform = process.platform,
) {
  if (!Number.isInteger(step) || step < 0 || step > 4)
    throw Error("Invalid setup step");
  const next = {
    ...config,
    setupStep: step,
    setupVersion: 2,
    setupSkipped: skipped === true,
  };
  const level = availableLevel(
    reviewMode ?? config.setupReview ?? config.reviewMode,
    platform,
  );
  // A later connection must never inherit these levels from a skipped model.
  next.setupReview =
    (!config.provider || next.setupSkipped) && unasked(level) ? "risky" : level;
  if (
    config.provider === "chatgpt" &&
    !skipped &&
    typeof localVoice === "boolean"
  ) {
    if (next.localVoice !== localVoice) next.autoListen = false;
    next.localVoice = localVoice;
  }
  // Stage explicit consent until the user finishes setup.
  if (step === 2 && typeof autoListen === "boolean")
    next.setupListen = !!config.provider && !next.setupSkipped && autoListen;
  if (step === 4) {
    next.onboarded = true;
    next.reviewMode = next.setupReview;
    next.autoListen =
      !!config.provider && !next.setupSkipped && !!next.setupListen;
    delete next.setupListen;
    delete next.setupReview;
    delete next.setupStep;
    delete next.setupSkipped;
  }
  return next;
}
module.exports = { setupStep, progress };
