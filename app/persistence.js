// Finish what it starts. The model writes a short done-contract up front,
// "finish" is only a request that must pass checks, a todo list stays at the end
// of the context, and a write-ahead log plus a snapshot let "continue" resume
// the last unfinished task after a stop or a restart. Everything stays local.
// The log never holds typed text, screenshots or keys, only tool names, a risk
// class and a hash that identifies each action.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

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
    "Write the done-contract before you act, then keep your todo list current. conditions: 1-6 short, checkable facts that must be true when the task is done (for a drawing, name its parts, such as a yellow circle with rays for a sun). Give file (an absolute path) when a file must exist. They are fixed after the first call. todo: the remaining steps, newest plan; call again to rewrite it.",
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
          },
        },
      },
      todo: {
        type: "array",
        maxItems: MAX_TODO,
        items: { type: "string" },
      },
    },
  },
};

const guide = `Finish what you start. Before your first action, call plan with 1-6 checkable done-conditions and a short todo list. After each batch, say in one short line what changed. When you believe the task is complete, reply in plain text: your answer is checked against the conditions and a fresh screenshot by a separate reviewer, and you will be sent back to work if anything is unmet. Never give up early and never claim success you have not seen. If the same action does not work three times, replan with a different approach.`;

const clip = (value, n) =>
  typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, n)
    : "";

// Normalise whatever the model sent. Strings and objects are both accepted.
function parsePlan(args) {
  const conditions = (Array.isArray(args?.conditions) ? args.conditions : [])
    .map((c) =>
      typeof c === "string"
        ? { text: clip(c, 200) }
        : {
            text: clip(c?.text, 200),
            ...(typeof c?.file === "string" && c.file.length <= 400
              ? { file: c.file.trim() }
              : {}),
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

// Existence only. Never reads a file's content.
function fileExists(file, home = os.homedir()) {
  const text = String(file || "").replace(/^~(?=$|[\\/])/, home);
  if (!path.isAbsolute(text) || text.includes("\0")) return false;
  try {
    fs.statSync(text);
    return true;
  } catch {
    return false;
  }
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

class TaskState {
  id = null;
  status = "running";
  contract = [];
  todo = [];
  ledger = [];
  steps = 0;
  retries = 0;
  replans = 0;
  resumed = false;
  nudged = false;
  last = null;
  run = 0;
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
  // The block kept at the end of the context, rebuilt each round.
  block() {
    const lines = ["Task state (" + this.steps + " steps used):"];
    if (this.contract.length) {
      lines.push("Done when:");
      this.contract.forEach((c, i) =>
        lines.push(" " + (i + 1) + ". [" + (c.met ? "x" : " ") + "] " + c.text),
      );
    } else lines.push("No contract yet: call plan before acting.");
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
      contract: this.contract,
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
const judgeSystem = `You review whether a desktop task is really finished. Be sceptical: agents often claim success they did not check. Mark a condition met only when the screenshot shows direct evidence for it right now. A claim in the agent's own words is not evidence. A requested object must have its named parts (a sun needs rays, not just a circle). Reply with JSON only: {"verdicts":[{"met":true|false,"evidence":"what you see, or what is missing"}]} with one entry per condition, in order.`;

function parseVerdicts(text, count) {
  let list = [];
  try {
    const start = String(text).indexOf("{");
    const end = String(text).lastIndexOf("}");
    const data = JSON.parse(String(text).slice(start, end + 1));
    if (Array.isArray(data.verdicts)) list = data.verdicts;
  } catch {
    // An unreadable verdict counts as not confirmed.
  }
  return Array.from({ length: count }, (_, i) => ({
    met: list[i]?.met === true && clip(list[i]?.evidence, 200).length > 0,
    evidence:
      clip(list[i]?.evidence, 200) || "The reviewer did not confirm this.",
  }));
}

// finish is a request. Deterministic checks win, the judge covers the rest.
async function gate(state, { exists = fileExists, judge }) {
  state.ensureContract();
  const open = [];
  state.contract.forEach((c, i) => {
    if (c.file) {
      c.met = exists(c.file);
      c.evidence = c.met ? "file exists" : "file not found";
    } else open.push(i);
  });
  if (open.length) {
    const verdicts = await judge(open.map((i) => state.contract[i]));
    open.forEach((i, k) => {
      state.contract[i].met = !!verdicts[k]?.met;
      state.contract[i].evidence = verdicts[k]?.evidence || "";
    });
  }
  const failed = state.contract.filter((c) => !c.met);
  return {
    ok: !failed.length,
    unmet: failed.map((c) => c.text),
    critique: failed.map((c) => "- " + c.text + ": " + c.evidence).join("\n"),
  };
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
  RETRIES,
  REPEATS,
  REPLANS,
  planTool,
  guide,
  parsePlan,
  fileExists,
  hash,
  riskOf,
  TaskState,
  judgePrompt,
  judgeSystem,
  parseVerdicts,
  gate,
  TaskStore,
  resumeRequest,
};
