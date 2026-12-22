// Local task log: one JSONL file per finished task, in <userData>/task-logs.
// It holds the request, connection, model, the actions with their states and
// timings, and how the task ended. It never holds typed text, screenshots,
// model replies or keys, and nothing here is sent anywhere. Settings can open
// the folder or clear it. Only the newest `keep` tasks are kept.
const fs = require("node:fs");
const path = require("node:path");

const NAME = /^task-\d{8}-\d{6}-\d{3}-[a-z0-9]{4}\.jsonl$/;
const stamp = (date) =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace("T", "-")
    .replace(".", "-")
    .slice(0, 19);

class TaskLog {
  constructor(dir, { keep = 500 } = {}) {
    this.dir = dir;
    this.keep = keep;
    // Files never change once written, so each is read once.
    this.read = new Map();
  }
  files() {
    try {
      return fs
        .readdirSync(this.dir)
        .filter((name) => NAME.test(name))
        .sort();
    } catch {
      return [];
    }
  }
  count() {
    return this.files().length;
  }
  // task: a finished Journal entry. meta: { request, model, version, os }.
  write(task, meta = {}) {
    if (!task) return null;
    const lines = [
      {
        type: "task",
        at: new Date(task.at).toISOString(),
        request: typeof meta.request === "string" ? meta.request : "",
        provider: task.provider,
        model: meta.model || null,
        simulation: !!task.simulation,
        version: meta.version || null,
        os: meta.os || null,
      },
      ...task.steps.map((s, i) => ({
        type: "step",
        n: i + 1,
        action: s.action,
        state: s.state,
        atMs: s.ms,
        checkMs: s.checkMs ?? null,
        durationMs: s.duration ?? null,
        ...(s.reason ? { reason: s.reason } : {}),
      })),
      {
        type: "end",
        status: task.status,
        elapsedMs: task.elapsed ?? null,
        steps: task.steps.length,
        tokens: task.tokens,
        usd: task.usd,
        discarded: task.discarded || 0,
        reason: task.reason || null,
        hint: task.hint || null,
      },
    ];
    const name =
      "task-" +
      stamp(new Date(task.at)) +
      "-" +
      Math.random().toString(36).slice(2, 6).padEnd(4, "0") +
      ".jsonl";
    fs.mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, name);
    fs.writeFileSync(
      file,
      lines.map((l) => JSON.stringify(l)).join("\n") + "\n",
    );
    this.prune();
    return file;
  }
  // The newest tasks first, as Home shows them.
  recent(count = 30) {
    const names = this.files().slice(-count).reverse();
    for (const name of this.read.keys())
      if (!names.includes(name)) this.read.delete(name);
    for (const name of names)
      if (!this.read.has(name)) this.read.set(name, this.summary(name));
    return names.map((name) => this.read.get(name)).filter(Boolean);
  }
  // Null for a file that was cut short or edited.
  summary(name) {
    try {
      const lines = fs
        .readFileSync(path.join(this.dir, name), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      const task = lines.find((l) => l.type === "task");
      const end = lines.find((l) => l.type === "end");
      const at = Date.parse(task.at);
      if (!end || Number.isNaN(at)) return null;
      return {
        id: name,
        at,
        request: String(task.request || ""),
        status: String(end.status || ""),
        hint: String(end.hint || ""),
        elapsed: end.elapsedMs,
        usd: end.usd,
        steps: lines
          .filter((l) => l.type === "step")
          .map((l) => ({
            action: String(l.action),
            state: String(l.state),
            duration: l.durationMs,
          })),
      };
    } catch {
      return null;
    }
  }
  prune() {
    const files = this.files();
    for (const name of files.slice(0, Math.max(0, files.length - this.keep)))
      fs.rmSync(path.join(this.dir, name), { force: true });
  }
  // Removes only task log files, never anything else in the folder.
  clear() {
    for (const name of this.files())
      fs.rmSync(path.join(this.dir, name), { force: true });
  }
}

module.exports = { TaskLog };
