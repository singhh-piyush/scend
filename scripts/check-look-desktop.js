// How the on-screen text and the bar look on a real Windows desktop. Scend
// runs with an empty profile and a stand-in model on 127.0.0.1. It writes
// one text block and finishes; then the text's arrival and each sign in the
// bar are held still and photographed. It opens windows but sends no input.
//   node scripts/start.js scripts/check-look-desktop.js <output-folder>
const { app, BrowserWindow, desktopCapturer, screen } = require("electron");
const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const args = process.argv.slice(2);
// Hosted Windows turns animations off, which would skip the ones checked here.
app.commandLine.appendSwitch("force-prefers-no-reduced-motion");
const windows = process.platform === "win32";
const note = "Three things left:\nName the file\nPick a folder\nSave";

async function run() {
  const output = path.resolve(args[0] || path.join(os.tmpdir(), "scend-look"));
  fs.mkdirSync(output, { recursive: true });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "scend-look-"));
  let failed = false;
  const report = (name, ok, detail = "") => {
    failed ||= !ok;
    console.log(
      (ok ? "PASS " : "FAIL ") + name + (detail ? " · " + detail : ""),
    );
  };

  let shown = "nothing",
    finalText = "Finished.",
    thinking = null; // while set, the model keeps Scend waiting
  const calls = [
    ["plan", { conditions: ["The list is on screen"], todo: ["Write it"] }],
    // Asks for a far wider block than the words need.
    ["narrate", { op: "show", id: "note", text: note, x: 80, y: 300, w: 700 }],
  ];
  const server = http.createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text || "{}");
    // What Scend answered to the text it was asked to show.
    const told = body.messages?.findLast((m) => m.role === "tool")?.content;
    if (told) shown = JSON.stringify(told);
    await thinking;
    let message = { role: "assistant", content: finalText };
    if (!body.tools)
      message.content = JSON.stringify({
        verdicts: [{ met: true, evidence: "stand-in" }],
      });
    else if (calls.length) {
      const [name, input] = calls.shift();
      message = {
        role: "assistant",
        tool_calls: [
          {
            id: "call-" + calls.length,
            type: "function",
            function: { name, arguments: JSON.stringify(input) },
          },
        ],
      };
    }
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
  const root = "http://127.0.0.1:" + server.address().port + "/v1";
  process.env.SCEND_CUSTOM_API_KEY = "stand-in";
  process.env.SCEND_CUSTOM_BASE_URL = root;
  const profile = path.join(data, "scend");
  fs.mkdirSync(profile);
  fs.writeFileSync(
    path.join(profile, "preferences.json"),
    JSON.stringify({
      provider: "custom",
      customBaseUrl: root,
      models: { custom: "stand-in" },
      onboarded: true,
      captureBar: true,
      automaticUpdates: false,
    }),
  );
  app.setPath("userData", profile);
  const { submit, startBench } = require("../app/main");
  await app.whenReady();
  await wait(4000);
  const bench = startBench();
  bench.allow = () => false;

  const pageOf = (file) =>
    BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL().endsWith(file),
    );
  const picture = async (name) => {
    const display = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: display.size,
    });
    const source =
      sources.find((s) => s.display_id === String(display.id)) || sources[0];
    fs.writeFileSync(
      path.join(output, name + ".png"),
      source.thumbnail.toPNG(),
    );
  };
  const home = pageOf("desktop.html");
  home?.hide();
  const bar = pageOf("bar.html");
  const inBar = (js) => bar.webContents.executeJavaScript(js);
  bar.showInactive();

  const answer = new Promise((resolve) => bench.events.once("answer", resolve));
  submit(null, "write what is left on the screen");
  const said = await Promise.race([
    answer,
    wait(30000).then(() => "timed out"),
  ]);
  report("the task finishes", said === "Finished.", String(said));
  console.log("The model is told: " + shown.slice(0, 600));

  // The sign in the round mark, and that it is the only one showing.
  const sign = () =>
    inBar(`(() => {
      const seen = (q) => {
        const s = getComputedStyle(document.querySelector(".water > " + q));
        return Number(s.opacity) > 0.9;
      };
      return JSON.stringify([bar.dataset.state, bar.classList.contains("visible"),
        ["svg:first-child", ".pen", ".step.web", ".step.app", ".step.point", ".step.keys", ".hears", ".voice", ".tick", ".dot"].filter(seen)]);
    })()`);
  const signs = {
    "svg:first-child": "the wave",
    ".pen": "the pen",
    ".step.web": "a globe",
    ".step.app": "a window",
    ".step.point": "a pointer",
    ".step.keys": "keys",
    ".hears": "the microphone",
    ".voice": "speaking bars",
    ".tick": "a tick",
    ".dot": "a dot",
  };
  const states = [
    ["done", 'finished({state:"Finished"});', ".tick"],
    ["listening", 'outcome="";voice=audioReady=true;', ".hears"],
    ["paused", "voice=audioReady=false;paused=true;", ".dot"],
    ["thinking", "paused=false;busy=true;", "svg:first-child"],
    ...[
      ["web", "Going to youtube.com"],
      ["app", "Opening Notepad"],
      ["point", "Clicking in Chrome"],
      ["keys", "Typing in Notepad"],
    ].map(([sign, text]) => [
      "working",
      `stepLine.clear();stepLine.set(${JSON.stringify({ sign, text })});`,
      ".step." + sign,
      "step-" + sign,
    ]),
    ["drawing", 'stepLine.clear();progress={action:"annotate"};', ".pen"],
  ];
  for (const [state, set, want, name = state] of states) {
    // A task that ends in an answer skips the tick, so ask the bar for it.
    // Done leaves after a moment: hold it for the picture.
    await inBar(
      `steady.clear();${set}clearTimeout(doneTimer);invoked=true;refresh()`,
    );
    await wait(900);
    const [now, visible, shown] = JSON.parse(await sign());
    await picture("bar-" + name);
    report(
      `${name} shows ${signs[want]}`,
      now === state && visible && shown.length === 1 && shown[0] === want,
      `${now}, ${shown.map((s) => signs[s]).join(" and ")}`,
    );
  }
  // With nothing running, the pill is a box to type in: no Stop.
  await inBar('busy=false;progress=null;outcome="";focusInput()');
  await wait(900);
  const [resting] = JSON.parse(await sign());
  await picture("bar-input");
  report("nothing running leaves the box to type in", resting === "input");

  // Where the system can't keep the text out of captures, none is shown.
  if (windows) {
    const layer = pageOf("narrate.html");
    const inLayer = (js) => layer.webContents.executeJavaScript(js);
    const measure = () =>
      inLayer(`JSON.stringify([...document.querySelectorAll(".block")].map((el) => {
        const box = el.querySelector(".ink").getBoundingClientRect();
        const lines = [...el.querySelectorAll(".ln")].map((l) => l.getBoundingClientRect());
        return { width: box.width, text: Math.max(...lines.map((l) => l.width)),
          pad: parseFloat(getComputedStyle(el).paddingLeft), lines: lines.length };
      }))`);
    report("the text is on screen", !!layer?.isVisible());
    // Scend's answer hangs under the bar as a block of its own.
    const blocks = JSON.parse(await measure());
    await picture("text");
    report(
      "the background is only as wide as the words",
      blocks.some((b) => b.lines === 4) &&
        blocks.every((b) => Math.abs(b.width - b.text - 2 * b.pad) <= 2),
      JSON.stringify(blocks),
    );
    // Its box contrasts with what is behind it: the copy keeps that tone.
    const tone = await inLayer(
      '[...document.querySelectorAll(".block")].find((el) => el.querySelectorAll(".ln").length === 4)?.dataset.tone',
    );
    // The same block again, held at moments of its arrival and exit.
    const hold = async (at, name) => {
      await inLayer(
        `document.getAnimations().forEach((a) => { a.pause(); a.currentTime = ${at}; }); new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => 1)`,
      );
      await wait(150);
      await picture(name);
    };
    layer.webContents.send("narrate", { op: "clear" });
    await wait(600);
    layer.webContents.send("narrate", {
      op: "set",
      id: "again",
      text: note,
      x: 80,
      y: 300,
      tone,
    });
    await wait(60);
    for (const at of [110, 260, 420, 700]) await hold(at, "arrive-" + at);
    await inLayer("document.getAnimations().forEach((a) => a.finish())");
    layer.webContents.send("narrate", { op: "remove", id: "again" });
    await wait(30);
    for (const at of [160, 290]) await hold(at, "leave-" + at);
    await inLayer("document.getAnimations().forEach((a) => a.finish())");
    await wait(200);
    await picture("gone");
    report("the text leaves nothing behind", (await measure()) === "[]");

    // An answer hangs under the bar, also when what is typed adds lines.
    const answered = new Promise((resolve) =>
      bench.events.once("answer", resolve),
    );
    submit(null, "what is left?");
    await Promise.race([answered, wait(30000)]);
    await wait(2500);
    const spots = async () => {
      const pill = JSON.parse(
        await inBar(
          'JSON.stringify(document.getElementById("bar").getBoundingClientRect())',
        ),
      );
      const text = JSON.parse(
        await inLayer(
          'JSON.stringify([...document.querySelectorAll(".block")].map((el) => el.getBoundingClientRect()))',
        ),
      );
      const { y } = bar.getBounds();
      return {
        height: Math.round(pill.height),
        bottom: Math.round(y + pill.bottom - layer.getBounds().y),
        tops: text.map((r) => Math.round(r.top)),
      };
    };
    const before = await spots();
    await inBar(
      'focusInput();input.value="a long request ".repeat(14);input.oninput()',
    );
    await wait(1200);
    const after = await spots();
    await picture("answer-below-tall-bar");
    report(
      "the answer moves down when the bar grows",
      before.tops.length === 1 &&
        after.tops.length === 1 &&
        after.height > before.height + 20 &&
        [before, after].every((s) => Math.abs(s.tops[0] - s.bottom - 10) <= 2),
      JSON.stringify({ before, after }),
    );

    // A long answer over text steps aside a little, or stays at the bar.
    await inBar('input.value="";input.oninput()');
    const area = screen.getPrimaryDisplay().workArea;
    const column = Math.round(area.width * 0.4);
    const page = new BrowserWindow({
      ...area,
      frame: false,
      show: false,
      backgroundColor: "#ffffff",
    });
    await page.loadURL(
      "data:text/html," +
        encodeURIComponent(
          `<body style="margin:0;overflow:hidden;font:16px/1.5 sans-serif"><div style="width:${column}px;">${"The boats left at first light with post and coal. ".repeat(300)}</div>`,
        ),
    );
    page.showInactive();
    await wait(800);
    const reply = async (text, ask) => {
      finalText = text;
      const done = new Promise((resolve) =>
        bench.events.once("answer", resolve),
      );
      submit(null, ask);
      await Promise.race([done, wait(30000)]);
      await wait(2800);
      const [box] = JSON.parse(
        await inLayer(
          'JSON.stringify([...document.querySelectorAll(".block")].map((el) => el.getBoundingClientRect()))',
        ),
      );
      return box;
    };
    const middle = area.x + area.width / 2 - layer.getBounds().x;
    const boats =
      "Three boats run in winter. The first leaves at 07:30, the second at 12:15 and the last at 17:40. Tickets you already bought stay valid, but be at the pier early.";
    const centre = (box) => (box.left + box.right) / 2 - middle;
    const long = await reply(boats, "when do the boats leave?");
    await picture("long-answer-steps-aside");
    report(
      "a long answer steps aside, close to the bar",
      Boolean(long) &&
        long.left >= area.x - layer.getBounds().x + column &&
        Math.abs(centre(long)) <= 240,
      JSON.stringify({ long, middle, column }),
    );
    // Empty only at the far right: too far to go.
    await page.webContents.executeJavaScript(
      `document.querySelector("div").style.width = "${Math.round(area.width * 0.7)}px"`,
    );
    await wait(300);
    const kept = await reply(boats, "and tomorrow?");
    await picture("long-answer-at-the-bar");
    report(
      "a long answer stays at the bar when no spot is close",
      Boolean(kept) && Math.abs(centre(kept)) < 4,
      JSON.stringify({ kept, middle }),
    );
    // A new request may still be about the last answer, so it stays until
    // the next one is there. Long answers show whole, tables as columns.
    const texts = () =>
      inLayer(
        'JSON.stringify([...document.querySelectorAll(".block:not(.leaving)")].map((el) => [...el.querySelectorAll(".ln")].map((l) => l.textContent.trim()).join(" ")))',
      ).then(JSON.parse);
    let think;
    thinking = new Promise((resolve) => (think = resolve));
    const table =
      "| Boat | Leaves |\n|---|---:|\n| First | 07:30 |\n| Last | 17:40 |";
    const full = boats + " " + boats + " " + boats + "\n" + table;
    const next = reply(full, "tell me more");
    await wait(1500);
    const during = await texts();
    report(
      "the last answer stays while Scend thinks",
      during.length === 1 && during[0] === boats,
      JSON.stringify(during),
    );
    think();
    thinking = null;
    await next;
    await picture("long-answer-with-table");
    const whole = await texts();
    report(
      "a long answer replaces it and shows whole",
      whole.length === 1 &&
        whole[0].startsWith([boats, boats, boats].join(" ")) &&
        whole[0].endsWith("BoatLeaves First07:30 Last17:40"),
      JSON.stringify(whole),
    );
    const short = await reply("At 07:30.", "and the first one?");
    await picture("short-answer-over-text");
    report(
      "a short answer stays under the bar",
      Boolean(short) && Math.abs(centre(short)) < 4,
      JSON.stringify({ short, middle }),
    );
    page.destroy();
  }
  server.close();
  app.exit(failed ? 1 : 0);
}

const stop = (error) => {
  console.error("FAIL " + (error?.stack || error));
  app.exit(1);
};
process.on("uncaughtException", stop);
setTimeout(() => stop("Timed out"), 150000).unref();
run().catch(stop);
