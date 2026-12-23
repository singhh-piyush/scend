const { test } = require("node:test");
const assert = require("node:assert/strict");
const { nativeStep } = require("../app/cua-actions");
const {
  pieces,
  line,
  paced,
  typeText,
  isEnter,
  stoppedNote,
  elsewhere,
} = require("../app/typing");

// A driver that records what it was sent, and a field the test controls.
function desk({ added = "", stuck = false, moveAfter, interrupt } = {}) {
  const sent = [];
  let completion = added,
    checks = 0;
  const cua = {
    connect: async () => {},
    cursor: async () => {},
    call: async (name, args) => {
      if (name === "type_text" && sent.length === interrupt)
        throw Object.assign(Error("Cua Driver · input interrupted: test"), {
          code: "CUA_INPUT_INTERRUPTED",
        });
      sent.push(name === "type_text" ? args.text : "<" + args.key + ">");
      if (args.key === "delete" && !stuck) completion = "";
      return { effect: "unverifiable" };
    },
  };
  const typing = {
    between: async () => ++checks !== moveAfter,
    completed: async () => completion !== "",
  };
  const run = (step, last) =>
    nativeStep(
      cua,
      step,
      null,
      null,
      new AbortController().signal,
      async () => {},
      null,
      false,
      { ...typing, last },
    );
  return { sent, run };
}
const type = (text) => ({ action: "type", text });
const enter = { action: "press", text: "enter" };

test("text is sent in pieces that keep characters and line breaks whole", () => {
  const text = "C:\\Users\\someone\\Documents\\report.txt 🌊🌊🌊🌊🌊\r\né\n";
  const parts = pieces(text);
  assert.equal(parts.join(""), text);
  for (const part of parts) {
    assert(part.length <= 16);
    assert(part.isWellFormed());
    assert(!part.startsWith("\n") || part === "\n");
  }
  assert.deepEqual(pieces("123456789012345\r\n"), ["123456789012345", "\r\n"]);
  assert.deepEqual(pieces(""), [""]);
});
test("a long path arrives in order and one short piece stays one call", async () => {
  const path = "C:\\Users\\someone\\Documents\\report-one.txt";
  const long = desk();
  await long.run(type(path));
  assert(long.sent.length > 1);
  assert.equal(long.sent.join(""), path);
  const short = desk();
  await short.run(type("report.txt"));
  assert.deepEqual(short.sent, ["report.txt"]);
});
test("typing stops when the window changes and never starts over", async () => {
  const path = "C:\\Users\\someone\\Documents\\report-one.txt\n";
  const moved = desk({ moveAfter: 2 });
  assert.deepEqual(await moved.run(type(path)), {
    typed: 32,
    total: path.length,
  });
  assert.equal(moved.sent.join(""), path.slice(0, 32));
  const refused = desk({ interrupt: 1 });
  const result = await refused.run(type(path));
  assert.deepEqual(result, { typed: 16, total: path.length });
  assert.equal(refused.sent.length, 1);
  assert.match(stoppedNote(result), /about 16 of \d+.*only the missing part/);
});
test("a completion is deleted before Enter, in the text or as its own step", async () => {
  const text = desk({ added: "/watch?v=1" });
  await text.run(type("www.example.com\n"));
  assert.deepEqual(text.sent, ["www.example.com", "<delete>", "\n"]);
  const apart = desk({ added: "/watch?v=1" });
  await apart.run(enter, "www.example.com");
  assert.deepEqual(apart.sent, ["<delete>", "<enter>"]);
  const plain = desk();
  await plain.run(enter, "www.example.com");
  assert.deepEqual(plain.sent, ["<enter>"]);
});
test("Enter is not sent while a completion stays or the window changed", async () => {
  const text = desk({ added: "/watch", stuck: true });
  const result = await text.run(type("www.example.com\n"));
  assert.equal(result.completed, true);
  assert.deepEqual(text.sent, ["www.example.com", "<delete>"]);
  assert.match(stoppedNote(result), /Enter was not sent/);
  for (const options of [
    { added: "/watch", stuck: true },
    { added: "/watch", moveAfter: 1 },
    { added: "/watch", moveAfter: 2 },
  ]) {
    const apart = desk(options);
    await assert.rejects(apart.run(enter, "www.example.com"), {
      code: "CUA_ENTER_NOT_SENT",
    });
    assert(!apart.sent.includes("<enter>"));
  }
});
test("text of several lines is left as it is", async () => {
  const several = desk({ added: "x" });
  await several.run(type("one\ntwo"));
  assert.deepEqual(several.sent, ["one\ntwo"]);
  assert.equal(line("one\ntwo"), null);
  assert.deepEqual(line("one\n"), { text: "one", enter: "\n" });
  assert(isEnter(enter) && isEnter({ action: "press", text: "alt+enter" }));
  assert(!isEnter({ action: "press", text: "end" }));
});
test("only another address counts as the wrong page", () => {
  for (const [typed, shown] of [
    ["www.example.com", "example.com"],
    ["example.com/", "https://www.example.com/"],
    ["example.com/a?b=1", "www.example.com/a?b=1"],
    ["cats and dogs", "www.example.com/search?q=cats"],
    ["example", "example.com"],
    ["www.example.com", null],
    ["www.example.com", "about:blank"],
  ])
    assert.equal(elsewhere(typed, shown), false, typed + " " + shown);
  for (const [typed, shown] of [
    ["www.example.com", "www.example.com/watch?v=abc123"],
    ["example.com/a", "example.com/b"],
    ["mail.example.com", "example.com"],
  ])
    assert.equal(elsewhere(typed, shown), true, typed + " " + shown);
});

test("Notepad gets its keys one by one, and an empty one the whole text at once", async () => {
  const win = (id) => ({ hwnd: 7, app: { id, pid: 42 } });
  assert.equal(paced(win("chrome.exe")), null);
  assert.equal(paced(null), null);
  const slowly = paced(win("Notepad.exe"));
  assert.equal(slowly.window_id, 7);
  assert.equal(slowly.delivery_mode, "foreground");
  const text = "The library opens at nine on weekdays.";
  const send = async (blank) => {
    const calls = [];
    const cua = { call: async (_, args) => calls.push(args) };
    await typeText(cua, { scope: "desktop", text }, undefined, {
      slowly,
      blank: async () => blank,
      between: async () => true,
      completed: async () => false,
    });
    return calls;
  };
  const whole = await send(true);
  assert.deepEqual(whole, [{ ...slowly, text }]);
  // Without a clear answer the text goes in pieces, with a check in between.
  const parts = await send(null);
  assert(parts.length > 1);
  assert.equal(parts.map((p) => p.text).join(""), text);
  assert(parts.every((p) => p.delay_ms > 0 && p.pid === 42 && !p.scope));
});

test("Shift+Delete in File Explorer isn't sent, and the model hears why", () => {
  const { forGoodNote } = require("../app/typing");
  const explorer = { app: { id: "explorer.exe" } };
  assert.match(
    forGoodNote("shift+delete", explorer, "win32"),
    /^Nothing ran: .* exactly this one item by its full path/,
  );
  assert.ok(forGoodNote("Shift + Del", explorer, "win32"));
  assert.equal(forGoodNote("delete", explorer, "win32"), "");
  assert.equal(
    forGoodNote("shift+delete", { app: { id: "notepad" } }, "win32"),
    "",
  );
  assert.equal(forGoodNote("shift+delete", null, "win32"), "");
  assert.equal(forGoodNote("shift+delete", explorer, "linux"), "");
});
