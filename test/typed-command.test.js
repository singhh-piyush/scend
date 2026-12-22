const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setImmediate: tick } = require("node:timers/promises");

function loadCommand(t, Client, driver = {}, cursor, fixture) {
  const ipcMain = new EventEmitter();
  ipcMain.handle = () => {};
  // Load the real command handler with no desktop, credentials, or provider.
  function stub(name, exports) {
    const id = require.resolve(name);
    const original = require.cache[id];
    require.cache[id] = { loaded: true, exports };
    t.after(() => {
      if (original) require.cache[id] = original;
      else delete require.cache[id];
    });
  }
  const display = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1280, height: 800 },
  };
  stub("electron", {
    ipcMain,
    app: { requestSingleInstanceLock: () => false, quit() {}, on() {} },
    globalShortcut: { isRegistered: () => true, unregister() {} },
    session: { fromPartition: () => ({ fetch }) },
    screen: {
      getCursorScreenPoint: cursor,
      getPrimaryDisplay: () => display,
      getAllDisplays: () => [display],
    },
  });
  stub("../app/updates", { Updates: class {} });
  stub("../app/native", driver);
  stub("../app/cua", {
    Cua: class {
      available = false;
      close() {}
    },
  });
  stub("../app/linux", { linux: () => driver });
  // Stay in this process whatever desktop session runs the tests.
  stub("../app/linux-startup", {
    ...require("../app/linux-startup"),
    needsX11: () => false,
  });
  stub("../app/controls/platform", { platformAccess: () => ({ close() {} }) });
  stub("../app/providers", {
    replyVoice: require("../app/providers").replyVoice,
    liveModels: require("../app/providers").liveModels,
    takeProviderEnvironment: () => ({}),
    availableKey: () => "chatgpt",
    readKey: () => "",
    modelSettings: () => ({}),
  });
  stub("../app/codex", { Subscription: Client });
  fixture?.(stub);
  const main = require.resolve("../app/main");
  t.after(() => delete require.cache[main]);
  assert.equal(typeof require("../app/main").submit, "function");
  return require("../app/main").submit;
}

test("a late typed command failure cannot stop its replacement", async (t) => {
  const attempts = [];
  const errors = [];
  let restartOnAsk = false;
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
    }
    ask() {
      if (restartOnAsk) this.interrupt();
      const attempt = Promise.withResolvers();
      attempts.push(attempt);
      return attempt.promise;
    }
    fail(message) {
      errors.push(message);
    }
  }
  const command = loadCommand(t, Client);
  const first = command(null, "Describe this picture");
  await tick();
  const second = command(null, "Describe the other picture");
  await tick();
  assert.equal(attempts.length, 2);
  attempts[0].reject(Error("stale"));
  await first;
  assert.deepEqual(errors, []);
  attempts[1].reject(Error("current"));
  await second;
  assert.deepEqual(errors, ["current"]);

  // OpenAI Realtime interrupts synchronously at the start of ask().
  restartOnAsk = true;
  const third = command(null, "Describe the last picture");
  await tick();
  attempts[2].reject(Error("current after restart"));
  await third;
  assert.deepEqual(errors, ["current", "current after restart"]);
});

test("only a held Enter waits and takeover prevents dispatch", async (t) => {
  const attempts = [];
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      attempts.push(text);
    }
  }
  let active = "first-window";
  let x = 0;
  let held = true;
  let change;
  const checks = [];
  const driver = {
    active: () => active,
    enterHeld: () => held,
    async waitForEnterRelease({ interrupted }) {
      checks.push(interrupted());
      change();
      const paused = interrupted();
      checks.push(Boolean(paused));
      if (paused) throw Error("Paused · You took control");
    },
  };
  const command = loadCommand(t, Client, driver, () => ({ x, y: 0 }));
  change = () => (active = "replacement-window");
  await command(null, "Describe the first picture");
  change = () => (x += 80);
  await command(null, "Describe the second picture");
  assert.deepEqual(checks, [false, true, false, true]);
  assert.deepEqual(attempts, []);

  change = () => (held = false);
  await command(null, "Describe the third picture");
  // A button submit may have no foreground window as the bar blurs.
  active = null;
  await command(null, "Describe the fourth picture");
  assert.deepEqual(checks, [false, true, false, true, false, false]);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0], "Describe the third picture");
  // The third never finished, so the model hears of it with the fourth.
  assert.match(
    attempts[1],
    /^Describe the fourth picture\n\nThe previous task in this session\..*"request":"Describe the third picture","ended":"Interrupted"/,
  );
});

test("the command handler skips a duplicate website and blocks queued input until a fresh observation", async (t) => {
  let model;
  class Client {
    constructor(_, callbacks) {
      model = callbacks;
      this.interrupt = callbacks.cancel;
    }
    async ask() {}
  }
  const opened = [];
  const command = loadCommand(
    t,
    Client,
    {},
    () => ({ x: 1, y: 2 }),
    (stub) => {
      const guards = require("../app/controls/guard");
      stub("../app/controls/guard", {
        ...guards,
        Guard: class extends guards.Guard {
          map() {
            return Promise.resolve([]);
          }
          async settle() {}
        },
      });
      stub("../app/websites", {
        ...require("../app/websites"),
        openWebsite: async (_, url) => opened.push(url),
      });
    },
  );
  await command(null, "Look up something on the web");
  model.goalKnown("visit https://example.org/");
  const first = [{ action: "visit", text: "https://example.org/" }];
  await model.act(first);
  const progress = await model.observe("new page");
  assert.match(progress, /Current request .*example\.org/);
  assert.match(await model.act(first), /already sent/);
  assert.match(
    await model.act([{ action: "type", text: "ignored" }]),
    /Inspect the next screen/,
  );
  await model.observe("fresh");
  model.goalKnown("visit https://example.com/");
  await model.act([{ action: "visit", text: "https://example.com/" }]);
  const next = await model.observe("updated");
  assert.match(next, /Current request .*example\.com/);
  assert.doesNotMatch(next, /example\.org/);
  assert.deepEqual(opened, ["https://example.org/", "https://example.com/"]);
});
