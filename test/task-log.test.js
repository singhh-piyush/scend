const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { TaskLog } = require("../app/task-log");
const { Journal } = require("../app/tasks");

function finished(journal, provider = "custom") {
  journal.start(provider);
  const a = journal.step({ action: "launch", text: "Calculator" });
  a.state = "Sent";
  const b = journal.step({ action: "type", text: "secret typed text" });
  b.state = "Unconfirmed";
  const task = journal.active;
  journal.end("Finished");
  return task;
}

test("a task log holds actions and states, never typed text", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = new TaskLog(dir);
  const file = log.write(finished(new Journal()), {
    request: "Open Calculator",
    model: "m",
  });
  const text = fs.readFileSync(file, "utf8");
  assert.ok(!text.includes("secret typed text"));
  const lines = text.trim().split("\n").map(JSON.parse);
  assert.equal(lines[0].type, "task");
  assert.equal(lines[0].request, "Open Calculator");
  assert.equal(lines[0].model, "m");
  assert.deepEqual(
    lines.filter((l) => l.type === "step").map((l) => [l.action, l.state]),
    [
      ["launch", "Sent"],
      ["type", "Unconfirmed"],
    ],
  );
  assert.equal(lines.at(-1).status, "Finished");
  assert.equal(log.count(), 1);
});

test("old logs are pruned and clear removes only task logs", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "notes.txt"), "keep me");
  const log = new TaskLog(dir, { keep: 3 });
  const journal = new Journal();
  for (let i = 0; i < 5; i++) log.write(finished(journal));
  assert.equal(log.count(), 3);
  log.clear();
  assert.equal(log.count(), 0);
  assert.deepEqual(fs.readdirSync(dir), ["notes.txt"]);
});

test("recent tasks come newest first and skip damaged files", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = new TaskLog(dir);
  assert.deepEqual(log.recent(), []);
  const at = Date.UTC(2026, 11, 22, 9);
  for (const [i, request] of ["first", "second", "third"].entries()) {
    const task = { ...finished(new Journal()), at: at + i * 1000, usd: 0.5 };
    log.write(task, { request });
  }
  fs.writeFileSync(
    path.join(dir, "task-20261222-100000-000-abcd.jsonl"),
    '{"type":"task","at":"2026-12-22T10:00:00.000Z"}\n{"type":"st',
  );
  const recent = log.recent();
  assert.deepEqual(
    recent.map((task) => task.request),
    ["third", "second", "first"],
  );
  assert.equal(recent[0].status, "Finished");
  assert.equal(recent[0].at, at + 2000);
  assert.equal(recent[0].usd, 0.5);
  assert.deepEqual(
    recent[0].steps.map((s) => [s.action, s.state]),
    [
      ["launch", "Sent"],
      ["type", "Unconfirmed"],
    ],
  );
  assert.deepEqual(
    log.recent(2).map((task) => task.request),
    ["third"],
    "The damaged file counts, but isn't shown",
  );
  log.clear();
  assert.deepEqual(log.recent(), []);
});

test("the journal reports each finished task once", () => {
  const journal = new Journal();
  const ended = [];
  journal.onEnd = (task) => ended.push(task.status);
  journal.end("Interrupted"); // nothing running
  finished(journal);
  journal.start("custom");
  journal.start("custom"); // the second start interrupts the first
  journal.end("Stopped");
  assert.deepEqual(ended, ["Finished", "Interrupted", "Stopped"]);
});
