// Optional motion review on the smoke suite's isolated Electron profile.
// Read only the bar compositor. Do not touch desktop capture or protection.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
module.exports = async function recordBar({
  bar,
  run,
  check,
  wait,
  invokeBar,
}) {
  const out = process.env.SCEND_BAR_PREVIEW;
  fs.mkdirSync(out, { recursive: true });
  const wc = bar.webContents;
  const frames = [],
    start = performance.now();
  const original = await run("({wording,mode:prefs.reviewMode})");
  const areas = [];
  const { ipcMain, screen } = require("electron");
  const collect = (event, rects) => {
    if (event.sender === wc) areas.push([performance.now() - start, rects[0]]);
  };
  ipcMain.on("resize", collect);
  await run('wording=null;input.value="";refresh();input.blur()');
  const sample = async (name, js, ms = 730) => {
    // Take each state at once, without the time the last one is kept.
    await run("steady.clear();" + js + ";refresh()");
    await wait(ms);
    const shape = await run(
      '(()=>{const r=bar.getBoundingClientRect();return [bar.dataset.state,r.width,r.height,r.x+r.width/2,innerWidth/2,$("details").offsetWidth]})()',
    );
    console.log(name, shape);
    assert(Math.abs(shape[3] - shape[4]) <= 1);
    if (!["input", "hidden"].includes(name))
      assert(Math.abs(shape[1] - shape[5]) <= 1);
    const image = await wc.capturePage({
      x: 0,
      y: 0,
      width: 560,
      height: Math.max(114, Math.ceil(shape[2] * wc.getZoomFactor() + 40)),
    });
    fs.writeFileSync(path.join(out, name + ".png"), image.toPNG());
  };
  let recording = true;
  async function capture() {
    const origin = performance.now();
    while (recording) {
      const next = origin + (frames.length * 1000) / 60;
      const remaining = next - performance.now();
      if (remaining > 0) await wait(remaining);
      const at = performance.now() - start;
      const image = await wc.capturePage({
        x: 0,
        y: 0,
        width: 560,
        height: 114,
      });
      frames.push([at, image]);
    }
  }
  await wait(300);
  const recordingDone = capture();
  try {
    console.log(
      "Display scales",
      screen.getAllDisplays().map((d) => d.scaleFactor),
    );
    await sample("input", "invoked=true", 520);
    await sample("listening", "voice=audioReady=true;motion.volume(.45)");
    await sample("thinking", "voice=audioReady=false;busy=true", 1100);
    await sample("working", 'progress={action:"click"}');
    // Autopilot's wait has to fit in one line.
    await sample(
      "countdown",
      'stepLine.clear();progress={action:"wait"};stepLine.set({sign:"wait",text:"Turning off in 4 · Esc pauses"})',
    );
    assert(await run('$("state").scrollWidth<=$("state").clientWidth+1'));
    await run("stepLine.clear()");
    await sample("drawing", 'progress={action:"line"}', 940);
    await sample("paused", "busy=false;paused=true;progress=null", 1100);
    await run("paused=false;busy=true;refresh()");
    await wait(80);
    await run('progress={action:"click"};refresh()');
    await wait(490);
    await sample("done", 'progress=null;busy=false;outcome="Finished"', 980);
    await run("leave()");
    await wait(310);
    assert(!bar.isVisible());
    invokeBar();
    await check(
      'bar.dataset.state==="input" && document.activeElement===input',
    );
    // Run a real local label through the form, driver handoff and overlay.
    await run('prefs.reviewMode="risky";refresh()');
    await wait(350);
    await run('input.value="label Hello";input.oninput()');
    await wait(450);
    await run('$("command").requestSubmit()');
    await check('!busy && message==="Done" && bar.dataset.state==="done"');
    await wait(1430);
    recording = false;
    await wait(220);
    assert(!bar.isVisible());
  } finally {
    recording = false;
    await recordingDone;
    ipcMain.off("resize", collect);
  }
  assert(frames.length > 10);
  invokeBar();
  await run('prefs.reviewMode="auto";focusInput()');
  const timing = frames.map(([at]) => at);
  console.log(
    "Compositor frames",
    frames.length,
    "duration",
    Math.round(timing.at(-1) - timing[0]),
  );
  fs.writeFileSync(
    path.join(out, "timing.json"),
    JSON.stringify({ timing, areas }),
  );
  const dir = path.join(out, "frames");
  fs.mkdirSync(dir, { recursive: true });
  for (const [i, [, image]] of frames.entries())
    fs.writeFileSync(
      path.join(dir, String(i).padStart(4, "0") + ".png"),
      image.toPNG(),
    );
  await run(
    'document.documentElement.style.colorScheme="light";outcome="";voice=audioReady=true;wording={listening:"웹 브라우저에서 요청을 듣고 있습니다"};refresh()',
  );
  for (const z of [1, 1.25, 1.5, 2]) {
    wc.setZoomFactor(z);
    await sample("light-" + z, "refresh()", 490);
    await check(
      'bar.offsetHeight>0 && $("state").scrollWidth<=$("state").clientWidth+1 && $("stop").getBoundingClientRect().right<=innerWidth && $("stop").getBoundingClientRect().left>$("details").getBoundingClientRect().right-37',
    );
  }
  wc.setZoomFactor(1);
  await run(
    'document.documentElement.style.removeProperty("color-scheme");voice=audioReady=false;wording=' +
      JSON.stringify(original.wording) +
      ";prefs.reviewMode=" +
      JSON.stringify(original.mode) +
      ";focusInput()",
  );
  await wait(440);
  const here = bar.getBounds();
  const other = screen
    .getAllDisplays()
    .find((d) => d.scaleFactor !== screen.getDisplayMatching(here).scaleFactor);
  if (other) {
    const area = other.workArea;
    bar.setPosition(Math.round(area.x + (area.width - here.width) / 2), area.y);
    await wait(620);
    assert.equal(screen.getDisplayMatching(bar.getBounds()).id, other.id);
    await check(
      'Math.abs(bar.offsetWidth-$("command").offsetWidth)<=1 && bar.offsetHeight===34 && Math.abs(bar.getBoundingClientRect().left+bar.offsetWidth/2-innerWidth/2)<2',
    );
    console.log(
      "Moved the input to a second display",
      await run("devicePixelRatio"),
    );
    bar.setPosition(here.x, here.y);
    await wait(620);
    await check(
      'Math.abs(bar.offsetWidth-$("command").offsetWidth)<=1 && Math.abs(bar.getBoundingClientRect().left+bar.offsetWidth/2-innerWidth/2)<2',
    );
  }
};
