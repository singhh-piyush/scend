// One request on a connection that keeps its own conversation (Gemini Live,
// OpenAI Realtime, ChatGPT). It applies the rules of persistence.js: plan
// first, log ahead, and check the result before Done. Nothing is written
// until the model plans or acts, so plain questions leave no trace.
const persistence = require("./persistence");
const { toolName } = require("./tasks");
const { readTools } = require("./approvals");
const { DEFAULT_STEPS } = require("./limits");

// A native read (list_windows, get_window_state…) only looks. It never
// counts as a step, so a model that checks its work isn't stopped for it.
const readOnly = (batch) =>
  Array.isArray(batch) &&
  batch.length === 1 &&
  batch[0]?.action === "cua" &&
  readTools.has(toolName(batch[0]));
// Drawing or writing on the screen changes nothing in any app, and the user
// sees it at once. It needs no plan and no done-check, so it stays quick.
// Neither does a question for the user.
const shows = new Set([
  "annotate",
  ...require("./narrate").ACTIONS,
  "label",
  "box",
  "line",
  "wait",
  "screen",
  "ask",
]);
const pointing = (batch) =>
  Array.isArray(batch) &&
  batch.length > 0 &&
  batch.every((step) => shows.has(step?.action));
// Scend places every mark itself and knows whether it is up, so work that
// was only drawing needs no reviewer. `drawn` is false after a mark that
// could not be drawn. A file to make is never just a drawing.
const onlyShown = (state, acted, drawn) =>
  !acted && drawn && !state.resumed && !state.contract.some((c) => c.file);
// What the reviewer sees. Scend's own drawings are never in a screenshot, so
// persist.onScreen lays them over it and says what they are.
async function reviewView(persist, request, frame) {
  const where = frame && persist?.where?.();
  if (where) request = { ...request, prompt: request.prompt + "\n" + where };
  const drawn = frame && (await persist?.onScreen?.(frame));
  if (!drawn) return { ...request, frame };
  return {
    ...request,
    prompt: request.prompt + "\n" + drawn.note,
    frame: drawn.url || frame,
  };
}
const stepName = (step) =>
  step?.action === "cua" ? toolName(step) : step?.action || "";
const asks = (text) => /[?？]\s*$/.test(String(text).trim());
const SPOKEN = "the spoken request";

const guide = `Finish what you start. For anything longer than one action, call plan with 1-6 checkable done-conditions and a short todo list, together with your first action. Drawing or writing on the screen needs no plan. For a spoken request, also give goal: the request in the person's words. When you believe the task is complete, answer in one short sentence: a separate reviewer checks the conditions against a fresh screenshot, and you will be sent back to work if anything is unmet. Once every condition is met, leave the work alone and answer. Never claim success you have not seen.`;

class TaskRun {
  static start(client, goal) {
    return client.persist ? new TaskRun(client, goal) : null;
  }
  steps = 0;
  pointed = 0; // of those, the ones that only pointed at something
  state = null;
  constructor(
    {
      persist,
      platform,
      bound,
      stepLimit = DEFAULT_STEPS,
      maxSteps = 0,
      maxTokens = 0,
    },
    goal,
  ) {
    this.bound = bound;
    this.persist = persist;
    this.store = persist.store;
    this.platform = platform;
    this.limit = this.round = stepLimit;
    // Totals of the automatic step limit (limits.js). 0: one round only.
    this.maxSteps = maxSteps;
    this.maxTokens = maxTokens;
    this.tokens = 0;
    // Every tool call of the request, including reads and plans.
    this.calls = stepLimit * 2;
    this.goal = goal || SPOKEN;
    const snapshot = goal ? persist.takeResume?.(goal) : null;
    if (snapshot) {
      this.state = persistence.TaskState.from(snapshot, platform);
      this.store?.begin(this.state);
    }
  }
  // Spoken words arrive while the model already works.
  hear(goal) {
    if (this.state?.resumed || !goal?.trim()) return;
    this.goal = goal;
    if (this.state) this.state.goal = goal.trim().slice(0, 2000);
  }
  ensure() {
    if (!this.state) {
      this.state = new persistence.TaskState(this.goal, this.platform);
      this.store?.begin(this.state);
    }
    return this.state;
  }
  plan(args) {
    const state = this.ensure();
    if (state.goal === SPOKEN) this.hear(args?.goal);
    const reply = state.setPlan(args);
    this.store?.event(state.id, "plan", {
      conditions: state.contract.length,
      todo: state.todo.length,
    });
    this.store?.save(state);
    return reply;
  }
  get spent() {
    return this.maxTokens > 0 && this.tokens >= this.maxTokens;
  }
  // Automatic step limit, where the connection asks for it (codex.js): when a
  // round is used up, a reviewer looks at the screen. Real progress earns
  // another round, up to the totals. Returns a note for the model, or "" when
  // hold() should end the task as before.
  // calls: tool calls of this turn so far. ask: as in review().
  async more(calls, ask, stopped) {
    const { state } = this;
    if (!state || (this.steps < this.limit && calls <= this.calls)) return "";
    if (this.bound || this.steps >= this.maxSteps) return "";
    if (this.spent) return "";
    const check = await persistence.checkpoint(state, ask);
    if (stopped()) return "";
    this.store?.event(state.id, "checkpoint", {
      progress: check.progress,
      ...(check.unavailable ? { unavailable: true } : {}),
      steps: state.steps,
      tokens: this.tokens,
      unmet: state.unmet().length,
    });
    if (check.unavailable) return "";
    if (!check.progress) throw Error(persistence.stuck(state, this.round));
    this.limit = Math.min(this.steps + this.round, this.maxSteps);
    this.calls = calls + this.round * 2;
    return persistence.roundNote(state);
  }
  // Text for the model when these steps must not run. Throws to end the task.
  // ahead: acting calls of the same message that were already let through.
  hold(steps, ahead = 0) {
    const state = this.ensure();
    if (!readOnly(steps)) {
      if (this.steps >= this.limit) throw Error(persistence.budget(state));
      if (this.steps + ahead >= this.limit)
        return (
          "Nothing ran. Actions left in this task: " +
          (this.limit - this.steps) +
          ". Send fewer calls."
        );
      // One action needs no plan. The second one does.
      if (
        this.steps - this.pointed + ahead > 0 &&
        !pointing(steps) &&
        !state.contract.length &&
        !state.nudged
      ) {
        state.nudged = true;
        return persistence.planFirst;
      }
    }
    if (state.discards(steps)) return persistence.keepShape;
    const loop = state.repeat(persistence.hash(steps));
    if (loop === "stop") throw Error(persistence.noProgress);
    return loop && persistence.replan;
  }
  // Written ahead: an intent with no matching done is an unknown outcome.
  intent(steps, note = "") {
    const state = this.ensure();
    const read = readOnly(steps);
    if (!read) {
      this.steps++;
      if (pointing(steps)) this.pointed++;
      // A question says nothing about whether the last mark is up.
      if (steps[0]?.action !== "ask") this.last = steps;
      state.steps++;
    }
    state.note(
      persistence.describe(steps, stepName) + persistence.typedIn(steps),
      note,
    );
    return persistence.logIntent(this.store, state, steps, {
      tool: stepName(steps[0]),
      read,
    });
  }
  acted(key, steps, result) {
    this.state?.hear(steps, result);
    this.store?.event(this.state?.id, "action_done", { key });
    if (this.state) this.store?.save(this.state);
  }
  // The task state shown to the model with each new screen.
  note() {
    return this.state ? this.state.block() : "";
  }
  // Whether this answer must pass the done-check. A single action without a
  // plan doesn't, so short voice commands stay quick.
  needsReview(answer) {
    const { state } = this;
    if (!state) return false;
    if (asks(answer)) {
      state.status = "awaiting_user";
      return false;
    }
    const acted = this.steps - this.pointed;
    if (
      (this.steps || state.resumed) &&
      !onlyShown(state, acted, this.last?.at(-1)?.drawn !== false) &&
      (state.contract.length || this.steps - this.pointed > 1)
    )
      return true;
    state.status = "done";
    return false;
  }
  view(request, frame) {
    return reviewView(this.persist, request, frame);
  }
  // ask(request) sends { system, prompt } to a separate reviewer and returns
  // its text. The result is { again } to keep working, or a final
  // { message, outcome }.
  async review(answer, ask, signal) {
    const { state } = this;
    // In background-window mode the image is only a placeholder. Nobody can
    // judge the work from it.
    const verdict = await persistence.review(
      state,
      answer,
      this.bound ? async () => null : ask,
      signal,
    );
    if (signal?.aborted) return {};
    this.store?.event(state.id, "verify", {
      ok: verdict.ok,
      ...(verdict.unavailable ? { unavailable: true } : {}),
      unmet: state.unmet().length,
    });
    if (verdict.ok) {
      state.status = "done";
      return { message: answer, outcome: "Finished" };
    }
    if (verdict.unavailable) {
      state.status = "awaiting_user";
      return { message: answer, unchecked: true, outcome: "Check result" };
    }
    if (!state.mayRetry()) {
      state.status = "failed";
      return { message: persistence.notDone(state), outcome: "Not done" };
    }
    return {
      again: persistence.sendBack(verdict) + "\n" + state.block(),
    };
  }
  close() {
    if (!this.state) return;
    if (this.state.status === "running") this.state.status = "paused";
    this.store?.save(this.state);
  }
}
// The answer shown when the reviewer could not be reached.
function unchecked(answer, tr) {
  const note = "Scend couldn’t check the result.";
  return [answer, tr?.(note) ?? note].filter(Boolean).join("\n\n");
}
module.exports = {
  TaskRun,
  guide,
  readOnly,
  pointing,
  onlyShown,
  reviewView,
  stepName,
  asks,
  unchecked,
};
