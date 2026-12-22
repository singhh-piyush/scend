// A task only survives a single request. Keep the audit trail in memory and
// never retain arguments, window identifiers, prompts, screenshots or replies.
const { isDeepStrictEqual } = require("node:util");
const { InputPause } = require("./input-guard");
const { setTimeout: delay } = require("node:timers/promises");

function preview(steps) {
  return [
    "**Simulation · Nothing executed**",
    ...steps.map((s, i) => {
      const at =
        Number.isFinite(s.x) && Number.isFinite(s.y)
          ? " at " +
            (s.x / 10).toFixed(1) +
            "% across, " +
            (s.y / 10).toFixed(1) +
            "% down"
          : "";
      const detail =
        s.action === "drag"
          ? " to " + s.toX / 10 + "%, " + s.toY / 10 + "%"
          : s.action === "type"
            ? " · " + [...s.text].length + " characters"
            : s.action === "scroll"
              ? s.dy < 0
                ? " up"
                : " down"
              : ["open", "launch", "visit", "press"].includes(s.action)
                ? " · " +
                  s.text.replace(/[^\p{L}\p{N} .+-]/gu, " ").slice(0, 70)
                : s.action === "cua"
                  ? " · " + toolName(s)
                  : "";
      return i + 1 + ". " + s.action.replaceAll("_", " ") + at + detail;
    }),
  ].join("\n");
}
function toolName(step) {
  try {
    const name = JSON.parse(step.text)?.tool;
    return /^[a-z_]{1,60}$/.test(name) ? name : "native tool";
  } catch {
    return "native tool";
  }
}
// Never persist the raw provider or driver message. It can contain a
// transcript, a local path or the subject of a request.
function stopReason(message) {
  if (!message) return "Cancelled";
  if (String(message).startsWith("Background window"))
    return "Stopped · Background";
  if (
    /^(?:Unsupported app|No exact app match|Use an installed app name|Use a website homepage|Multiple matches)/i.test(
      message,
    )
  )
    return "Stopped · Destination";
  // Recovery stops name their kind (FAILURES, the step limit, no answer).
  const kind =
    /^Stopped · (No progress|Invalid calls|App not found|Not allowed|No answer|Step limit)\b/.exec(
      String(message),
    );
  if (kind) return "Stopped · " + kind[1];
  if (message === "Paused · Keyboard input detected")
    return "Stopped · Keyboard";
  if (message === "Paused · Release the shortcut and try again.")
    return "Stopped · Held key";
  if (/^Cua Driver/i.test(message)) return "Stopped · Driver";
  if (
    /^(?:Paused|The active window|The target|Waiting for a foreground|Focus the intended)/i.test(
      message,
    )
  )
    return "Stopped · Input check";
  if (
    /^(?:Google |Gemini Live|OpenRouter|ChatGPT|OpenAI|Connection)/i.test(
      message,
    )
  )
    return "Stopped · Provider";
  return "Stopped";
}
class Journal {
  entries = [];
  active = null;
  start(provider, simulation = false) {
    this.end("Interrupted");
    this.active = {
      provider,
      simulation,
      at: Date.now(),
      steps: [],
      status: "Running",
      tokens: null,
      usd: null,
    };
    this.entries.unshift(this.active);
    this.entries.length = Math.min(50, this.entries.length);
    return this.active;
  }
  finishStep(entry) {
    const task = this.active;
    if (
      !entry ||
      !task ||
      task.steps.at(-1) !== entry ||
      entry.duration != null
    )
      return;
    entry.duration = Math.max(0, Date.now() - task.at - entry.ms);
  }
  dispatch(entry) {
    const task = this.active;
    if (!task || task.steps.at(-1) !== entry) return;
    const at = Date.now() - task.at;
    entry.checkMs = Math.max(0, at - entry.ms);
    task.firstDispatch ??= at;
    entry.state = "Dispatching";
  }
  step(s) {
    const task = this.active;
    if (!task) return;
    this.finishStep(task.steps.at(-1));
    const entry = {
      action: s.action === "cua" ? toolName(s) : s.action,
      ms: Date.now() - task.at,
      state: "Checking",
    };
    task.steps.push(entry);
    return entry;
  }
  // A change of window or an uncertain result can cut a batch short.
  // Keep the abandoned suffix as evidence, never as an executable queue.
  checkpoint(task, start, plan) {
    if (!task || task !== this.active) return;
    const entries = task.steps.slice(start);
    const completed = entries.some(
      (s) =>
        s.state === "Verified" ||
        (s.state === "Sent" &&
          ![
            "tools",
            "describe",
            "get_window_state",
            "get_browser_state",
            "list_windows",
            "verify_state",
          ].includes(s.action)),
    );
    const refused = [
      "Skipped",
      "App not found",
      "Replanning",
      "Duplicate skipped",
    ].includes(entries.at(-1)?.state);
    const tail = plan.slice(entries.length - Number(refused));
    if (tail.length) {
      task.discarded = (task.discarded || 0) + tail.length;
      task.remaining = tail.map((s) =>
        s.action === "cua" ? toolName(s) : s.action,
      );
    } else if (completed) {
      // The next plan can have a different shape. Never try to match it by
      // coordinates or arguments. The goal stays available on every round.
      delete task.remaining;
    }
  }
  usage(value) {
    const task = this.active;
    if (!task || !value) return;
    const tokens =
      value.total_tokens ?? value.totalTokens ?? value.totalTokenCount;
    if (Number.isSafeInteger(tokens) && tokens >= 0)
      task.tokens = (task.tokens ?? 0) + tokens;
    if (Number.isFinite(value.cost) && value.cost >= 0)
      task.usd = (task.usd ?? 0) + value.cost;
  }
  end(status) {
    if (!this.active) return;
    this.finishStep(this.active.steps.at(-1));
    for (const entry of this.active.steps) {
      if (entry.state === "Checking") entry.state = "Skipped";
      if (entry.state === "Dispatching") entry.state = "Unconfirmed";
    }
    this.active.status = status;
    this.active.elapsed = Date.now() - this.active.at;
    const task = this.active;
    this.active = null;
    this.onEnd?.(task);
  }
}
// Keep private context only for an explicit edit of the currently running goal.
function revise(goal, correction, steps) {
  const dispatched = steps
    .filter((s) =>
      ["Sent", "Verified", "Dispatching", "Unconfirmed"].includes(s.state),
    )
    .map((s) => s.action);
  return [
    "Revise the current task. The latest instruction takes priority. Inspect the current screen before acting. Never repeat an input already sent. Ask if its outcome is uncertain.",
    "Original request: " + goal,
    "Previously dispatched actions: " + (dispatched.join(", ") || "none"),
    "Latest instruction: " + correction,
  ].join("\n");
}
// A spoken correction is scoped to the very next utterance of this session.
// Never infer continuation from a partial transcript, or from a new command.
function voiceRevision(goal, steps, now = Date.now) {
  if (!goal || goal.length > 4000) return;
  const expires = now() + 30000;
  const actions = steps.map(({ action, state }) => ({ action, state }));
  let used = false;
  return (text) => {
    if (used) return text;
    used = true;
    if (
      now() > expires ||
      !/^(?:non|plut[oô]t|finalement|en fait|à la place|je voulais dire|je me suis tromp[ée]e?|corrige ça|garde le reste|attends?|rectification|je voulais dire plutôt|remplace ça par|wait|hold on|correction|scratch that|actually|instead|no|i meant|i mean|change that to|make that|keep the rest|mejor dicho|en realidad|ich meinte|stattdessen)[,.:!?\s–—-]+\S/iu.test(
        text.trim(),
      )
    )
      return text;
    // A standalone stop must never expand into the previous task.
    if (
      /^(?:non|no|attends?|wait|hold on)[,.:!?\s–—-]+(?:stop|annule|annuler|arrête|arrete|cancel|never mind)\b/iu.test(
        text.trim(),
      )
    )
      return text;
    return revise(goal, text, actions);
  };
}
async function waitForIdle({ sample, check, signal, sleep = delay, active }) {
  // This gate permits observation only. A new action still needs a fresh
  // target and approval. Retain the long quiet period after any movement.
  signal.throwIfAborted();
  let anchor = await sample(),
    focus = active?.(),
    still = 0,
    disturbed = false;
  for (let i = 0; i < 32; i++) {
    signal.throwIfAborted();
    await sleep(disturbed ? 125 : 40, undefined, { signal });
    signal.throwIfAborted();
    const p = await sample();
    signal.throwIfAborted();
    check();
    const current = active?.(),
      distance = Math.hypot(p.x - anchor.x, p.y - anchor.y);
    if (
      (active && (!current || current !== focus)) ||
      !Number.isFinite(distance) ||
      distance > 2
    ) {
      disturbed = true;
      still = 0;
      anchor = p;
      focus = current;
    } else if (++still === (disturbed ? 6 : 3)) return true;
  }
  return false;
}
const beforeInput = (message) =>
  Object.assign(Error(message), { beforeInput: true });
// Why Scend held an input, for the local task log. Only Scend's own fixed
// check messages qualify; anything else (driver or provider text) is dropped.
function heldReason(message) {
  const text = String(message || "");
  return /^(?:Paused · |The active window|The target|Waiting for a foreground)/.test(
    text,
  )
    ? text.slice(0, 120)
    : null;
}
// Keep partial input descriptions for the lifetime of this request only. A model may
// change checks, reorder keys or send a smaller batch after partial delivery.
function nativeInputs(step, limit) {
  if (step.action !== "cua") return [];
  let request;
  try {
    request = JSON.parse(step.text);
  } catch {
    return [];
  }
  const { tool, arguments: args = {} } = request ?? {};
  const actions =
    tool === "run_steps" && Array.isArray(args.steps)
      ? args.steps
      : [{ tool, args }];
  return actions
    .slice(0, limit)
    .filter(
      (s) =>
        s &&
        [
          "click",
          "right_click",
          "double_click",
          "type_text",
          "hotkey",
          "press_key",
          "set_value",
          "scroll",
          "drag",
        ].includes(s.tool),
    )
    .map((s) => ({
      tool: s.tool,
      args: s.args,
      app: args.app,
      window: args.window,
      pid: args.pid,
      window_id: args.window_id,
    }));
}
// Clicks and key presses may be sent again later in a task (Recovery.worked).
// Typing, drags, launches, websites and recordings stay protected.
const clickKeys = new Set([
  "click",
  "right_click",
  "double_click",
  "hotkey",
  "press_key",
]);
function clickOrKey(step) {
  if (step.action.includes("click") || step.action === "press") return true;
  if (step.action !== "cua") return false;
  try {
    const { tool, arguments: args = {} } = JSON.parse(step.text);
    const tools = tool === "run_steps" ? args.steps.map((s) => s.tool) : [tool];
    return tools.length > 0 && tools.every((t) => clickKeys.has(t));
  } catch {
    return false;
  }
}
const near = (ax, ay, bx, by) =>
  ax == null || bx == null || Math.hypot(ax - bx, ay - by) < 5;
// What a blocked input was, in a few words for the model.
function describeInput(step) {
  if (step.action === "cua") {
    try {
      return "the " + JSON.parse(step.text).tool + " call";
    } catch {
      return "that driver call";
    }
  }
  if (step.action.includes("click") || step.action === "drag")
    return step.x == null
      ? "the " + step.action
      : "the " +
          step.action +
          " at " +
          Math.round(step.x) +
          "," +
          Math.round(step.y);
  if (step.action === "press") return "the " + step.text + " key";
  if (step.action === "type") return "typing that text";
  return "that " + step.action;
}
// A blocked repeat goes back to the model with a fresh screen. The same
// input blocked twice in a row is no progress; after NO_PROGRESS of those
// the task stops with a plain reason instead of looping.
const NO_PROGRESS = 3;
// Failures that sent nothing go back to the model with a fresh screen, a set
// number of times per task. Past the budget the task stops, and its status
// names the kind. Others stop at once: no answer on a card, the step limit,
// provider errors. Touching the mouse or keyboard pauses (main.js).
const FAILURES = {
  // A call Scend or the driver refused before anything ran.
  "invalid-call": {
    budget: 3,
    stop: "Stopped · Invalid calls. The model kept sending calls that could not run. Ask again.",
  },
  // A launch with no matching installed app.
  "missing-app": {
    budget: 1,
    stop: "Stopped · App not found. Check the app name and ask again.",
  },
  // The person (or the bench) said no to a step outside the task.
  denied: {
    budget: 2,
    stop: "Stopped · Not allowed. The task needs a step you declined.",
  },
  // The target changed before input went out. Each time the model gets a
  // fresh look, with no stop: the budget counts holds in a row with nothing
  // sent in between (Recovery.replan), so only a window that never settles
  // ends the task.
  "target-moved": {
    budget: 4,
    stop: "The target is still changing. No further input sent. Check the window and ask again.",
  },
};
class Recovery {
  attempts = 0;
  spent = {};
  // Count one failure of a kind. Throws the kind's stop past its budget.
  spend(kind) {
    const policy = FAILURES[kind];
    if (!policy) throw Error("Unknown failure kind: " + kind);
    this.spent[kind] = (this.spent[kind] || 0) + 1;
    if (this.spent[kind] > policy.budget) throw new InputPause(policy.stop);
    return this.spent[kind];
  }
  protectedSteps = [];
  uncertain = [];
  // Protected inputs that a new screenshot has followed.
  seen = new Set();
  lastBlocked = null;
  noProgress = 0;
  // Holds in a row (Recovery.replan) with no input sent in between.
  holds = 0;
  // An input that went out clears the "in a row" counts.
  progressed() {
    this.lastBlocked = null;
    this.holds = 0;
  }
  // A new screenshot was taken for the model.
  observed() {
    this.seen = new Set([...this.protectedSteps, ...this.uncertain]);
  }
  // A later action clearly worked. Clicks and keys from before the last
  // screenshot may be sent again. Everything else stays protected.
  worked() {
    this.protectedSteps = this.protectedSteps.filter(
      (s) => !(this.seen.has(s) && clickOrKey(s)),
    );
    this.uncertain = this.uncertain.filter(
      (i) => !(this.seen.has(i) && clickKeys.has(i.tool)),
    );
  }
  blocked(step) {
    const key = JSON.stringify([step.action, step.text, step.x, step.y]);
    const again = key === this.lastBlocked;
    this.lastBlocked = key;
    const what = describeInput(step);
    if (!again)
      return (
        "Not sent: " +
        what +
        " was already sent earlier in this task, and its result could not be confirmed. The next message has a new screenshot. If it worked, continue with the next part of the task. If not, try a different control or approach. Do not send the same input again."
      );
    if (++this.noProgress >= NO_PROGRESS)
      throw new InputPause(
        "Stopped · No progress. The same step was blocked again. Check the window and ask again.",
      );
    return (
      "No progress: " +
      what +
      " was blocked twice in a row and will not be sent. Read the window first, then use a different approach. If you cannot continue, stop and tell the user what you see."
    );
  }
  partial(step, report) {
    // The failed step itself might have delivered input before a check failed.
    const limit =
      report.attempted ?? (report.sent == null ? undefined : report.sent + 1);
    this.uncertain.push(...nativeInputs(step, limit));
  }
  protect(steps) {
    this.protectedSteps.push(
      ...steps.filter(
        (s) =>
          s.action.includes("click") ||
          s.action === "drag" ||
          [
            "type",
            "press",
            "cua",
            "launch",
            "visit",
            "open",
            "record",
            "copy_region",
          ].includes(s.action),
      ),
    );
  }
  assertFresh(step) {
    const partial =
      this.uncertain.length &&
      nativeInputs(step).some((input) =>
        this.uncertain.some((prior) => isDeepStrictEqual(prior, input)),
      );
    if (
      partial ||
      this.protectedSteps.some(
        (s) =>
          s.action === step.action &&
          (s.action.includes("click")
            ? near(step.x, step.y, s.x, s.y)
            : s.action === "drag"
              ? near(step.x, step.y, s.x, s.y) &&
                near(step.toX, step.toY, s.toX, s.toY)
              : s.text === step.text),
      )
    )
      throw Object.assign(
        new InputPause(
          "That input was already sent. Check the result before continuing.",
        ),
        {
          code: "ALREADY_SENT",
          step,
          // For the task log: which rule refused it.
          rule: partial
            ? "Part of this call was already sent."
            : step.action === "drag"
              ? "The same drag was already sent."
              : step.action.includes("click")
                ? "A click at this spot was already sent."
                : "The same input was already sent.",
        },
      );
  }
  async replan(error, options) {
    // No resubmission, including partial tool batches. Only return control
    // to the model through the provider's normal fresh-observation loop.
    if (!error.beforeInput || options.dispatched) throw error;
    if (++this.holds > FAILURES["target-moved"].budget)
      throw new InputPause(FAILURES["target-moved"].stop);
    this.attempts++;
    options.notify();
    if (!(await waitForIdle(options)))
      throw Error("Waiting stopped. Check the active window and ask again.");
    options.signal.throwIfAborted();
    options.check();
    return (
      (options.sent.length
        ? "Already dispatched: " +
          options.sent.join(", ") +
          ". Do not repeat these actions. "
        : "") +
      (error.refused
        ? "Not sent: Windows kept another window in front, so the last click could not start. Remaining inputs were skipped. Inspect the new screen. If that click is still the right step there, send it again. If it is refused again, close the menu or overview that is open, or get there another way."
        : error.look
          ? "Nothing more was sent: the window was still changing when the input was due. The next screenshot shows it after it settled. Plan again from that screenshot. Do not retry old coordinates."
          : "Skipped the remaining inputs because the target changed. Inspect the new screen and plan again. Do not retry old coordinates. If the intended target is unclear, ask the user.")
    );
  }
}
async function sameForeground(active, expected, signal, sleep = delay) {
  if (!expected || active() === expected) return true;
  // A transient popup may still own focus while the approval closes.
  // Never bring a different application forward or redirect input.
  for (const ms of [50, 100, 180]) {
    await sleep(ms, undefined, { signal });
    signal.throwIfAborted();
    if (active() === expected) return true;
  }
  return false;
}
// Whether a finished batch shows that input clearly works again: the driver
// checked a result, or the screen changed where a click or drag went. A
// change after a key press or scroll could be a blinking cursor.
function clearlyWorked(batch, resultPending) {
  if (batch.entry?.state === "Verified") return true;
  return (
    !resultPending &&
    batch.inputs.some(
      (s) =>
        (s.action.includes("click") || s.action === "drag") &&
        Number.isFinite(s.x) &&
        Number.isFinite(s.y),
    )
  );
}
module.exports = {
  clearlyWorked,
  FAILURES,
  toolName,
  heldReason,
  describeInput,
  beforeInput,
  Journal,
  stopReason,
  Recovery,
  preview,
  revise,
  voiceRevision,
  waitForIdle,
  sameForeground,
};
