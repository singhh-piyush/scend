// Two screens, on a real Windows desktop with at least two. Scend runs with an
// empty profile and a stand-in model on 127.0.0.1 that gives fixed steps. Only
// this script's own two windows are clicked: a red one on the main screen and
// a green one on the second.
// Do not use the computer while it runs.
//   node scripts/start.js scripts/check-screens-desktop.js
const { app, BrowserWindow, nativeImage, screen } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const front = require("../app/controls/front");

const said = (content) => ({ role: "assistant", content });
const desktop = (...steps) => ["desktop", { steps }];
const size = { width: 600, height: 400 };
// Places in both windows, in pixels from their corner.
const button = { x: 160, y: 100 },
  field = { x: 160, y: 250 },
  plain = { x: 500, y: 350 };

// The red window's button brings the green one to the front.
const windows = (a, b) => `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public class Dpi { [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c); }'
[void][Dpi]::SetProcessDpiAwarenessContext([IntPtr](-4))
function Make($name, $colour, $x, $y) {
  $f = New-Object System.Windows.Forms.Form
  $f.Text = "Scend check $name"; $f.FormBorderStyle = 'None'; $f.AutoScaleMode = 'None'
  $f.StartPosition = 'Manual'; $f.TopMost = $true; $f.ShowInTaskbar = $false
  $f.BackColor = [System.Drawing.Color]::FromName($colour)
  $f.Tag = @($x, $y)
  $b = New-Object System.Windows.Forms.Button
  $b.Text = "Press $name"; $b.BackColor = 'White'; $b.SetBounds(60, 60, 200, 80); $f.Controls.Add($b)
  $t = New-Object System.Windows.Forms.TextBox
  $t.SetBounds(60, 235, 300, 30); $f.Controls.Add($t)
  $f.Show(); $f.SetBounds($x, $y, ${size.width}, ${size.height})
  return $f
}
$green = Make 'green' 'Green' ${b.x} ${b.y}
$red = Make 'red' 'Red' ${a.x} ${a.y}
$red.Controls[0].Add_Click({ [Console]::WriteLine('CLICK red'); if ($script:jump) { $green.Activate() }; $script:jump = $true })
$green.Controls[0].Add_Click({ [Console]::WriteLine('CLICK green') })
$green.Controls[1].Add_TextChanged({ [Console]::WriteLine('TEXT green ' + $green.Controls[1].Text) })
$red.Controls[1].Add_TextChanged({ [Console]::WriteLine('TEXT red ' + $red.Controls[1].Text) })
$red.Activate()
[Console]::WriteLine('READY')
[System.Windows.Forms.Application]::Run($red)`;

async function run() {
  await app.whenReady();
  const main = screen.getPrimaryDisplay();
  const [second] = screen
    .getAllDisplays()
    .filter((d) => d.id !== main.id)
    .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  if (!second) {
    console.log("SKIP this needs a second screen");
    return app.exit(0);
  }
  const areas = [main, second].map((d) =>
    screen.dipToScreenRect(null, d.bounds),
  );
  const corners = areas.map((a) => ({
    x: Math.round(a.x + (a.width - size.width) / 2),
    y: Math.round(a.y + (a.height - size.height) / 2),
  }));
  // A place in window n, in thousandths of its screen, as a model gives it.
  const at = (n, p) => ({
    x: ((corners[n].x + p.x - areas[n].x) * 1000) / areas[n].width,
    y: ((corners[n].y + p.y - areas[n].y) * 1000) / areas[n].height,
  });
  let failed = false;
  const report = (name, ok, detail = "") => {
    failed ||= !ok;
    console.log((ok ? "PASS " : "FAIL ") + name + " · " + detail);
  };

  // Which screen a picture shows: the colour where each window would be.
  const shows = (url) => {
    const image = nativeImage.createFromDataURL(url);
    const { width, height } = image.getSize();
    const pixel = (n) => {
      const p = at(n, plain);
      const [b, g, r] = image
        .crop({
          x: Math.round((p.x * width) / 1000),
          y: Math.round((p.y * height) / 1000),
          width: 1,
          height: 1,
        })
        .toBitmap();
      return { r, g, b };
    };
    const red = pixel(0),
      green = pixel(1);
    if (red.r > 200 && red.g < 60 && red.b < 60) return "red";
    if (green.g > 90 && green.r < 60 && green.b < 60) return "green";
    return "neither";
  };
  let queue = [],
    results = [],
    seen = [],
    notes = [];
  const server = http.createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text || "{}");
    let message;
    if (!body.tools)
      message = said(
        JSON.stringify({ verdicts: [{ met: true, evidence: "stand-in" }] }),
      );
    else {
      const urls = [
        ...text.matchAll(/data:image\/jpeg;base64,[A-Za-z0-9+/=]+/g),
      ];
      seen.push(urls.length ? shows(urls.at(-1)[0]) : "none");
      notes.push(text.match(/This image is screen \d/g)?.at(-1) ?? "");
      const last = body.messages.filter((m) => m.role === "tool").at(-1);
      if (last) results.push(String(last.content));
      const call = queue.shift();
      message = call
        ? {
            role: "assistant",
            tool_calls: [
              {
                id: "call-" + results.length,
                type: "function",
                function: { name: call[0], arguments: JSON.stringify(call[1]) },
              },
            ],
          }
        : said("Finished.");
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
  const profile = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "scend-screens-")),
    "scend",
  );
  fs.mkdirSync(profile);
  fs.writeFileSync(
    path.join(profile, "preferences.json"),
    JSON.stringify({
      provider: "custom",
      customBaseUrl: root,
      models: { custom: "stand-in" },
      onboarded: true,
      automaticUpdates: false,
    }),
  );
  app.setPath("userData", profile);
  const { submit, startBench } = require("../app/main");
  await wait(4000);
  const bench = startBench();
  bench.allow = () => true;
  for (const w of BrowserWindow.getAllWindows())
    if (/(desktop|studio)\.html/.test(w.webContents.getURL())) w.hide();

  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-Sta", "-Command", windows(...corners)],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  app.on("will-quit", () => child.kill());
  let printed = "";
  child.stdout.on("data", (chunk) => (printed += chunk));
  const started = Date.now();
  while (!/READY/.test(printed)) {
    if (Date.now() - started > 20000) throw Error("The windows didn't open.");
    await wait(100);
  }
  await wait(1200);
  const task = async (request, ...calls) => {
    queue = [
      ["plan", { conditions: ["It is done"], todo: ["Do it"] }],
      ...calls,
    ];
    results = [];
    seen = [];
    notes = [];
    printed = "";
    const answer = new Promise((resolve) =>
      bench.events.once("answer", resolve),
    );
    submit(null, request);
    const message = await Promise.race([
      answer,
      wait(30000).then(() => "timed out"),
    ]);
    await wait(500);
    const told = results.slice(1).join(" | ");
    console.log(
      `  ${request} · ${message} · saw ${seen.join(", ")} · ${notes.at(-1)} · ${told.slice(0, 900)}`,
    );
    return { message, told, seen, log: printed.replace(/\r/g, "") };
  };
  const click = (n, p) => ({ action: "click", ...at(n, p) });
  const look = (n) => ({ action: "screen", screen: n });

  console.log("  screens " + JSON.stringify(areas));
  report(
    "the red window is in front",
    /Scend check red/.test(front.frontWindow()?.title),
    front.frontWindow()?.title,
  );
  const one = await task(
    "press the button in both Scend check windows and write hello",
    desktop(click(0, button)),
    desktop(look(2)),
    desktop(click(1, button)),
    desktop(click(1, field)),
    desktop({ action: "type", text: "hello" }),
  );
  report("work starts on the main screen", one.seen[0] === "red");
  report("the model can look at the second screen", one.seen.includes("green"));
  report("a click on the main screen lands", /CLICK red/.test(one.log));
  report("a click on the second screen lands", /CLICK green/.test(one.log));
  report("typing on the second screen lands", /TEXT green hello/.test(one.log));

  const two = await task(
    "press the button in the red Scend check window",
    desktop(look(1)),
    desktop(click(0, field)),
    desktop(click(0, button)),
    ["narrate", { op: "show", id: "note", text: "Here", x: 100, y: 700 }],
  );
  report("a task starts at the window in front", two.seen[0] === "green");
  report(
    "Scend follows a window that comes to the front",
    two.seen.at(-1) === "green" && /CLICK red/.test(two.log),
    two.seen.join(", "),
  );
  const note = /It is at (\d+),(\d+)/.exec(two.told);
  report("text shows on the second screen", !!note, note?.[0]);
  const shown = BrowserWindow.getAllWindows().some(
    (w) =>
      /narrate\.html/.test(w.webContents.getURL()) &&
      w.isVisible() &&
      screen.getDisplayMatching(w.getBounds()).id === second.id,
  );
  report("its window is on the second screen", shown);

  const three = await task(
    "write more in the green Scend check window",
    desktop(click(1, field)),
    desktop(look(1)),
    desktop({ action: "type", text: "!" }),
    desktop({ action: "type", text: "?" }),
  );
  report(
    "nothing is typed while the model looks elsewhere",
    /Nothing was typed/.test(three.told) &&
      !/!/.test(three.log) &&
      /TEXT green .*\?/.test(three.log),
    JSON.stringify(three.log),
  );
  app.exit(failed ? 1 : 0);
}

const stop = (error) => {
  console.error("FAIL " + (error?.stack || error));
  app.exit(1);
};
process.on("uncaughtException", stop);
setTimeout(() => stop("Timed out"), 180000).unref();
if (process.platform !== "win32") stop("This check is for Windows.");
else run().catch(stop);
