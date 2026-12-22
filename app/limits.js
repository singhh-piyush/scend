// How long the agent may work and how much of a task it keeps in view.
// 0 means automatic. A saved value outside the lists counts as automatic.
const stepChoices = [15, 30, 60, 100];
// Caps of the automatic step limit, per request. The person picks them.
const autoStepChoices = [60, 120, 240, 480];
const autoTokenChoices = [1000000, 2000000, 4000000, 8000000, 16000000];
const contextChoices = [32000, 64000, 128000, 256000];
// How much the model thinks before each step. Nothing saved is automatic:
// low on ChatGPT, the model's own default elsewhere. Models differ in what
// they take, so a level is kept for the model it was chosen for.
const reasoningChoices = ["none", "low", "medium", "high"];
const reasoningKey = (provider, model) => provider + ":" + model;
function saveReasoning(next, level, provider, model) {
  if (level === undefined || !provider) return next;
  const saved = { ...next.reasoning };
  const key = reasoningKey(provider, model);
  if (reasoningChoices.includes(level)) saved[key] = level;
  else delete saved[key];
  if (Object.keys(saved).length) next.reasoning = saved;
  else delete next.reasoning;
  return next;
}
// One round. Live connections stop after it.
const DEFAULT_STEPS = 30;
// Automatic on hosted chat models and ChatGPT: another round while a reviewer sees real
// progress, up to these totals unless others are chosen. A chosen step limit is
// a hard stop.
const AUTO_STEPS = 120,
  AUTO_TOKENS = 4000000;
const pick = (choices, value) => (choices.includes(value) ? value : 0);

// Automatic context for hosted chat models, in tokens. This is a budget, not
// the model's maximum: every step sends the whole context again. Small open
// models often have 32K or lose track well before their limit. The live
// connections and ChatGPT manage their own window unless a size is chosen.
const managed = new Set(["api", "gemini", "routerlive", "chatgpt"]);
function defaultContext(provider, model) {
  if (managed.has(provider)) return 0;
  const id = String(model || "").toLowerCase();
  if (/deepseek|gemini/.test(id)) return 128000;
  if (/qwen|llama|mistral|gemma|phi|minicpm/.test(id)) return 32000;
  return 64000;
}
function limits(config, provider, model) {
  const chosen = pick(stepChoices, config.stepLimit);
  const level = config.reasoning?.[reasoningKey(provider, model)];
  return {
    stepLimit: chosen || DEFAULT_STEPS,
    ...(chosen
      ? {}
      : {
          maxSteps: pick(autoStepChoices, config.autoSteps) || AUTO_STEPS,
          maxTokens: pick(autoTokenChoices, config.autoTokens) || AUTO_TOKENS,
        }),
    contextWindow:
      pick(contextChoices, config.contextWindow) ||
      defaultContext(provider, model),
    ...(reasoningChoices.includes(level) ? { reasoning: level } : {}),
  };
}
// Settings leave out a field they did not show.
function saveLimits(next, prefs) {
  for (const [key, choices] of [
    ["stepLimit", stepChoices],
    ["autoSteps", autoStepChoices],
    ["autoTokens", autoTokenChoices],
    ["contextWindow", contextChoices],
  ]) {
    if (prefs[key] === undefined) continue;
    const value = pick(choices, Number(prefs[key]));
    if (value) next[key] = value;
    else delete next[key];
  }
  return next;
}

const IMAGE = 1500;
function size(message) {
  let chars = 0,
    images = 0;
  if (!Array.isArray(message.content))
    chars += String(message.content ?? "").length;
  else
    for (const part of message.content)
      if (part.type === "image_url") images++;
      else chars += (part.text ?? part.input_audio?.data ?? "").length;
  if (message.tool_calls) chars += JSON.stringify(message.tool_calls).length;
  return Math.ceil(chars / 4) + images * IMAGE;
}
const estimate = (messages) => messages.reduce((n, m) => n + size(m), 0);

const dropped =
  "Earlier steps of this task were left out to save space. Rely on the task state and the current screen.";
// Drops the oldest rounds (a reply with its tool results and screen note) once
// the context passes the window. The instructions, the request at `start` and
// the last four rounds always stay. Cutting to 60% keeps this rare, because
// each cut also loses the provider's prompt cache.
function trim(messages, start, window, overhead = 0) {
  if (!window || estimate(messages) + overhead <= window) return 0;
  let count = 0;
  for (;;) {
    const rounds = [];
    for (let i = start + 1; i < messages.length; i++)
      if (messages[i].role === "assistant") rounds.push(i);
    if (rounds.length <= 4 || estimate(messages) + overhead <= window * 0.6)
      break;
    messages.splice(rounds[0], rounds[1] - rounds[0]);
    count++;
  }
  const request = messages[start];
  if (count && !request.content.some((part) => part.text === dropped))
    request.content.push({ type: "text", text: dropped });
  return count;
}
module.exports = {
  stepChoices,
  contextChoices,
  reasoningChoices,
  saveReasoning,
  DEFAULT_STEPS,
  AUTO_STEPS,
  AUTO_TOKENS,
  limits,
  saveLimits,
  estimate,
  trim,
};
