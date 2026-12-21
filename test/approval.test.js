const test = require("node:test");
const assert = require("node:assert/strict");
const { cost, named, needsHand } = require("../app/controls/cost");
const { cuaKind } = require("../app/approvals");
const { Answer, spokenAnswer } = require("../app/controls/answer");
const click = (effect) => ({ action: "click", x: 5, y: 5, effect });
const press = (text, effect) => ({ action: "press", text, effect });
const item = (name) => ({ name, role: "button" });
const browser = { id: "com.google.Chrome", name: "Google Chrome" };
const terminal = { id: "com.apple.Terminal", name: "Terminal" };
const chat = { id: "com.tinyspeck.slackmacgap", name: "Slack" };

test("buttons that pay, send or delete ask, whatever the model says", () => {
  for (const [name, kind] of [
    ["Pay $95.00", "pay"],
    ["Book now", "pay"],
    ["Place your order", "pay"],
    ["Subscribe", "pay"],
    ["Move to Trash", "delete"],
    ["Don’t Save", "delete"],
    ["Send", "send"],
    ["Post", "send"],
    ["Rename", "move"],
    ["Allow", "agree"],
    ["付款", "pay"],
    ["삭제", "delete"],
    ["Löschen", "delete"],
    ["Enviar", "send"],
    ["送信", "send"],
  ])
    assert.equal(cost(click("none"), { item: item(name) }), kind, name);
});

test("ending a subscription, booking or account asks", () => {
  for (const name of [
    "Unsubscribe",
    "Unsubscribe from all",
    "Cancel subscription",
    "Cancel your subscription",
    "CANCEL MEMBERSHIP",
    "End membership",
    "Cancel free trial",
    "Cancel plan",
    "Cancel booking",
    "Cancel my reservation",
    "Cancel meeting",
    "Close my account",
    "Deactivate account",
  ])
    assert.equal(cost(click("none"), { item: item(name) }), "delete", name);
  // Clicks through Cua Driver use the same words.
  assert.equal(cuaKind("click", { name: "Cancel subscription" }), "delete");
  // These only leave a dialog, stop a transfer or open a page.
  for (const name of [
    "Cancel",
    "Cancel changes",
    "Cancel download",
    "Cancel upload",
    "Cancellation policy",
    "Manage subscription",
    "Keep subscription",
    "Subscriptions",
    "Payments",
    "End call",
  ])
    assert.equal(cost(click("none"), { item: item(name) }), null, name);
});

test("ordinary clicks and typing don’t ask", () => {
  for (const name of [
    "Search",
    "Next",
    "Bookmarks",
    "Order history",
    "Posts",
    "Reply",
    "Format",
    "Settings",
    "Close",
  ])
    assert.equal(cost(click(), { item: item(name) }), null, name);
  assert.equal(cost(click("none"), {}), null);
  for (const step of [
    { action: "type", text: "Buy in bulk" },
    { action: "right_click", x: 5, y: 5 },
    { action: "copy_region" },
    press("primary+c"),
    press("primary+shift+t"),
    press("backspace"),
    press("shift+enter"),
  ])
    assert.equal(cost(step, { app: browser }), null, JSON.stringify(step));
  // Outside a browser, Return the model calls harmless stays quiet.
  const notepad = { id: "Notepad.exe", name: "Notepad" };
  assert.equal(cost(press("enter", "none"), { app: notepad }), null);
});

test("Ask for risky actions covers forms, purchases and credentials", () => {
  // Return or Space in a browser sends the focused form, whatever the model says.
  for (const key of ["enter", "space"])
    assert.equal(cost(press(key, "none"), { app: browser }), "submit", key);
  assert.equal(
    cost({ action: "type", text: "query\n", effect: "none" }, { app: browser }),
    "submit",
  );
  for (const [name, kind] of [
    ["Submit", "submit"],
    ["Sign in", "submit"],
    ["Log in", "submit"],
    ["Sign up", "submit"],
    ["Create account", "submit"],
    ["Confirm", "submit"],
    ["Se connecter", "submit"],
    ["登录", "submit"],
    ["로그인", "submit"],
    ["Upgrade", "pay"],
    ["Renew", "pay"],
    ["Pre-order", "pay"],
    ["Top up", "pay"],
    ["Start free trial", "pay"],
    ["Proceed to checkout", "pay"],
  ])
    assert.equal(cost(click("none"), { item: item(name) }), kind, name);
  // A password field asks, whatever is typed in it.
  assert.equal(
    cost({ action: "type", text: "hunter2" }, { field: { secret: true } }),
    "secret",
  );
  assert.equal(cost({ action: "type", text: "hunter2" }, { field: {} }), null);
  // Codes and keys ask from the text alone.
  for (const text of [
    "482913",
    "sk-proj-" + "ab1".repeat(7),
    "ghp_" + "ab1".repeat(10),
    "AKIA" + "A1".repeat(8),
  ])
    assert.equal(cost({ action: "type", text }, {}), "secret");
  // Ordinary text doesn't.
  for (const text of ["hello", "2026", "Meeting at 10:30", "Report 2026.docx"])
    assert.equal(cost({ action: "type", text }, {}), null, text);
  // A typed password beats a send: the more serious reason is shown.
  assert.equal(
    cost(
      { action: "type", text: "482913\n" },
      { app: chat, field: { secret: true } },
    ),
    "secret",
  );
  assert.equal(needsHand({ action: "type" }, "secret", null), true);
});

test("a model can add a question but never remove one", () => {
  assert.equal(cost(click("pay"), { item: item("Continue") }), "pay");
  assert.equal(cost(click("none"), { item: item("Delete") }), "delete");
  // The more expensive of two readings wins.
  assert.equal(cost(click("send"), { item: item("Pay now") }), "pay");
  assert.equal(cost(click("made up"), { item: item("Continue") }), null);
});

test("anything Scend can’t place asks first", () => {
  assert.equal(cost(click(), {}), "unknown");
  assert.equal(cost(press("enter"), { app: null }), "unknown");
  assert.equal(cost(press("enter", "none"), { app: null }), "unknown");
  assert.equal(cost(press("primary+alt+shift+enter"), {}), "send");
  assert.equal(cost(press("meta+x"), { app: browser }), "unknown");
});

test("Return runs commands in a terminal and sends in a chat", () => {
  for (const id of [
    "com.apple.Terminal",
    "com.googlecode.iterm2",
    "com.microsoft.VSCode",
    "WindowsTerminal.exe",
    "powershell.exe",
    "cmd.exe",
    "Code.exe",
  ]) {
    const app = { id, name: id };
    assert.equal(cost(press("enter", "none"), { app }), "run", id);
    assert.equal(
      cost({ action: "type", text: "ls\n", effect: "none" }, { app }),
      "run",
      id,
    );
    assert.equal(cost(press("primary+v", "none"), { app }), "run", id);
  }
  assert.equal(cost(press("enter", "none"), { app: chat }), "send");
  assert.equal(
    cost({ action: "type", text: "hi\n", effect: "none" }, { app: chat }),
    "send",
  );
});

test("keys that delete files ask on each system", () => {
  const explorer = { id: "explorer.exe", name: "explorer" };
  assert.equal(cost(press("primary+backspace"), { app: browser }), "delete");
  assert.equal(cost(press("shift+delete"), { app: explorer }), "delete");
  for (const [platform, app, kind] of [
    ["win32", explorer, "delete"],
    ["win32", null, "delete"],
    ["win32", browser, null],
    ["linux", browser, null],
    ["linux", null, "delete"],
  ])
    assert.equal(cost(press("delete"), { app, platform }), kind, platform);
});

test("paying, deleting, commands and unreadable buttons need a hand", () => {
  for (const kind of ["pay", "delete", "run", "unknown"])
    assert(needsHand(click(), kind, item("Continue")));
  assert(needsHand(click("none"), null, null));
  for (const kind of ["send", "move", "agree", null])
    assert(!needsHand(click(), kind, item("Continue")));
  assert(!needsHand({ action: "record" }, "record"));
});

test("only a whole “Allow” allows, and no is easy", () => {
  const words = { yes: "Allow", no: "Don’t send" };
  for (const text of ["Allow", "allow.", " ALLOW! "])
    assert.equal(spokenAnswer(text, words), true, text);
  for (const text of ["Don’t send", "dont send", "No", "Stop.", "cancel"])
    assert.equal(spokenAnswer(text, words), false, text);
  for (const text of [
    "",
    "allow it to run",
    "I would not allow that",
    "don't allow",
    "yes",
    "a loud",
  ])
    assert.notEqual(spokenAnswer(text, words), true, text);
  assert.equal(spokenAnswer("허용", { yes: "허용", no: "취소" }), true);
});

const block = (value) => {
  const samples = new Int16Array(320);
  samples.fill(value);
  return samples.buffer;
};
test("speech from before the question is never an answer to it", async () => {
  const answers = [];
  let clips = 0;
  const heard = new Answer({
    rate: 16000,
    words: { yes: "Allow", no: "Cancel" },
    answer: (yes) => answers.push(yes),
    transcribe: async () => (clips++, "Allow"),
  });
  const say = (loud, quiet) => {
    for (let i = 0; i < loud; i++) heard.audio(block(6000));
    for (let i = 0; i < quiet; i++) heard.audio(block(0));
  };
  say(30, 8); // Still finishing the earlier sentence.
  await new Promise(setImmediate);
  assert.equal(clips, 0);
  say(12, 30);
  await new Promise(setImmediate);
  assert.deepEqual(answers, [true]);
  heard.close();
  say(12, 30);
  await new Promise(setImmediate);
  assert.equal(clips, 1);
});

test("French local voice confirmation requires a complete affirmative reply", () => {
  const words = { yes: "Autoriser", no: "Annuler" };
  assert.equal(spokenAnswer("Autoriser !", words), true);
  assert.equal(spokenAnswer("Ne pas autoriser", words), null);
  assert.equal(spokenAnswer("Annule", words), false);
});
