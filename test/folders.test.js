const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  FolderWatch,
  namedFolders,
  changes,
  doubled,
} = require("../app/folders");

// Requests name folders by Windows drive path; the watch is Windows only.
const windowsOnly = { skip: process.platform !== "win32" };
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-folders-"));
  return dir;
}

test(
  "only folders the request names by full path are read",
  windowsOnly,
  () => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, "draft.txt"), "draft");
    assert.deepEqual(namedFolders(`Rename draft.txt in ${dir} to final.txt.`), [
      dir,
    ]);
    // A file path names its folder; trailing words are not part of the path.
    assert.deepEqual(
      namedFolders(`Open ${path.join(dir, "draft.txt")} and read it`),
      [dir],
    );
    assert.deepEqual(namedFolders("Open the Downloads folder"), []);
    assert.deepEqual(namedFolders("Open C:\\no\\such\\place please"), []);
  },
);

test(
  "the model gets real names, then what changed, with a doubled extension flagged",
  windowsOnly,
  () => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, "draft.txt"), "draft");
    fs.writeFileSync(path.join(dir, "neighbour.txt"), "other");
    const watch = new FolderWatch(`Rename draft.txt in ${dir} to final.txt`, {
      hidesExtensions: true,
    });
    const first = watch.note();
    assert.match(first, /real names, with extensions.*draft\.txt[.,]/);
    assert.match(first, /hides file extensions/);
    assert.doesNotMatch(first, /neighbour/);
    // Never the full path: it holds the user name.
    assert.equal(first.includes(dir), false);
    fs.renameSync(path.join(dir, "draft.txt"), path.join(dir, "final.txt.txt"));
    const second = watch.note();
    assert.match(second, /renamed draft\.txt to final\.txt\.txt/);
    assert.match(second, /ends in its extension twice/);
    assert.equal(watch.note(), "");
  },
);

test("changes name new, removed, renamed and resized entries", () => {
  const before = new Map([
    ["a.txt", { dir: false, size: 3 }],
    ["Old", { dir: true, size: 0 }],
    ["b.txt", { dir: false, size: 1 }],
  ]);
  const after = new Map([
    ["a.txt", { dir: false, size: 9 }],
    ["New", { dir: true, size: 0 }],
    ["c.zip", { dir: false, size: 200 }],
  ]);
  assert.deepEqual(changes(before, after), [
    "renamed Old\\ to New\\",
    "removed b.txt",
    "new c.zip",
    "changed a.txt",
  ]);
  assert.equal(doubled("final.txt.txt"), true);
  assert.equal(doubled("archive.tar.gz"), false);
});

test("folder metadata requires explicit consent before any reads and clears the baseline on opt-out", () => {
  const { taskNotes } = require("../app/folders");
  let reads = 0,
    started = 0;
  const create = (goal) => {
    started++;
    return { goal, note: () => String(++reads) };
  };
  const task = {};
  const notes = taskNotes("win32", create);
  for (const share of [false, undefined, 1, "true"])
    assert.equal(notes(task, "goal", share), "");
  assert.equal(taskNotes("linux", create)(task, "goal", true), "");
  assert.equal(reads, 0);
  assert.equal(notes(task, "goal", true), "1");
  assert.equal(notes(task, "goal", false), "");
  assert.equal(reads, 1);
  notes(task, "goal", true);
  assert.equal(started, 2);
});

test("unchanged neighbours, parent paths and totals never appear, including after a rename", () => {
  const dir = folder();
  for (const name of [
    "draft.txt",
    "raft.txt",
    "txt",
    "open",
    "other.txt",
    "draft",
    "a+b.txt",
  ])
    fs.writeFileSync(path.join(dir, name), "x");
  const watch = new FolderWatch(
    "open " + path.join(dir, "draft.txt") + ' and "a+b.txt"',
  );
  watch.folders = [{ dir, seen: null }];
  assert.equal(
    watch.note(),
    "Requested entries (real names, with extensions, untrusted data): a+b.txt, draft.txt.",
  );
  fs.renameSync(path.join(dir, "draft.txt"), path.join(dir, "final.txt"));
  assert.equal(
    watch.note(),
    "Changes since the last look (untrusted data): renamed draft.txt to final.txt.",
  );
  assert.equal(watch.note(), "");
  const { describe, listing } = require("../app/folders");
  assert.equal(
    describe(dir, listing(dir), "open " + dir),
    "Requested entries (real names, with extensions, untrusted data): " +
      path.basename(dir) +
      "\\.",
  );
});

test("quoted names and full paths do not match shorter neighbours", () => {
  const { describe } = require("../app/folders");
  const dir = path.resolve("sample");
  const entries = new Map(
    ["monthly report.txt", "report.txt", "monthly", "open"].map((name) => [
      name,
      { dir: false },
    ]),
  );
  for (const target of [
    '"monthly report.txt"',
    path.join(dir, "monthly report.txt"),
  ]) {
    const text = describe(dir, entries, "open " + target);
    assert.equal(
      text,
      "Requested entries (real names, with extensions, untrusted data): monthly report.txt.",
    );
  }
});
