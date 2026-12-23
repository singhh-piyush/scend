const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

function loadBar(options = {}) {
  const elements = new Map();
  const sent = [];
  let emit;
  function element(id, extra = {}) {
    const classes = new Set();
    return {
      id,
      value: "",
      placeholder: "",
      textContent: "",
      hidden: false,
      children: [],
      style: { setProperty() {}, removeProperty() {} },
      dataset: {},
      offsetHeight: 0,
      offsetWidth: 0,
      getAnimations: () => [],
      getBoundingClientRect: () => ({ height: 84 }),
      scrollHeight: 0,
      clientHeight: 0,
      scrollTop: 0,
      classList: {
        toggle(name, on) {
          if (on) classes.add(name);
          else classes.delete(name);
        },
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        contains: (name) => classes.has(name),
      },
      contains(node) {
        return node === this;
      },
      setAttribute() {},
      addEventListener() {},
      focus() {},
      ...extra,
    };
  }
  const prompt = element("prompt", { placeholder: "Control computer" });
  elements.set("prompt", prompt);
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element(id));
      return elements.get(id);
    },
    querySelector: () => element("main"),
    querySelectorAll: () => [element("main")],
    createElement: (tag) =>
      element(tag, {
        muted: false,
        ...(tag === "video"
          ? {
              videoWidth: options.videoWidth ?? 1920,
              videoHeight: options.videoHeight ?? 1080,
            }
          : {}),
        play: options.play || (async () => {}),
        getContext: () => ({ drawImage() {} }),
        toDataURL: () => "data:",
      }),
    onkeydown: null,
  };
  const stream = {
    getAudioTracks: () => [{ onended: null }],
    getTracks: () => [],
  };
  class AudioContext {
    constructor() {
      this.audioWorklet = { addModule: async () => {} };
      this.destination = {};
    }
    createMediaStreamSource() {
      return { connect: () => ({ connect: () => ({}) }) };
    }
    async resume() {}
    async close() {}
  }
  class AudioWorkletNode {
    constructor() {
      this.port = {};
      sandbox.processor = this;
    }
  }
  const sandbox = {
    performance,
    barMotion: (bar) => ({
      hover() {},
      update(state, visible, covered, closable) {
        bar.closable = closable;
        bar.dataset.state = state;
        bar.classList.toggle("visible", visible);
        bar.covered = covered;
      },
      volume() {},
      wrote: () => false,
      words: (list) => (bar.words = list),
      label(el, text) {
        el.textContent = text;
      },
    }),
    setTimeout: options.setTimeout || (() => 0),
    clearTimeout,
    document,
    ResizeObserver: class {
      observe() {}
    },
    MutationObserver: class {
      observe() {}
    },
    navigator: {
      mediaDevices: {
        getUserMedia: options.getUserMedia || (async () => stream),
        getDisplayMedia: options.getDisplayMedia || (async () => stream),
      },
    },
    ReplyAudio: require("../app/speaker"),
    AudioContext,
    AudioWorkletNode,
    scend: {
      send: (...args) => sent.push(args),
      invoke:
        options.invoke ||
        (async (name) =>
          name === "voice" ? { rate: 24000, capture: false } : {}),
      on: (name, fn) => {
        if (name === "ui") emit = fn;
      },
    },
    prefs: {
      onboarded: true,
      wayland: false,
      provider: "chatgpt",
      ...options.prefs,
    },
    getComputedStyle: () => ({ marginTop: "0", marginBottom: "0" }),
    requestAnimationFrame: () => 0,
    tr: (text) => text,
    renderReply(root, value) {
      root.textContent = value;
    },
    displayModel() {},
    openSettings() {},
    closeSettings() {},
    setupActive: () => false,
  };
  const source = fs.readFileSync(
    path.join(__dirname, "..", "app", "bar.js"),
    "utf8",
  );
  for (const file of ["tide.js", "bar-state.js", "markdown.js"])
    vm.runInNewContext(
      fs.readFileSync(path.join(__dirname, "..", "app", file), "utf8"),
      sandbox,
      { filename: file },
    );
  vm.runInNewContext(source, sandbox, { filename: "bar.js" });
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "..", "app", "activity.js"), "utf8"),
    sandbox,
    { filename: "activity.js" },
  );
  return {
    elements,
    read: (expr) => vm.runInNewContext(expr, sandbox),
    processor: () => sandbox.processor,
    escape: () => document.onkeydown({ key: "Escape" }),
    micBands: sandbox.micBands,
    sent,
    ui: (name, data) => emit(name, data),
    showApprovalReset: sandbox.showApprovalReset,
    submit: () => elements.get("command").onsubmit({ preventDefault() {} }),
  };
}
test("the app window, not the bar, says whether voice shares Live video or snapshots", async () => {
  const { screenMode } = require("../app/model-names");
  for (const provider of [
    "gemini",
    "routerlive",
    "minicpm",
    "chatgpt",
    "api",
  ]) {
    const prefs = {
      provider,
      liveModels: { gemini: ["model"], routerlive: ["model"] },
    };
    const { elements, ui, submit, sent, escape } = loadBar({
      prefs: structuredClone(prefs),
    });
    assert.equal(
      screenMode(prefs),
      ["chatgpt", "api"].includes(provider) ? "Snapshots" : "Live screen",
    );
    await submit();
    await ui("narrate", { pending: true });
    // The running bar holds the mark, one word and Stop.
    for (const id of ["sharing", "micToggle", "muteReply", "auto"])
      assert.equal(elements.has(id), false, id);
    escape();
    assert.equal(sent.at(-1)[0], "stop");
    await ui("reset");
  }
});
test("the microphone reports real audio readiness and stops on an invalid frame", async () => {
  const { elements, submit, sent, processor } = loadBar();
  await submit();
  assert.equal(elements.get("state").textContent, "Starting mic…");
  processor().port.onmessage({ data: new ArrayBuffer(960) });
  assert.equal(elements.get("state").textContent, "Listening");
  // Lines that move take the place of the word, which stays for readers.
  assert.equal(elements.get("lines").hidden, false);
  assert(elements.get("state").classList.contains("unseen"));
  processor().port.onmessage({ data: new ArrayBuffer(2) });
  assert.deepEqual(sent.at(-1), ["stop", "microphone"]);
});
test("the lines wait, follow a voice while a turn starts, and stop with it", async () => {
  const { elements, submit, ui, processor } = loadBar();
  await submit();
  processor().port.onmessage({ data: new ArrayBuffer(960) });
  const shown = elements.get("lines");
  assert(shown.classList.contains("waiting"));
  // Main starts the turn as soon as it hears you.
  await ui("busy", true);
  await ui("hearing", true);
  assert.equal(elements.get("bar").dataset.state, "listening");
  assert.equal(shown.hidden, false);
  assert(!shown.classList.contains("waiting"));
  await ui("hearing", false);
  assert.equal(elements.get("bar").dataset.state, "thinking");
  assert.equal(shown.hidden, true);
});
test("letting go of the key closes the mic, sends the sentence and keeps the task", async () => {
  const timers = [];
  const { elements, sent, ui, processor } = loadBar({
    setTimeout: (run, ms) => timers.push({ run, ms }),
  });
  await ui("talk", true);
  processor().port.onmessage({ data: new ArrayBuffer(960) });
  assert.equal(elements.get("bar").dataset.state, "listening");
  await ui("talk", false);
  assert.equal(elements.get("bar").dataset.state, "thinking");
  assert(!sent.some(([name]) => name === "talked"));
  timers.findLast(({ ms }) => ms === 120).run();
  assert.deepEqual(sent.at(-1), ["talked"]);
  await ui("voiceEnd");
  assert.equal(elements.get("bar").dataset.state, "input");
});
test("the microphone display follows speech frequencies and rests in silence", () => {
  const { micBands } = loadBar();
  for (const rate of [16000, 24000, 48000]) {
    const bins = new Uint8Array(256);
    assert.deepEqual([...micBands(bins, 512, rate)], Array(5).fill(0.14));
    bins[Math.round((600 * 512) / rate)] = 255;
    assert.deepEqual(
      [...micBands(bins, 512, rate)],
      [0.14, 0.14, 1, 0.14, 0.14],
    );
  }
});

test("a late Whisper check cannot overwrite a new message or restore dismissed help", async () => {
  for (const next of ["dismiss", "reply", "reset"]) {
    const check = Promise.withResolvers();
    const { elements, read, ui, showApprovalReset } = loadBar({
      invoke: () => check.promise,
    });
    await ui("whisperUnavailable", "Offline");
    const pending = elements.get("whisperCheck").onclick();
    if (next === "dismiss") elements.get("dismiss").onclick();
    else if (next === "reply") await ui("status", "New reply");
    else showApprovalReset("auto", "risky");
    check.resolve("Still offline");
    await pending;
    assert(elements.get("whisperHelp").hidden);
    assert.equal(
      read("message"),
      next === "dismiss"
        ? ""
        : next === "reply"
          ? "New reply"
          : "Model changed. Approvals are back to risky actions.",
    );
  }
});
test("only an actual downgrade announces that Auto has ended", () => {
  const { read, showApprovalReset } = loadBar();
  showApprovalReset("risky", "risky");
  showApprovalReset("auto", "auto");
  assert.equal(read("message"), "");
  showApprovalReset("auto", "risky");
  assert.match(read("notice"), /Model changed.*risky actions/);
});
test("review covers the same task surface and bars input through the handoff", async () => {
  const { elements, ui, read } = loadBar({ prefs: { reviewMode: "auto" } });
  read("SteadyView.least = 0");
  const bar = elements.get("bar");
  await ui("busy", true);
  for (const action of ["click", "label", "box", "line"]) {
    await ui("progress", { action });
    assert.equal(bar.dataset.state, action === "click" ? "working" : "drawing");
    assert(!elements.get("stop").hidden);
  }
  await ui("review", "prepare");
  assert(bar.covered);
  assert(bar.classList.contains("handoff"));
  await ui("review", true);
  assert(bar.classList.contains("away"));
  await ui("progress", null);
  assert.equal(bar.dataset.state, "thinking");
  await ui("review", false);
  assert(!bar.covered);
  assert(!bar.classList.contains("away"));
});
test("a stale result timeout cannot hide a reopened command or a new task", async () => {
  let timer;
  const { ui, elements, read } = loadBar({
    setTimeout: (fn) => {
      timer = fn;
      return 1;
    },
  });
  await ui("focus");
  await ui("busy", true);
  await ui("finished", { state: "Finished" });
  await ui("busy", false);
  assert.equal(elements.get("bar").dataset.state, "done");
  assert(elements.get("stop").hidden);
  const old = timer;
  await ui("focus");
  await ui("busy", true);
  old();
  assert(read("invoked"));
  assert.equal(elements.get("bar").dataset.state, "thinking");
});
test("spoken preview stays out of the input draft and submitting it ends voice", async () => {
  const { elements, sent, ui, submit } = loadBar();
  const input = elements.get("prompt");
  await submit();
  const go = elements.get("go");
  assert.equal(go.title, "End voice");
  await ui("partial", "open discord");
  assert.equal(input.value, "");
  assert.equal(input.placeholder, "open discord");
  assert.equal(go.title, "End voice");
  assert(!go.classList.contains("text"));
  await ui("partial", "open discord please");
  assert.equal(input.value, "");
  assert.equal(input.placeholder, "open discord please");
  await submit();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], "stop");
});

test("a typed draft survives partial and final previews and submits as typed", async () => {
  const { elements, sent, ui, submit } = loadBar();
  const input = elements.get("prompt");
  await submit();
  input.value = "my draft";
  input.oninput?.();
  await ui("partial", "click save");
  await ui("partial", "click save now");
  assert.equal(input.value, "my draft");
  assert(elements.get("go").classList.contains("text"));
  await submit();
  assert.deepEqual(sent, [["command", "my draft"]]);
  assert.equal(input.placeholder, "Control computer");
});

test("a second press while voice connects opens no extra microphone", async () => {
  let resolveVoice;
  const connecting = new Promise((resolve) => (resolveVoice = resolve));
  let opened = 0;
  let stopped = 0;
  const { sent, ui, submit } = loadBar({
    invoke: (name) => (name === "voice" ? connecting : Promise.resolve({})),
    getUserMedia: async () => {
      opened++;
      const track = { stop: () => stopped++ };
      return { getAudioTracks: () => [track], getTracks: () => [track] };
    },
  });
  const first = submit();
  const second = submit();
  resolveVoice({ rate: 24000, capture: false });
  await Promise.all([first, second]);
  assert.equal(opened, 1);
  assert.deepEqual(sent, []);
  await ui("reset");
  assert.equal(stopped, 1);
});

test("a failed screen open is not reused by the next frame request", async () => {
  let calls = 0;
  const { sent, ui } = loadBar({
    getDisplayMedia: async () => {
      calls++;
      if (calls === 1) throw Error("Could not start video source");
      return { getTracks: () => [], getVideoTracks: () => [{}] };
    },
  });
  await ui("media", { id: 1, kind: "frame" });
  await ui("cancel");
  await ui("media", { id: 2, kind: "frame" });
  assert.equal(calls, 2);
  assert.equal(sent[0][3], "Could not start video source");
  assert.equal(sent[1][3], undefined);
});

test("a refused screen says so in plain words", async () => {
  const { sent, ui } = loadBar({
    getDisplayMedia: async () => {
      throw new DOMException("Invalid capture constraints", "AbortError");
    },
  });
  await ui("media", { id: 1, kind: "frame" });
  assert.equal(sent[0][3], "Scend couldn’t see your screen. Try again.");
});

test("an open screen stream without an image cannot pass an access check", async () => {
  const { sent, ui } = loadBar({
    videoWidth: 0,
    videoHeight: 0,
    getDisplayMedia: async () => ({
      getTracks: () => [],
      getVideoTracks: () => [{}],
    }),
  });
  await ui("media", { id: 1, kind: "frame" });
  assert.equal(sent[0][3], "No screen image from the desktop.");
});

test("a failed video start releases its own stream without stopping a later one", async () => {
  for (const stale of [false, true]) {
    const stopped = [];
    let fail,
      calls = 0;
    const started = Promise.withResolvers();
    const { ui } = loadBar({
      getDisplayMedia: async () => {
        const id = ++calls;
        return {
          getVideoTracks: () => [{}],
          getTracks: () => [{ stop: () => stopped.push(id) }],
        };
      },
      play: async () => {
        if (calls === 1) {
          started.resolve();
          await new Promise((_, reject) => {
            fail = reject;
          });
        }
      },
    });
    const first = ui("media", { id: 1, kind: "frame" });
    await started.promise;
    if (stale) {
      await ui("reset");
      await ui("media", { id: 2, kind: "frame" });
    }
    fail(Error("play failed"));
    await first;
    assert.deepEqual(stopped, [1]);
    await ui("media", { id: 3, kind: "frame" });
    assert.equal(calls, 2);
    await ui("reset");
    assert.deepEqual(stopped, [1, 2]);
  }
});

test("empty voice previews and completed turns restore the prompt without erasing a draft", async () => {
  const { elements, ui, submit } = loadBar();
  const input = elements.get("prompt");
  input.value = "  ";
  await submit();
  assert.equal(input.value, "");
  await ui("partial", "   ");
  assert.equal(input.placeholder, "Control computer");
  await ui("partial", "find receipts");
  input.value = "my draft";
  await ui("busy", false);
  assert.equal(input.placeholder, "Control computer");
  assert.equal(input.value, "my draft");
  input.value = " ";
  await ui("reset");
  assert.equal(input.value, "");
});

test("progress keeps the compact state and clears on the next turn", async () => {
  const { elements, ui, read } = loadBar();
  await ui("busy", true);
  await ui("status", "Looking…");
  assert.equal(elements.get("state").textContent, "Thinking");
  assert.equal(elements.get("state").title, "Looking…");
  assert.equal(read("message"), "");
  await ui("status", "A reply");
  assert.equal(read("message"), "A reply");
  assert.equal(read("progressText"), "");
  await ui("busy", false);
  await ui("busy", true);
  assert.equal(read("message"), "");
});
test("Drawing leaves the bar once Scend waits for the model again", async () => {
  const { elements, ui, read } = loadBar();
  read("SteadyView.least = 0");
  const word = () => elements.get("state").textContent;
  await ui("busy", true);
  await ui("status", "Thinking…");
  await ui("writing", "plan");
  assert.equal(word(), "Thinking");
  await ui("writing", "annotate");
  assert.equal(word(), "Drawing");
  await ui("progress", { action: "annotate", index: 1 });
  assert.equal(word(), "Drawing");
  await ui("status", "Looking…");
  assert.equal(word(), "Thinking");
});
test("a step stays on the bar while the model works out the next one", async () => {
  const { elements, ui, read } = loadBar();
  read("SteadyView.least = 0");
  const word = () => elements.get("state").textContent;
  const sign = () => elements.get("bar").dataset.step;
  await ui("busy", true);
  await ui("status", "Thinking…");
  assert.equal(word(), "Thinking");
  assert.equal(sign(), "");
  const pill = { sign: "web", text: "Going to youtube.com" };
  await ui("progress", { action: "visit", index: 1, pill });
  await ui("status", "Checking…");
  assert.equal(word(), "Going to youtube.com");
  assert.equal(sign(), "web");
  // Reading the screen shows no step of its own.
  await ui("progress", { action: "get_window_state", index: 2, pill: null });
  await ui("status", "Thinking…");
  assert.equal(word(), "Going to youtube.com");
  await ui("writing", "annotate");
  assert.equal(word(), "Drawing");
  assert.equal(sign(), "");
  await ui("progress", { action: "annotate", index: 3, pill: null });
  await ui("status", "Thinking…");
  assert.equal(word(), "Thinking");
  await ui("progress", { action: "visit", index: 4, pill });
  await ui("busy", false);
  await ui("busy", true);
  assert.equal(word(), "Thinking");
});
test("the bar never flips to a bare Working between steps of a model", async () => {
  const { elements, ui, read } = loadBar();
  read("SteadyView.least = 0");
  const word = () => elements.get("state").textContent;
  await ui("busy", true);
  await ui("status", "Thinking…");
  for (const action of ["wait", "list_windows", "click"]) {
    await ui("writing", "desktop");
    assert.equal(word(), "Thinking");
    await ui("progress", { action, pill: null });
    assert.equal(word(), "Thinking", action);
    await ui("stepDone");
    await ui("status", "Checking…");
    assert.equal(word(), "Thinking");
  }
  // A built-in command asks no model.
  await ui("busy", false);
  await ui("busy", true);
  await ui("progress", { action: "launch", pill: null });
  assert.equal(word(), "Working");
});
test("Auto mode shows nothing on the bar", async () => {
  const { elements, ui } = loadBar({ prefs: { reviewMode: "auto" } });
  await ui("busy", true);
  assert.equal(elements.get("state").textContent, "Thinking");
  assert.equal(elements.get("state").title, "");
  const html = fs.readFileSync(path.join(__dirname, "../app/bar.html"), "utf8");
  assert.doesNotMatch(html, /\bAuto\b/);
});
test("the bar's close button puts it away, never during a task", async () => {
  const { elements, ui, sent } = loadBar();
  const bar = elements.get("bar");
  const close = elements.get("close");
  const hides = () => sent.filter(([name]) => name === "hide").length;
  await ui("focus");
  assert(bar.closable);
  await ui("busy", true);
  assert(!bar.closable);
  close.onclick();
  assert.equal(hides(), 0);
  await ui("busy", false);
  await ui("paused", true);
  assert(!bar.closable);
  close.onclick();
  assert.equal(hides(), 0);
  await ui("paused", false);
  await ui("finished", { state: "Finished" });
  assert(bar.closable);
  close.onclick();
  assert.equal(hides(), 1);
  assert(!bar.classList.contains("visible"));
  // The reset that follows must not bring it back.
  await ui("reset");
  assert(!bar.classList.contains("visible"));
});

test("the pill writes what you say, and starts empty for the next sentence", async () => {
  const { elements, ui, submit, read } = loadBar();
  const bar = elements.get("bar");
  const text = () => bar.words.map(({ word }) => word).join("");
  await submit();
  read("audioReady = true");
  await ui("hearing", true);
  assert.equal(text(), "");
  await ui("partial", "open disc");
  assert.equal(text(), "open disc");
  // You stop. The words stay until the final ones were up for a moment.
  await ui("busy", true);
  await ui("hearing", false);
  assert.equal(bar.dataset.state, "listening");
  await ui("partial", "Open Discord.");
  assert.equal(text(), "Open Discord.");
  assert(bar.words.every(({ sure }) => sure));
  // A quick command ends before you could read them. The mic is still on.
  await ui("busy", false);
  assert.equal(text(), "Open Discord.");
  await ui("hearing", true);
  assert.equal(text(), "");
});
