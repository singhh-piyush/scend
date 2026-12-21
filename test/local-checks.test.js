const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const local = require("../app/local-checks");
const p = require("../app/persistence");

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-local-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const planned = (c, env) => ({ ...c, before: local.before(c, env) });
const met = (c, env) => local.check(c, env).met;

test("a file check needs the file to be new, and a missing one is a clear no", (t) => {
  const file = path.join(folder(t), "list.txt");
  const c = planned({ file });
  assert.equal(met(c), false);
  fs.writeFileSync(file, "eggs");
  assert.equal(met(c), true);
  assert.equal(met(planned({ file })), null, "it was there before the task");
  for (const odd of ["list.txt", "\\\\server\\share\\a.txt", "//server/a.txt"])
    assert.equal(met(planned({ file: odd })), null, odd);
});

test("contains reads text files, and a text it can't find is only unsure", (t) => {
  const file = path.join(folder(t), "note.txt");
  fs.writeFileSync(file, "");
  const c = planned({ file, contains: "eggs\nmilk" });
  assert.equal(met(c), null);
  fs.writeFileSync(file, "Shopping:\r\neggs\r\nmilk\r\n");
  assert.equal(met(c), true);
  fs.writeFileSync(file, Buffer.from("\ufeffeggs\r\nmilk", "utf16le"));
  assert.equal(met(c), true);
  assert.equal(met(planned({ file, contains: "eggs" })), null, "was there");
  assert.equal(met({ file: path.dirname(file), contains: "eggs" }), null);
});

test("gone needs the path to have been there", (t) => {
  const file = path.join(folder(t), "draft.txt");
  assert.equal(met(planned({ gone: file })), null);
  fs.writeFileSync(file, "x");
  const c = planned({ gone: file });
  assert.equal(met(c), false);
  fs.rmSync(file);
  assert.equal(met(c), true);
});

test("window checks only ever say yes or unsure", () => {
  const paint = { app: { name: "mspaint" }, title: "Untitled - Paint" };
  const chat = { app: { name: "chat" }, title: "About Paint - Chat" };
  const env = (front, ...others) => ({
    front: () => front,
    windows: () => [front, ...others],
  });
  const open = planned({ open: "Paint" }, env(chat));
  assert.equal(met(open, env(chat, paint)), null, "not in front");
  assert.equal(met(open, env(paint)), true);
  assert.equal(met(planned({ open: "paint" }, env(paint)), env(paint)), null);

  const closed = planned({ closed: "Paint" }, env(paint, chat));
  assert.equal(met(closed, env(chat, paint)), null);
  assert.equal(met(closed, env(chat)), true);
  // A Store app that can't be named could be the one.
  assert.equal(met(closed, env(chat, { app: null, title: "Pictures" })), null);
  assert.equal(met(planned({ closed: "Pain" }, env(paint)), env(chat)), null);
  // Not Windows: nothing is known.
  const none = { front: () => undefined, windows: () => undefined };
  assert.equal(met(planned({ closed: "Paint" }, none), none), null);
  assert.equal(met(planned({ open: "Paint" }, none), none), null);
  const broken = {
    front() {
      throw Error("no");
    },
  };
  assert.equal(met(planned({ open: "Paint" }, broken), broken), null);
});

test("the reviewer is asked only about conditions the rules can't answer", async (t) => {
  const dir = folder(t);
  const file = path.join(dir, "todo.txt");
  const state = new p.TaskState("Write todo.txt and make it bold");
  state.setPlan({
    conditions: [
      { text: "todo.txt says Buy stamps", file, contains: "Buy stamps" },
      "The text is bold",
    ],
  });
  const asked = [];
  const judge = async (conditions) => {
    asked.push(conditions.map((c) => c.text));
    return conditions.map(() => ({ met: true, evidence: "seen" }));
  };
  let verdict = await p.gate(state, { judge });
  assert.equal(verdict.ok, false);
  assert.deepEqual(verdict.unmet, ["todo.txt says Buy stamps"]);
  assert.deepEqual(asked, [], "a missing file needs no reviewer");
  fs.writeFileSync(file, "Buy stamps");
  verdict = await p.gate(state, { judge });
  assert.equal(verdict.ok, true);
  assert.deepEqual(asked, [["The text is bold"]]);
  // The text to look for is typed text. It must not reach the saved state.
  const saved = state.snapshot();
  assert.doesNotMatch(JSON.stringify(saved.contract[0]), /contains/);
  assert.equal(saved.contract[0].file, undefined);
  assert.equal(state.contract[0].contains, "Buy stamps");
});
