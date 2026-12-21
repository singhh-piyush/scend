const { test } = require("node:test");
const assert = require("node:assert/strict");
const { modelSteps, local, validate } = require("../app/commands");
const { openWebsite, webCommand, website } = require("../app/websites");
const { Recovery, stopReason } = require("../app/tasks");
const site = { action: "visit", text: "https://excalidraw.com/" };
test("only literal website commands bypass interpretation", () => {
  for (const phrase of [
    "visit https://excalidraw.com/",
    "va sur https://excalidraw.com",
  ])
    assert.deepEqual(local(phrase), site);
  for (const phrase of [
    "Ouvre Excalidraw",
    "Open Excalidraw",
    "ouvre github et gmail",
    "visit https://example.com then click",
    "open https://example.com",
    "visit https://example.test/",
  ])
    assert.equal(local(phrase), undefined, phrase);
  assert.equal(webCommand("visit Excalidraw"), undefined);
});
test("model chooses product destinations without any list of sites", () => {
  for (const action of ["open", "launch", "visit"])
    for (const text of ["HTTPS://EXCALIDRAW.COM/", "excalidraw.com"])
      assert.deepEqual(modelSteps([{ action, text }]), [site]);
  for (const name of ["Excalidraw", "YouTube", "Photo Lab 2026"])
    assert.deepEqual(modelSteps([{ action: "open", text: name }]), [
      { action: "launch", text: name },
    ]);
  assert.deepEqual(
    modelSteps([{ action: "visit", text: "canvas.example.org" }]),
    [{ action: "visit", text: "https://canvas.example.org/" }],
  );
  assert.deepEqual(modelSteps([{ action: "open", text: "Photo Lab 2026" }]), [
    { action: "launch", text: "Photo Lab 2026" },
  ]);
  assert.deepEqual(modelSteps([{ action: "open", text: "Chrome" }]), [
    { action: "open", text: "chrome" },
  ]);
  assert.throws(() => validate([{ action: "open", text: "YouTube" }]));
});
test("never forward model-supplied paths, private literals, credentials or schemes", async () => {
  for (const url of [
    "https://user@example.com",
    "https://example.com?token=secret",
    "https://example.com/#secret",
    "http://example.com",
    "http://localhost",
    "https://127.0.0.1/",
    "https://[::1]/",
    "https://localhost/",
    "https://test.local/",
    "https://example.com:222/",
    "https://example.com/a",
    "https://example.com\\evil",
    "file:///tmp",
    "javascript:alert(1)",
    "https://example.com\n.invalid",
    "https://a..example.com/",
    "foo.exe",
    "https://example.com@evil.com/",
    "__proto__",
    "https://аpple.com/",
  ]) {
    assert.equal(website(url), undefined, url);
    assert.throws(() => modelSteps([{ action: "visit", text: url }]), {
      code: "INVALID_DESTINATION",
    });
    await assert.rejects(
      openWebsite(
        { call: assert.fail },
        url,
        AbortSignal.timeout(1000),
        assert.fail,
      ),
      /Invalid website/,
    );
  }
});
test("Windows uses Cua URLs once, other desktops hand HTTPS to the OS, no second dispatch after uncertainty", async () => {
  for (const os of ["win32", "linux"]) {
    const calls = [],
      ctrl = new AbortController();
    const cua = {
      call: async (name, args, s) => {
        assert.equal(s, ctrl.signal);
        calls.push({ name, args });
      },
    };
    const send = () =>
      openWebsite(cua, site.text, ctrl.signal, (v) => calls.push(v), os);
    await send();
    ctrl.abort();
    await assert.rejects(send(), { name: "AbortError" });
    assert.deepEqual(
      calls,
      os === "win32"
        ? [{ name: "launch_app", args: { urls: [site.text] } }]
        : [site.text],
    );
  }
  const recovery = new Recovery();
  recovery.protect([site]);
  assert.throws(
    () =>
      recovery.assertFresh(
        modelSteps([{ action: "open", text: "excalidraw.com" }])[0],
      ),
    /already sent/,
  );
  let attempts = 0;
  await assert.rejects(
    openWebsite(
      {
        call: async () => {
          attempts++;
          throw Error("uncertain");
        },
      },
      site.text,
      new AbortController().signal,
      assert.fail,
      "win32",
    ),
    /uncertain/,
  );
  assert.equal(attempts, 1);
});
test("activity can identify a failure category without keeping private messages", () => {
  assert.equal(
    stopReason("No exact app match. private"),
    "Stopped · Destination",
  );
  assert.equal(stopReason("Gemini Live error: private"), "Stopped · Provider");
  assert.equal(stopReason("Cua Driver · private"), "Stopped · Driver");
  assert.equal(stopReason("Paused · private"), "Stopped · Input check");
  assert.equal(stopReason("private"), "Stopped");
  assert.equal(stopReason(""), "Cancelled");
});
