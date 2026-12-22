// A follow-up question in the real app, from the model's tool call to the
// answer it reads back. Scend runs with an empty profile and a stand-in model
// on 127.0.0.1, and this script answers on the card. It opens windows but
// sends no input to other apps.
//   node scripts/start.js scripts/check-question.js [output-folder]
// SCEND_QUESTION_FOLD=1 also waits a minute for the card to fold away.
const { app, BrowserWindow, globalShortcut, screen } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { wave } = require("../app/speech");
app.commandLine.appendSwitch("force-prefers-no-reduced-motion");
// The microphone plays a recorded sentence and three quiet seconds, in a loop.
const sound = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), "scend-sound-")),
  "microphone.wav",
);
const sentence = fs.readFileSync(
  path.join(__dirname, "../test/fixtures/speech/sentence.pcm"),
);
fs.writeFileSync(
  sound,
  Buffer.from(
    wave(Buffer.concat([sentence, Buffer.alloc(3 * 32000)]), 16000).split(
      ",",
    )[1],
    "base64",
  ),
);
app.commandLine.appendSwitch("use-fake-device-for-media-stream");
app.commandLine.appendSwitch("use-fake-ui-for-media-stream");
app.commandLine.appendSwitch("use-file-for-fake-audio-capture", sound);
// This script holds the shortcut, so the real keyboard isn't needed.
const driver =
  process.platform === "linux"
    ? require("../app/linux").linux()
    : require("../app/native");
if (process.platform === "linux") require("../app/linux").linux = () => driver;
let held = false,
  press;
driver.spaceHeld = () => held;
const register = globalShortcut.register.bind(globalShortcut);
globalShortcut.register = (keys, fn) => {
  if (keys !== "Control+Space") return register(keys, fn);
  press = fn;
  return true;
};
const output = path.resolve(
  process.argv.slice(2).find((a) => !a.startsWith("-")) ||
    path.join(os.tmpdir(), "scend-question"),
);
const question = {
  question: "Where should the labels go?",
  options: [
    {
      label: "On the screen",
      detail: "Over the drawing. The file stays as it is.",
    },
    {
      label: "Inside Paint",
      detail: "Typed into the picture, so they save with it.",
    },
  ],
};

async function run() {
  fs.mkdirSync(output, { recursive: true });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "scend-question-"));
  // What the model was offered and told, per request.
  let requests = [],
    asks = true;
  const server = http.createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text || "{}");
    requests.push(body);
    const told = body.messages?.at(-1)?.role;
    const first = !body.messages?.some((m) => m.role === "tool");
    const message =
      first && asks && told
        ? {
            role: "assistant",
            tool_calls: [
              {
                id: "call-" + requests.length,
                type: "function",
                function: { name: "ask", arguments: JSON.stringify(question) },
              },
            ],
          }
        : { role: "assistant", content: "Finished." };
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: message.tool_calls ? "tool_calls" : "stop",
            message,
          },
        ],
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  // Stands in for local Whisper.
  let clips = 0;
  const whisper = http.createServer(async (request, response) => {
    for await (const chunk of request) void chunk;
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/health") return response.end('{"status":"ok"}');
    clips++;
    response.end(JSON.stringify({ text: " On the left, please. " }));
  });
  await new Promise((resolve) => whisper.listen(0, "127.0.0.1", resolve));
  process.env.SCEND_WHISPER_PORT = String(whisper.address().port);
  const root = "http://127.0.0.1:" + server.address().port + "/v1";
  process.env.SCEND_CUSTOM_API_KEY = "stand-in";
  process.env.SCEND_CUSTOM_BASE_URL = root;
  fs.writeFileSync(
    path.join(data, "preferences.json"),
    JSON.stringify({
      provider: "custom",
      customBaseUrl: root,
      models: { custom: "stand-in" },
      onboarded: true,
      language: "en",
      holdToTalk: true,
      automaticUpdates: false,
    }),
  );
  app.setPath("userData", data);
  const { submit } = require("../app/main");
  await app.whenReady();
  const pageOf = (file) =>
    BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL().endsWith(file),
    );
  const until = async (what, test, ms = 15000) => {
    const end = Date.now() + ms;
    for (;;) {
      const value = await test();
      if (value) return value;
      if (Date.now() > end)
        throw Error(
          "Timed out: " +
            what +
            " · " +
            (await pageOf("bar.html")?.webContents.executeJavaScript(
              "[bar.dataset.state, message, progressText].join(' | ')",
            )) +
            " · " +
            requests.length +
            " requests",
        );
      await wait(50);
    }
  };
  const bar = await until("the bar", () => pageOf("bar.html"));
  await wait(2500);
  pageOf("desktop.html")?.hide();
  bar.showInactive();
  // Keep the real pointer out of it: moving it would pause the task.
  const still = screen.getCursorScreenPoint();
  screen.getCursorScreenPoint = () => still;
  const inBar = (js) => bar.webContents.executeJavaScript(js, true);
  const state = () => inBar("bar.dataset.state");
  const card = () =>
    until("the card", async () => {
      const w = pageOf("review.html");
      return (
        w &&
        (await w.webContents
          .executeJavaScript('document.body.classList.contains("settled")')
          .catch(() => false)) &&
        w
      );
    });
  const gone = () => until("the card to close", () => !pageOf("review.html"));
  const picture = async (win, name) => {
    await wait(350);
    fs.writeFileSync(
      path.join(output, name + ".png"),
      (await win.webContents.capturePage()).toPNG(),
    );
  };
  const click = async (win, selector) => {
    const at = await win.webContents.executeJavaScript(
      `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`,
    );
    for (const type of ["mouseDown", "mouseUp"])
      win.webContents.sendInputEvent({
        type,
        ...at,
        button: "left",
        clickCount: 1,
      });
  };
  const told = () =>
    requests
      .at(-1)
      ?.messages.filter((m) => m.role === "tool")
      .map((m) => m.content)
      .join("\n") || "";
  const begin = (text) => {
    requests = [];
    submit(null, text);
  };
  const ended = () =>
    until("the task to end", async () => !(await inBar("busy")));

  begin("add fun facts to the sun");
  let win = await card();
  await picture(win, "question");
  assert(requests[0].tools.some((t) => t.function.name === "ask"));
  await wait(1200);
  assert.equal(requests.length, 1, "the model waits for the answer");
  await click(win, "#choices button:nth-child(2)");
  await gone();
  await ended();
  assert.match(told(), /The user answered: "Inside Paint"/);
  console.log("PASS a clicked answer reaches the model");

  begin("add more facts to the sun");
  win = await card();
  await click(win, "#ownText");
  await wait(150);
  await win.webContents.insertText("Next to it, in blue");
  await picture(win, "own-answer");
  await click(win, "#send");
  await gone();
  await ended();
  assert.match(told(), /The user answered: "Next to it, in blue"/);
  console.log("PASS a typed answer reaches the model");

  const micClosed = () =>
    until("the mic to close", () => inBar("!stream && !voice"));
  const micOffered = (w) =>
    until("the mic button", () =>
      w.webContents.executeJavaScript(
        '!document.querySelector("#speak").hidden',
      ),
    );
  begin("add facts about the moon");
  win = await card();
  await micOffered(win);
  assert.equal(await inBar("!stream"), true, "the mic waits for a click");
  await click(win, "#speak");
  await until("the mic", () => inBar("audioReady"));
  await picture(win, "listening");
  await gone();
  await ended();
  assert.match(told(), /The user answered: "On the left, please"/);
  assert(clips > 0);
  await micClosed();
  console.log("PASS a spoken answer reaches the model and the mic closes");

  begin("add facts about the stars");
  win = await card();
  await micOffered(win);
  held = true;
  press();
  await until("Scend to hear", () => inBar("hearing"));
  await wait(700);
  held = false;
  await until("the mic to close", () => inBar("!stream"), 1500);
  await gone();
  await ended();
  assert.match(told(), /The user answered: "On the left, please"/);
  assert.equal(requests.length, 2, "the task went on");
  await micClosed();
  console.log("PASS holding the shortcut answers the question");

  begin("add one last fact");
  win = await card();
  const height = win.getBounds().height;
  assert(height > 170 && height <= 480, "the card fits: " + height);
  await click(win, "#stop");
  await gone();
  await ended();
  assert.equal(requests.length, 1, "Stop ends the task with no answer sent");
  console.log("PASS Stop ends a waiting question");

  if (process.env.SCEND_QUESTION_FOLD) {
    begin("add a title to the sun");
    await card();
    await until("the fold", async () => (await state()) === "asking", 70000);
    await gone();
    await picture(bar, "folded");
    assert.equal(requests.length, 1);
    await click(bar, "#state");
    win = await card();
    await click(win, "#choices button");
    await gone();
    await ended();
    assert.match(told(), /The user answered: "On the screen"/);
    console.log("PASS a folded question opens again and takes an answer");
  }
  console.log("Pictures: " + output);
  server.close();
  whisper.close();
  try {
    fs.rmSync(data, { recursive: true, force: true });
    fs.rmSync(path.dirname(sound), { recursive: true, force: true });
  } catch {
    // Windows keeps the profile locked until the app has quit.
  }
}
setTimeout(() => {
  console.error("The question check timed out");
  app.exit(1);
}, 150000).unref();
run().then(
  () => app.exit(0),
  (error) => {
    console.error("FAIL", error);
    app.exit(1);
  },
);
