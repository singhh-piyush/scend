// Plays a recorded sentence into Scend's microphone and checks what the bar
// shows and what Whisper gets. Whisper and the model are small servers here.
// It uses no real microphone, sends no input and needs no key.
// --recordings (Windows): the same with "Show Scend in recordings" on. It
// checks whether other screen recorders can see Scend before, while and after
// someone talks.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
} = require("electron");
const { wave } = require("../app/speech");

const recordings = process.argv.includes("--recordings");
setTimeout(() => {
  console.error("Voice check timed out");
  process.exit(1);
}, 90000).unref();
process.on("unhandledRejection", (error) => {
  console.error(error);
  process.exit(1);
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scend-voice-"));
app.setPath("userData", dir);
process.env.XDG_CONFIG_HOME = path.join(dir, "xdg");
delete process.env.WAYLAND_DISPLAY;
app.getPreferredSystemLanguages = () => ["en-US"];

// Two seconds of typing, the sentence, then three quiet seconds, in a loop.
const sentence = fs.readFileSync(
  path.join(__dirname, "../test/fixtures/speech/sentence.pcm"),
);
const typing = Buffer.alloc(2 * 32000);
for (let i = 0; i < typing.length / 2; i++)
  typing.writeInt16LE(
    (Math.random() * 2 - 1) * 6000 * Math.exp(-(i % 2400) / 500),
    i * 2,
  );
const sound = path.join(dir, "microphone.wav");
fs.writeFileSync(
  sound,
  Buffer.from(
    wave(
      Buffer.concat([typing, sentence, Buffer.alloc(3 * 32000)]),
      16000,
    ).split(",")[1],
    "base64",
  ),
);
app.commandLine.appendSwitch("use-fake-device-for-media-stream");
app.commandLine.appendSwitch("use-file-for-fake-audio-capture", sound);

const clips = [],
  requests = [];
const serve = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const parts = [];
      for await (const part of req) parts.push(part);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(await handler(req.url, Buffer.concat(parts))));
    });
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });

// Input goes nowhere, and the test holds the shortcut.
const driver =
  process.platform === "linux"
    ? require("../app/linux").linux()
    : require("../app/native");
if (process.platform === "linux") require("../app/linux").linux = () => driver;
let held = false;
driver.spaceHeld = () => held;
const { Cua } = require("../app/cua");
Cua.prototype.connect = async () => new Map();
Cua.prototype.cursor = async () => {};
Cua.prototype.call = async () => ({});
// Nothing else can have focus here, and that would pause every task.
require("../app/input-guard").pauseReason = () => null;
// The first list of screens takes so long that the sentence starts before the
// screen is shared. Speaking must not refuse the screen.
const list = desktopCapturer.getSources.bind(desktopCapturer);
let slow = recordings ? 0 : 4500;
desktopCapturer.getSources = async (options) => {
  const late = slow;
  slow = 0;
  await wait(late);
  return list(options);
};
let press;
const register = globalShortcut.register.bind(globalShortcut);
globalShortcut.register = (keys, fn) => {
  if (keys !== "Control+Space") return register(keys, fn);
  press = fn;
  return true;
};

(async () => {
  process.env.SCEND_WHISPER_PORT = String(
    await serve((url, body) => {
      if (url === "/health") return { status: "ok" };
      clips.push({ at: performance.now(), size: body.length });
      return { text: "What did he say?" };
    }),
  );
  const port = await serve(async (_, body) => {
    requests.push(body.toString());
    // The words of the request stay for a moment. Thinking shows after them.
    await wait(1800);
    return {
      choices: [
        {
          finish_reason: "stop",
          message: { role: "assistant", content: "He said to ask not." },
        },
      ],
    };
  });
  const config = {
    provider: "custom",
    customBaseUrl: `http://127.0.0.1:${port}/v1`,
    models: { custom: "test-model" },
    language: "en",
    onboarded: true,
    speakReplies: false,
    holdToTalk: true,
    voicePause: "long",
    captureBar: recordings,
  };
  fs.writeFileSync(path.join(dir, "preferences.json"), JSON.stringify(config));
  require("../app/main");
  await app.whenReady();
  let bar;
  for (let i = 0; i < 200 && !(bar && press); i++) {
    bar = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("bar.html"),
    );
    await wait(50);
  }
  assert(bar && press, "The bar did not open");
  await wait(500);
  const run = (code) => bar.webContents.executeJavaScript(code);
  const look = () =>
    run(`(() => {
      const lines = $("lines");
      const state = bar.dataset.state;
      // The text says why voice did not start.
      if (state === "notice") return "notice: " + $("state").textContent.trim();
      // Your last words, after you stopped.
      if (spokenWords.held) return "words " + $("words").textContent.trim();
      if (state !== "listening" || lines.hidden) return state + (stream ? " · mic on" : "") ;
      return lines.classList.contains("waiting") ? "waits" : "hears";
    })()`);
  // Every change of the bar, with its time, until done() or the limit.
  async function watch(limit, done) {
    const seen = [];
    const start = performance.now();
    while (performance.now() - start < limit) {
      const now = await look();
      if (seen.at(-1)?.now !== now)
        seen.push({ now, at: Math.round(performance.now() - start) });
      if (done(seen, now)) break;
      await wait(20);
    }
    console.log(seen.map(({ now, at }) => `${at} ms ${now}`).join(" | "));
    return seen.map(({ now }) => now);
  }

  // Scend's windows that a screen recorder can't see now. Approval cards
  // aren't open here, and the app window is always kept out.
  const affinity =
    recordings &&
    require("koffi")
      .load("user32.dll")
      .func("int GetWindowDisplayAffinity(void *, _Out_ uint32_t *)");
  const pages = ["bar", "narrate", "overlay", "click-ripple"];
  const hidden = () => {
    const found = [];
    for (const win of BrowserWindow.getAllWindows()) {
      const name = path.basename(win.webContents.getURL(), ".html");
      if (!pages.includes(name)) continue;
      const value = [0];
      assert(affinity(win.getNativeWindowHandle().readBigUInt64LE(), value));
      if (value[0]) found.push(name);
    }
    return found;
  };
  // Every window that was hidden at some point while `during` ran.
  async function hiddenWhile(during) {
    const all = new Set();
    const timer = setInterval(() => hidden().forEach((n) => all.add(n)), 15);
    await during();
    clearInterval(timer);
    return [...all];
  }
  const answered = () =>
    BrowserWindow.getAllWindows().some((w) =>
      w.webContents.getURL().endsWith("narrate.html"),
    );
  async function checkRecordings() {
    const { CleanShot } = require("../app/clean-shot");
    const grab = CleanShot.prototype.grab;
    let pictures = 0;
    CleanShot.prototype.grab = async function (...args) {
      const shot = await grab.apply(this, args);
      if (shot) pictures++;
      return shot;
    };
    // One spoken request with its answer, then Stop.
    const talk = async () => {
      const before = requests.length;
      await run("beginVoice(); 0");
      for (let i = 0; i < 300 && !(requests.length > before); i++)
        await wait(50);
      assert(requests.length > before, "The sentence must be sent");
      for (let i = 0; i < 100 && (await run("busy")); i++) await wait(50);
      await wait(300);
      assert(await run("voice"), "It must still listen");
    };
    const stop = async () => {
      await run('scend.send("stop")');
      await wait(400);
      assert.equal(await run("!voice && !stream"), true);
    };
    assert.deepEqual(hidden(), []);
    assert.deepEqual(await hiddenWhile(talk), [], "Talking must not hide it");
    assert(pictures > 0, "The model must get a picture without Scend");
    assert(answered(), "The answer must have a window");
    await stop();
    assert.deepEqual(hidden(), []);
    console.log("Recorders see Scend while you talk and after");

    // Without that kind of picture, Scend hides only for each screenshot.
    CleanShot.prototype.grab = async () => null;
    const names = await hiddenWhile(talk);
    assert(names.includes("bar") && names.includes("narrate"), names.join());
    assert.deepEqual(hidden(), [], "It must show again while it listens");
    await stop();
    assert.deepEqual(hidden(), []);
    console.log("Hidden for a screenshot only, then visible again");

    // A service that gets the screen all the time.
    const { liveModels } = require("../app/providers");
    liveModels.custom = ["test-model"];
    await talk();
    assert(hidden().includes("bar") && hidden().includes("narrate"));
    await stop();
    assert.deepEqual(hidden(), [], "Stop must show every window again");
    delete liveModels.custom;
    console.log("Hidden while a live service watches, visible after Stop");
  }

  // A short press opens the bar and puts the app window away.
  press();
  for (let i = 0; i < 60 && !(await run("invoked")); i++) await wait(50);
  assert.equal(await run("invoked && !voice"), true);
  if (recordings) {
    await checkRecordings();
    return app.quit();
  }
  await run("beginVoice(); 0");
  const free = await watch(
    15000,
    (seen, now) => now === "waits" && seen.some((s) => s.now === "hears"),
  );
  const heard = free.indexOf("hears");
  assert.equal(free[heard - 1], "waits", "It must wait through the typing");
  // The pill writes the sentence, then thinks.
  const rest = free.slice(heard + 1);
  assert(rest.includes("words What did he say"), "It must show the words");
  assert(
    rest.some((now) => now.startsWith("thinking")),
    "Then it must think",
  );
  assert.equal(free.at(-1), "waits", "Then it must listen again");
  assert.equal(requests.length, 1, "One sentence is one request");
  assert.equal(slow, 0);
  assert(await run("!!display"), "Speaking must not refuse the screen");
  await run('scend.send("stop")');
  await wait(400);
  assert.equal(await run("!voice && !stream"), true);
  console.log("Typing ignored, one sentence heard, one request sent");

  const before = requests.length;
  held = true;
  press();
  const talk = watch(9000, (seen) => seen.some((s) => s.now === "hears"));
  assert((await talk).includes("hears"));
  // Let go in the middle of the sentence, without a pause.
  await wait(700);
  const letGo = performance.now();
  held = false;
  const after = await watch(5000, () => requests.length > before);
  assert(requests.length > before, "Letting go must send the sentence");
  console.log(`Sent ${Math.round(performance.now() - letGo)} ms after`);
  assert(!after.includes("hears") || after[0] === "hears");
  for (let i = 0; i < 100 && (await run("voice || busy")); i++) await wait(50);
  assert.equal(await run("!voice && !stream && !busy"), true);
  console.log("Holding the shortcut talked, and letting go closed the mic");

  // Held and let go during the typing: nothing was said.
  const count = requests.length;
  held = true;
  press();
  for (let i = 0; i < 100 && !(await run("audioReady")); i++) await wait(50);
  await wait(300);
  held = false;
  for (let i = 0; i < 60 && (await run("voice")); i++) await wait(50);
  assert.equal(await run("!voice && !stream && !busy"), true);
  await wait(200);
  assert.match(await run('$("state").textContent'), /Didn’t catch that/);
  assert.equal(requests.length, count);
  console.log("Nothing said: the bar says so and sends nothing");
  app.quit();
})();
