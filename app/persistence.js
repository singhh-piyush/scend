// Finish what it starts. The model writes a short done-contract up front,
// "finish" is only a request that must pass checks, a todo list stays at the end
// of the context, and a write-ahead log plus a snapshot let "continue" resume
// the last unfinished task after a stop or a restart. Everything stays local.
// The log never holds typed text, screenshots or keys, only tool names, a risk
// class, a hash that identifies each action, and a few named keys that can
// undo work (Escape, Delete, Ctrl+Z).
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const local = require("./local-checks");
const timing = require("./step-timing");

const MAX_CONDITIONS = 6,
  MAX_TODO = 8,
  // A failed done-check goes back to the model this many times, then the task
  // ends as "Not done".
  RETRIES = 2,
  // The same action this many times in a row forces a replan.
  REPEATS = 3,
  // Two forced replans that did not help end the task.
  REPLANS = 2;
const RESUMABLE = new Set(["running", "paused", "awaiting_user", "failed"]);

const planTool = {
  type: "function",
  name: "plan",
  description:
    "Write the done-contract in the same reply as your first action, then keep your todo list current. conditions: 1-6 short, checkable facts that must be true when the task is done (for a drawing, name its parts, such as a yellow circle with rays for a sun). Where one fits, add a check that Scend can do itself, which is faster than a review: file, contains, gone, open or closed. Use one only if it proves the whole condition. They are fixed after the first call. todo: the remaining steps, newest plan; call again to rewrite it.",
  parameters: {
    type: "object",
    required: ["conditions"],
    properties: {
      conditions: {
        type: "array",
        minItems: 1,
        maxItems: MAX_CONDITIONS,
        items: {
          type: "object",
          required: ["text"],
          properties: {
            text: { type: "string" },
            file: {
              type: "string",
              description: "Absolute path that must exist when done.",
            },
            contains: {
              type: "string",
              description:
                "With file: exact text the saved text file must contain.",
            },
            gone: {
              type: "string",
              description:
                "Absolute path that must no longer exist, say after a rename or move.",
            },
            open: {
              type: "string",
              description: "Name of the app whose window must be in front.",
            },
            closed: {
              type: "string",
              description: "Name of the app that must have no window left.",
            },
          },
        },
      },
      todo: {
        type: "array",
        maxItems: MAX_TODO,
        items: { type: "string" },
      },
      goal: {
        type: "string",
        description: "Only for a spoken request: the request in their words.",
      },
    },
  },
};

// For connections where Scend decides when to ask the model again. Its last
// look at a finished task and the review are the same look, so one is enough.
const finishingPlanTool = {
  ...planTool,
  parameters: {
    ...planTool.parameters,
    properties: {
      ...planTool.parameters.properties,
      finish: {
        type: "string",
        description:
          "Only when the actions in this same reply should complete the task: the short final answer for the person. The reviewer checks the screen straight away and the answer is shown if every condition is met. Leave it out if you still have to read something from the screen.",
      },
    },
  },
};

const guide = `Finish what you start. For anything longer than one action, call plan with 1-6 checkable done-conditions and a short todo list, in the same reply as your first action. Drawing or writing on the screen with annotate or narrate needs no plan. After each batch, say in one short line what changed. When you believe the task is complete, reply in plain text: your answer is checked against the conditions and a fresh screenshot by a separate reviewer, and you will be sent back to work if anything is unmet. Once every condition is met, leave the work alone and answer: no tidying up, no deselecting, no extra keys. Never give up early and never claim success you have not seen. When you expect the actions in a reply to complete the task, send plan with finish in that reply. If the same action does not work three times, replan with a different approach.`;

const clip = (value, n) =>
  typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, n)
    : "";

// The local check of a condition: one kind, and contains only with a file.
function checks(c) {
  for (const key of ["file", "gone", "open", "closed"]) {
    const value = c?.[key];
    if (typeof value !== "string" || !value.trim() || value.length > 400)
      continue;
    const text = key === "file" && c.contains;
    return {
      [key]: value.trim(),
      ...(typeof text === "string" && text.trim() && text.length <= 5000
        ? { contains: text }
        : {}),
    };
  }
  return {};
}

// Normalise whatever the model sent. Strings and objects are both accepted.
function parsePlan(args) {
  const conditions = (Array.isArray(args?.conditions) ? args.conditions : [])
    .map((c) =>
      typeof c === "string"
        ? { text: clip(c, 200) }
        : {
            text: clip(c?.text, 200),
            ...checks(c),
          },
    )
    .filter((c) => c.text)
    .slice(0, MAX_CONDITIONS);
  const todo = (Array.isArray(args?.todo) ? args.todo : [])
    .map((t) => clip(typeof t === "string" ? t : t?.text, 160))
    .filter(Boolean)
    .slice(0, MAX_TODO);
  return { conditions, todo };
}

const hash = (value) =>
  crypto
    .createHash("sha1")
    .update(JSON.stringify(value))
    .digest("hex")
    .slice(0, 10);
const risky =
  /(?:send|delete|remove|submit|pay|purchase|buy|publish|commit|format|overwrite|post)/i;
function riskOf(name, isRead) {
  if (isRead) return "read";
  return risky.test(String(name)) ? "irreversible" : "reversible";
}

// What the model is told when its steps did not run, or did not finish.
const planFirst =
  "Nothing ran. This takes more than one action, so call plan with 1-6 checkable done-conditions and a short todo, in the same reply as the action.";
const replan =
  "Nothing ran. That exact action was tried " +
  REPEATS +
  " times with no change. Replan: choose a different approach and rewrite your todo with plan.";
const keepShape =
  "Nothing ran. Escape right after a drag can delete the shape you just drew, as in Paint. A shape that is still selected is fine: leave it, or choose another tool to deselect it. Send Escape again only if you want to cancel that drag.";
const noProgress =
  "Stopped · No progress. The same action kept being tried. Check the window and ask again.";
const sendBack = (verdict) =>
  "Not finished. A reviewer checked the screen and these are unmet:\n" +
  verdict.critique +
  "\nFix only these. Leave everything that is already right as it is: do not undo, delete or redo it. Do not claim success until you can see it.";
const notDone = (state) =>
  "Not done: " + state.unmet().join("; ") + ". Say continue to keep going.";
function budget(state) {
  const unmet = state.unmet();
  return (
    "Stopped · Step limit. Budget used up after " +
    state.steps +
    " steps" +
    (unmet.length ? "; unmet: " + unmet.join("; ") : "") +
    ". Say continue to resume."
  );
}

const stuck = (state, steps) =>
  "Stopped · No progress. The last " +
  steps +
  " steps did not bring the task closer" +
  (state.unmet().length ? "; unmet: " + state.unmet().join("; ") : "") +
  ". Say continue to try again.";

// Keys that can remove finished work. Only these are ever named in the log.
const undoing = /^(?:esc|escape|delete|backspace|(?:primary|ctrl)\+[zx])$/i;
const escapes = (step) =>
  step?.action === "press"
    ? /^esc(?:ape)?$/i.test(String(step.text).trim())
    : step?.action === "cua" &&
      /"keys?"\s*:\s*\[?\s*"esc(?:ape)?"/i.test(String(step.text));
const drags = (step) =>
  step?.action === "drag" ||
  (step?.action === "cua" && /"tool"\s*:\s*"drag"/.test(String(step.text)));
// Steps that send no input leave the last shape as it was.
const passive = (step) =>
  /^(?:wait|label|box|line|move|narrate\w*)$/.test(step?.action) ||
  (step?.action === "cua" &&
    /"tool"\s*:\s*"(?:get_|list_|verify_)/.test(String(step.text)));

// One line for the reviewer, such as "drag x6, press escape".
function describe(steps, name = (step) => step?.action || "") {
  const parts = [];
  for (const step of steps) {
    const text =
      name(step) +
      (step?.action === "press" && undoing.test(step.text)
        ? " " + step.text
        : "");
    if (parts.at(-1)?.text === text) parts.at(-1).n++;
    else parts.push({ text, n: 1 });
  }
  return parts.map(({ text, n }) => text + (n > 1 ? " x" + n : "")).join(", ");
}

class TaskState {
  id = null;
  status = "running";
  contract = [];
  todo = [];
  ledger = [];
  steps = 0;
  tokens = 0;
  changed = "";
  retries = 0;
  // Reviews asked for before the model looked at its last action.
  early = 0;
  replans = 0;
  resumed = false;
  nudged = false;
  last = null;
  run = 0;
  fresh = false;
  warned = false;
  constructor(goal, platform = {}) {
    this.goal = clip(goal, 2000);
    this.platform = platform;
    this.startedAt = Date.now();
  }
  static from(snapshot, platform) {
    const state = new TaskState(snapshot.goal, platform);
    state.id = snapshot.id;
    state.contract = (snapshot.contract || []).map((c) => ({ ...c }));
    state.todo = [...(snapshot.todo || [])];
    state.steps = snapshot.steps || 0;
    state.resumed = true;
    return state;
  }
  // The contract is written once. Later calls only rewrite the todo list.
  setPlan(args) {
    const { conditions, todo } = parsePlan(args);
    const first = !this.contract.length && conditions.length > 0;
    if (first)
      this.contract = conditions.map((c) => ({
        ...c,
        before: local.before(c),
        met: false,
        evidence: "",
      }));
    if (todo.length) this.todo = todo;
    return first
      ? "Contract saved (" +
          this.contract.length +
          " conditions). It cannot be changed. Start working."
      : this.contract.length
        ? "Todo updated. The contract is fixed."
        : "Send at least one condition.";
  }
  // Used when the model never wrote a contract.
  ensureContract() {
    if (!this.contract.length)
      this.contract = [
        {
          text: "The request is fully done: " + clip(this.goal, 160),
          met: false,
          evidence: "",
        },
      ];
  }
  note(tool, text) {
    this.ledger.push({ tool, note: clip(text, 160) });
    if (this.ledger.length > 14) this.ledger.shift();
  }
  // Same action in a row. Returns "replan" at the limit, "stop" after too many.
  repeat(signature) {
    this.run = signature === this.last ? this.run + 1 : 1;
    this.last = signature;
    if (this.run < REPEATS) return null;
    this.run = 0;
    this.last = null;
    return ++this.replans >= REPLANS ? "stop" : "replan";
  }
  // True when these steps would press Escape on a shape drawn just before.
  // The model hears about it once; the same key sent again goes through.
  discards(steps) {
    let fresh = this.fresh;
    for (const step of steps) {
      if (drags(step)) fresh = true;
      else if (escapes(step)) {
        if (fresh && !this.warned) return (this.warned = true);
        fresh = false;
      } else if (!passive(step)) fresh = false;
    }
    this.fresh = fresh;
    this.warned = false;
    return false;
  }
  // The block kept at the end of the context, rebuilt each round.
  block() {
    const lines = ["Task state (" + this.steps + " steps used):"];
    if (this.contract.length) {
      lines.push("Done when:");
      this.contract.forEach((c, i) =>
        lines.push(" " + (i + 1) + ". [" + (c.met ? "x" : " ") + "] " + c.text),
      );
    } else
      lines.push(
        "No contract yet: call plan with your next action if the task takes more than one.",
      );
    if (this.todo.length) {
      lines.push("Todo:");
      this.todo.forEach((t) => lines.push(" - " + t));
    }
    if (this.resumed && !this.steps)
      lines.push(
        "Resumed: look at the screen, re-check every condition (some may already be met), then plan only what is left.",
      );
    return lines.join("\n");
  }
  unmet() {
    return this.contract.filter((c) => !c.met).map((c) => c.text);
  }
  snapshot() {
    return {
      id: this.id,
      goal: this.goal,
      status: this.status,
      updated: Date.now(),
      // The text to look for is typed text, which is never saved. Without it
      // the reviewer decides.
      contract: this.contract.map(({ contains, file, ...c }) => ({
        ...c,
        ...(file && !contains ? { file } : {}),
      })),
      todo: this.todo,
      steps: this.steps,
      platform: this.platform,
    };
  }
}

function judgePrompt(state, claim, conditions = state.contract) {
  const ledger = state.ledger
    .map((l, i) => i + 1 + ". " + l.tool + (l.note ? ": " + l.note : ""))
    .join("\n");
  return [
    "Request: " + JSON.stringify(state.goal),
    "Conditions:",
    ...conditions.map((c, i) => i + 1 + ". " + c.text),
    "What the agent did, one line per step:",
    ledger || "(nothing recorded)",
    "The agent's final claim: " + JSON.stringify(clip(claim, 400)),
    "The attached image is the screen now.",
  ].join("\n");
}
const judgeSystem = `You review whether a desktop task is really finished. Be sceptical: agents often claim success they did not check. Mark a condition met only when the screenshot shows direct evidence for it right now. A claim in the agent's own words is not evidence. A requested object must have its named parts (a sun needs rays, not just a circle). If the last steps include a key that can remove work (escape, delete, undo), look for a missing part before you mark anything met. Reply with JSON only: {"verdicts":[{"met":true|false,"evidence":"what you see, or what is missing"}]} with one entry per condition, in order.`;

// null unless every condition has a clear verdict with evidence. A gap in the
// review says nothing about the work, so it must not count as unmet.
function readVerdicts(text, count) {
  let list;
  try {
    const start = String(text).indexOf("{");
    const end = String(text).lastIndexOf("}");
    const data = JSON.parse(String(text).slice(start, end + 1));
    if (Array.isArray(data.verdicts)) list = data.verdicts;
  } catch {
    // The length check below rejects it.
  }
  if (list?.length !== count) return null;
  const verdicts = list.map((v) => ({
    met: v?.met,
    evidence: clip(v?.evidence, 200),
  }));
  return verdicts.every((v) => typeof v.met === "boolean" && v.evidence)
    ? verdicts
    : null;
}

// finish is a request. Local checks win, the judge covers the rest.
async function gate(state, { judge, env }) {
  state.ensureContract();
  let open;
  const look = () => {
    open = [];
    state.contract.forEach((c, i) => {
      const { met, evidence } = local.check(c, env);
      c.met = met === true;
      c.evidence = evidence;
      if (met === null) open.push(i);
    });
    return state.contract.filter((c, i) => !c.met && !open.includes(i));
  };
  // An app can still be writing the file.
  let wrong = look();
  if (wrong.length) {
    await delay(300);
    wrong = look();
  }
  // Counts only, never what a condition says. For the development log.
  timing.note({
    checks: {
      conditions: state.contract.length,
      local: state.contract.filter(
        (c) => c.file || c.gone || c.open || c.closed,
      ).length,
      sure: state.contract.length - open.length,
    },
  });
  // Already known to be unfinished, so there is nothing to ask a model.
  if (wrong.length) return unfinished(wrong);
  if (open.length) {
    const verdicts = await judge(open.map((i) => state.contract[i]));
    // No review is not a failed review. Sending the model back would make it
    // change work that may be finished.
    if (!verdicts) return { ok: false, unavailable: true, unmet: [] };
    open.forEach((i, k) => {
      state.contract[i].met = !!verdicts[k]?.met;
      state.contract[i].evidence = verdicts[k]?.evidence || "";
    });
  }
  return unfinished(state.contract.filter((c) => !c.met));
}
function unfinished(failed) {
  return {
    ok: !failed.length,
    unmet: failed.map((c) => c.text),
    critique: failed.map((c) => "- " + c.text + ": " + c.evidence).join("\n"),
  };
}

// Runs the gate with a separate reviewer. ask({ system, prompt }) returns the
// reviewer's text. A failed or unreadable reply is tried once more.
function review(state, claim, ask, signal) {
  return gate(state, {
    judge: async (conditions) => {
      const prompt = judgePrompt(state, claim, conditions);
      for (let i = 0; i < 2 && !signal?.aborted; i++) {
        try {
          const text = await ask({ system: judgeSystem, prompt });
          const verdicts = readVerdicts(text, conditions.length);
          if (verdicts) return verdicts;
        } catch {
          // Tried again, then reported as unavailable.
        }
      }
      return null;
    },
  });
}

const roundSystem = `You check on a desktop task that is still running. Be sceptical: the agent's own words are not evidence. Compare the screenshot with what was seen at the last check. progress is true only when something the request needs is now visibly there, or visibly closer to done, that was not there before. Opening menus, choosing tools, undoing, or redoing the same part is not progress. Mark a condition met only when the screenshot shows direct evidence for it. Reply with JSON only: {"verdicts":[{"met":true|false,"evidence":"what you see, or what is missing"}],"progress":true|false,"changed":"what is new since the last check"} with one verdict per condition, in order.`;

// Between rounds of a long task. Another round needs a condition that is newly
// met, or progress the reviewer can name. No clear review means no more
// spending: the task stops and "continue" resumes it.
async function checkpoint(state, ask, signal) {
  state.ensureContract();
  const before = state.contract.filter((c) => c.met).length;
  const prompt = [
    "Request: " + JSON.stringify(state.goal),
    "Conditions, with what was seen at the last check:",
    ...state.contract.map(
      (c, i) => i + 1 + ". " + c.text + " | " + (c.evidence || "not checked"),
    ),
    "New at the last check: " + (state.changed || "this is the first check"),
    "What the agent did lately, one line per step:",
    state.ledger.map((l) => l.tool).join("; ") || "(nothing recorded)",
    "The attached image is the screen now.",
  ].join("\n");
  for (let i = 0; i < 2 && !signal?.aborted; i++) {
    try {
      const text = String(await ask({ system: roundSystem, prompt }));
      const verdicts = readVerdicts(text, state.contract.length);
      const data =
        verdicts &&
        JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
      if (typeof data?.progress !== "boolean") continue;
      state.contract.forEach((c, k) => {
        c.met = c.file ? fileExists(c.file) : verdicts[k].met;
        c.evidence = verdicts[k].evidence;
      });
      state.changed = clip(data.changed, 200);
      const met = state.contract.filter((c) => c.met).length;
      return { progress: met > before || (data.progress && !!state.changed) };
    } catch {
      // Tried once more, then reported as unavailable.
    }
  }
  return { progress: false, unavailable: true };
}
// Replaces the steps of the finished round, so each round starts small.
const roundNote = (state) =>
  "Checkpoint after " +
  state.steps +
  " steps. A reviewer looked at the screen:\n" +
  state.contract
    .map((c) => "- [" + (c.met ? "x" : " ") + "] " + c.text + ": " + c.evidence)
    .join("\n") +
  "\nKeep what is already right. Continue with what is missing.";

// Written before the steps run. Returns the key that confirms them.
function logIntent(store, state, steps, { tool, read }) {
  const key = hash([steps, state?.steps, Date.now()]);
  const pressed = steps
    .filter((s) => s?.action === "press" && undoing.test(s.text))
    .map((s) => s.text.toLowerCase());
  store?.event(state?.id, "action_intent", {
    tool,
    key,
    risk: riskOf(tool, read),
    ...(pressed.length ? { pressed } : {}),
  });
  return key;
}

class TaskStore {
  constructor(dir, { keep = 20 } = {}) {
    this.dir = dir;
    this.keep = keep;
  }
  file(id, ext) {
    return path.join(this.dir, id + ext);
  }
  begin(state) {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
    } catch {
      return;
    }
    state.id ??=
      "t-" +
      new Date().toISOString().replace(/\D/g, "").slice(0, 17) +
      "-" +
      crypto.randomBytes(2).toString("hex");
    this.save(state);
    this.event(state.id, "task", { resumed: state.resumed });
    this.prune();
  }
  // Written ahead of every action. Failures never stop the task.
  event(id, type, data = {}) {
    if (!id) return;
    try {
      fs.appendFileSync(
        this.file(id, ".jsonl"),
        JSON.stringify({ at: Date.now(), type, ...data }) + "\n",
      );
    } catch {
      // The log is best effort.
    }
  }
  save(state) {
    if (!state.id) return;
    try {
      const target = this.file(state.id, ".json");
      fs.writeFileSync(target + ".tmp", JSON.stringify(state.snapshot()));
      fs.renameSync(target + ".tmp", target);
    } catch {
      // Best effort.
    }
  }
  names() {
    try {
      return fs
        .readdirSync(this.dir)
        .filter((n) => /^t-[\d]+-[0-9a-f]{4}\.json$/.test(n))
        .sort();
    } catch {
      return [];
    }
  }
  // The newest task, if it stopped before it was done and is still fresh.
  resumable(now = Date.now(), maxAge = 24 * 3600 * 1000) {
    const name = this.names().at(-1);
    if (!name) return null;
    try {
      const snapshot = JSON.parse(
        fs.readFileSync(path.join(this.dir, name), "utf8"),
      );
      return RESUMABLE.has(snapshot.status) &&
        snapshot.goal &&
        now - snapshot.updated < maxAge
        ? snapshot
        : null;
    } catch {
      return null;
    }
  }
  // Actions sent but never confirmed, for example after a crash.
  unknown(id) {
    const intents = new Map();
    try {
      for (const line of fs
        .readFileSync(this.file(id, ".jsonl"), "utf8")
        .split("\n")) {
        if (!line) continue;
        const e = JSON.parse(line);
        if (e.type === "action_intent") intents.set(e.key, e);
        if (e.type === "action_done") intents.delete(e.key);
      }
    } catch {
      return [];
    }
    return [...intents.values()];
  }
  prune() {
    for (const name of this.names().slice(0, -this.keep))
      for (const ext of [".json", ".jsonl"])
        fs.rmSync(this.file(name.replace(/\.json$/, ""), ext), { force: true });
  }
  clear() {
    for (const name of this.names())
      for (const ext of [".json", ".jsonl"])
        fs.rmSync(this.file(name.replace(/\.json$/, ""), ext), { force: true });
  }
}

// The request for "continue" after a stop or a restart.
function resumeRequest(snapshot, unknown = []) {
  const lines = [
    "Continue the unfinished task. Look at the screen first; the person may have changed it.",
    "Original request: " + JSON.stringify(snapshot.goal),
    "It stopped as: " + snapshot.status,
  ];
  if (snapshot.contract?.length)
    lines.push(
      "Done when (fixed):",
      ...snapshot.contract.map(
        (c, i) => " " + (i + 1) + ". [" + (c.met ? "x" : " ") + "] " + c.text,
      ),
    );
  if (snapshot.todo?.length)
    lines.push("Todo then:", ...snapshot.todo.map((t) => " - " + t));
  if (unknown.length)
    lines.push(
      "These actions were sent but their result is unknown: " +
        [...new Set(unknown.map((u) => u.tool))].join(", ") +
        ". Look at the screen and decide whether they worked before retrying; never repeat one that may have worked, especially anything that sends, deletes or pays.",
    );
  lines.push(
    "Re-check every condition from the screen (some may already be met), then plan only what is left.",
  );
  return lines.join("\n");
}

module.exports = {
  checkpoint,
  roundNote,
  stuck,
  RETRIES,
  REPEATS,
  REPLANS,
  planTool,
  finishingPlanTool,
  guide,
  parsePlan,
  hash,
  riskOf,
  TaskState,
  judgePrompt,
  judgeSystem,
  readVerdicts,
  gate,
  review,
  logIntent,
  describe,
  planFirst,
  replan,
  keepShape,
  noProgress,
  sendBack,
  notDone,
  budget,
  TaskStore,
  resumeRequest,
};
