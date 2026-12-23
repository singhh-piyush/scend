const test = require("node:test");
const assert = require("node:assert/strict");
const {
  nativeStep,
  makeInput,
  modelTool,
  PaintStroke,
} = require("../app/cua-actions");
const { validate } = require("../app/commands");
const { appArgs, appsFrom } = require("../app/cua");
const ReplyAudio = require("../app/speaker");
const { google, router } = require("../app/gemini-wire");
const Live = require("../app/realtime");
const { EventEmitter } = require("node:events");
test("launch resolution uses only a driver-supplied native target across systems", () => {
  for (const key of [
    "path",
    "launch_path",
    "bundle_id",
    "desktop_id",
    "aumid",
  ]) {
    const item = { name: "My app", [key]: "osIdentifier" };
    assert.deepEqual(appArgs(item, { [key]: {}, name: {} }), {
      [key]: "osIdentifier",
    });
    assert.deepEqual(appsFrom({ apps: [item, { name: "not launchable" }] }), [
      item,
    ]);
  }
  for (const text of [
    "cmd.exe",
    "/bin/sh",
    "hello && start",
    "https://example.org",
    "a\nb",
  ])
    assert.throws(() => validate([{ action: "launch", text }]));
});
test("desktop coordinates map to physical pixels and always stay inside the display", () => {
  for (const size of [
    { width: 3840, height: 1080 },
    { width: 2560, height: 1600 },
    { width: 1920, height: 1080 },
  ]) {
    for (const [a, tool, extra] of [
      ["click", "click", {}],
      ["right_click", "click", { button: "right" }],
      ["double_click", "click", { count: 2 }],
      ["move", "move_cursor", {}],
    ]) {
      const result = makeInput({ action: a }, { x: 0.999999, y: 0.5 }, size);
      assert.equal(result[0], tool);
      assert.deepEqual(result[1], {
        scope: "desktop",
        x: size.width - 1,
        y: size.height / 2,
        ...extra,
      });
    }
  }
  assert.throws(() =>
    makeInput(
      { action: "click" },
      { x: -0.01, y: 0.1 },
      { width: 1080, height: 720 },
    ),
  );
});
// Arguments each tool accepts in the pinned Cua Driver 0.82.1 (tools/list).
// Its double_click and right_click refuse "scope", so desktop input must
// never be sent to them.
const pinnedArgs = {
  click:
    "button,capture_id,coordinate_frame,count,cursor_id,delivery_mode,element_token,from_zoom,modifier,pid,scope,session,target,ui_tree_revision,window_id,x,y",
  double_click:
    "coordinate_frame,cursor_id,delivery_mode,element_token,from_zoom,pid,session,ui_tree_revision,window_id,x,y",
  right_click:
    "coordinate_frame,cursor_id,delivery_mode,element_token,from_zoom,modifier,pid,session,ui_tree_revision,window_id,x,y",
  move_cursor: "cursor_id,dwell_ms,scope,session,target,x,y",
  scroll:
    "amount,by,coordinate_frame,cursor_id,delivery_mode,direction,element_token,pid,scope,session,target,ui_tree_revision,window_id,x,y",
  drag: "button,coordinate_frame,cursor_id,delivery_mode,duration_ms,from_x,from_y,from_zoom,modifier,pid,scope,session,steps,target,to_x,to_y,ui_tree_revision,window_id",
  type_text:
    "coordinate_frame,delay_ms,delivery_mode,element_token,literal,pid,scope,session,target,text,ui_tree_revision,window_id,x,y",
  press_key:
    "coordinate_frame,delivery_mode,element_token,key,modifiers,pid,scope,session,target,ui_tree_revision,window_id,x,y",
  hotkey:
    "delivery_mode,element_token,keys,pid,scope,session,target,ui_tree_revision,window_id,x,y",
};
test("every desktop input uses only arguments the pinned driver accepts", () => {
  const size = { width: 1920, height: 1080 };
  for (const step of [
    { action: "click" },
    { action: "double_click" },
    { action: "right_click" },
    { action: "move" },
    { action: "scroll", dy: -240 },
    { action: "drag", toX: 800, toY: 300 },
    { action: "type", text: "hi" },
    { action: "press", text: "enter" },
    { action: "press", text: "primary+s" },
  ]) {
    const [tool, args] = makeInput(step, { x: 0.5, y: 0.5 }, size, "win32");
    assert.ok(pinnedArgs[tool], `${step.action} → unknown tool ${tool}`);
    const accepted = pinnedArgs[tool].split(",");
    for (const key of Object.keys(args))
      assert.ok(accepted.includes(key), `${tool} refuses ${key}`);
  }
});
test("shortcut translation and Unicode are handed to Cua without shell expansion", () => {
  for (const platform of ["linux", "win32"]) {
    const [, args] = makeInput(
      { action: "press", text: "primary+shift+v" },
      null,
      null,
      platform,
    );
    assert.deepEqual(args.keys, ["ctrl", "shift", "v"]);
  }
  assert.equal(
    makeInput({ action: "type", text: "été 你好 🌊" })[1].text,
    "été 你好 🌊",
  );
  assert.equal(makeInput({ action: "press", text: "end" })[0], "press_key");
});
test("cancellation during driver warm-up prevents input and refusals never retry", async () => {
  const events = [];
  const driver = {
    connect: async () => {},
    cursor: async () => {},
    call: async (name) => {
      events.push(name);
      throw Error("refused");
    },
  };
  const run = (fn) =>
    nativeStep(
      driver,
      { action: "type", text: "hello" },
      null,
      null,
      undefined,
      fn,
    );
  await assert.rejects(
    run(() => {
      throw Error("cancelled");
    }),
    /cancelled/,
  );
  assert.equal(events.length, 0);
  await assert.rejects(
    run(() => {}),
    /refused/,
  );
  assert.deepEqual(events, ["type_text"]);
});
test("native model tools require review and administrative tools stay manual", async () => {
  const calls = [];
  const tools = new Map([
    ["list_windows", {}],
    ["run_script", {}],
    ["launch_app", {}],
  ]);
  const c = { connect: async () => tools, call: async (n) => calls.push(n) };
  const run = (tool, review = assert.fail) =>
    modelTool(
      c,
      { text: JSON.stringify({ tool }) },
      new AbortController().signal,
      review,
    );
  assert(!JSON.parse(await run("tools")).includes("run_script"));
  await assert.rejects(run("run_script"), /Apps & tools/);
  await assert.rejects(
    run("list_windows", () => {
      throw Error("cancelled");
    }),
    /cancelled/,
  );
  assert.equal(calls.length, 0);
  await run("list_windows", () => {});
  assert.deepEqual(calls, ["list_windows"]);
});
test("Live wires extract 24 kHz voice separately from the transcript and ignore images", () => {
  const data = "AAACAA==";
  const g = google("", "").read({
    serverContent: {
      outputTranscription: { text: "Hello" },
      modelTurn: {
        parts: [
          { inlineData: { mimeType: "audio/pcm;rate=24000", data } },
          { inlineData: { mimeType: "image/jpeg", data: "bad" } },
        ],
      },
    },
  });
  assert.deepEqual(g.pcm, [data]);
  assert.equal(g.delta, "Hello");
  assert.deepEqual(
    router("", "").read({ type: "response.output_audio.delta", delta: data })
      .pcm,
    [data],
  );
});
test("PCM chunks are contiguous and Stop immediately disconnects every node", () => {
  const starts = [],
    nodes = [];
  const ctx = {
    currentTime: 1,
    createBuffer(ch, n, hz) {
      assert.equal(hz, 24000);
      assert.equal(ch, 1);
      return { duration: n / hz, getChannelData: () => new Float32Array(n) };
    },
    createBufferSource() {
      let s = {
        connect() {},
        start(t) {
          starts.push(t);
        },
        stop() {
          s.stopped = true;
        },
        disconnect() {},
      };
      nodes.push(s);
      return s;
    },
  };
  const audio = new ReplyAudio(() => ctx);
  audio.play(Buffer.alloc(4800).toString("base64"));
  audio.play(Buffer.alloc(4800).toString("base64"));
  assert.equal(starts[1], starts[0] + 0.1);
  audio.stop();
  assert(nodes.every((n) => n.stopped));
  assert.equal(audio.nodes.size, 0);
});
test("voice settings are provider-specific and the Gemini default stays implicit", () => {
  const { replyVoice } = require("../app/providers");
  assert.equal(replyVoice({ apiVoice: "Kore" }, "api"), "marin");
  assert.equal(replyVoice({ geminiVoice: "Kore" }, "gemini"), "Kore");
  assert.equal(replyVoice({ geminiVoice: "Kore" }, "routerlive"), undefined);
  assert.equal(
    google("", "").setup().setup.generationConfig.speechConfig,
    undefined,
  );
  assert.equal(
    google("", "", "", "Kore").setup().setup.generationConfig.speechConfig
      .voiceConfig.prebuiltVoiceConfig.voiceName,
    "Kore",
  );
});
test("OpenAI Realtime uses voice only on request and ignores stale audio", async () => {
  class Socket extends EventEmitter {
    send(m) {
      this.sent = JSON.parse(m);
    }
  }
  const audio = [];
  const client = new Live(
    "test",
    { speaker: (d) => audio.push(d), replyVoice: "cedar", status: () => {} },
    Socket,
  );
  client.ws.emit("open");
  assert.deepEqual(client.ws.sent.session.output_modalities, ["audio"]);
  assert.equal(client.ws.sent.session.audio.output.voice, "cedar");
  client.id = "current";
  client.pending = true;
  for (const response_id of ["old", "current"])
    client.ws.emit(
      "message",
      JSON.stringify({
        type: "response.output_audio.delta",
        response_id,
        delta: "AAACAA==",
      }),
    );
  assert.deepEqual(audio, ["AAACAA=="]);
});

test("Windows click errors distinguish preflight from dispatch without retrying or leaking handles", async () => {
  const { Cua } = require("../app/cua");
  const post =
    "foreground_unavailable: exact target HWND 0x40162 or a verified same-process post-action window was not foreground after the click (actual foreground HWND 0xe0d26)";
  for (const text of [
    post,
    "foreground_unavailable: Windows did not activate exact target HWND 0x1234 (actual foreground HWND 0x5678); no mouse input was sent",
    "foreground_unavailable: exact target HWND 0x1234 disappeared before mouse input could be sent",
    "foreground_unavailable: desktop target not active",
    "foreground_unavailable: other 0x1234",
  ]) {
    const c = new Cua(".");
    let calls = 0;
    c.tools = new Map(
      ["click", "get_screen_size"].map((name) => [name, { inputSchema: {} }]),
    );
    c.connect = c.cursor = async () => {};
    const bounds = { width: 3840, height: 1080 };
    c.client = {
      callTool: async ({ name }) => {
        if (name === "get_screen_size") return { structuredContent: bounds };
        calls++;
        return { isError: true, content: [{ type: "text", text }] };
      },
    };
    const run = () =>
      nativeStep(
        c,
        { action: "click", x: 500, y: 500 },
        null,
        bounds,
        new AbortController().signal,
        async () => {},
      );
    if (text === post)
      assert.deepEqual(await run(), {
        focusChanged: true,
        effect: "unverifiable",
      });
    else
      await assert.rejects(
        run(),
        (e) =>
          !e.message.includes("0x") &&
          (text.includes("other")
            ? /could not confirm focus/
            : /No click was sent/
          ).test(e.message),
      );
    assert.equal(calls, 1);
  }
});

test("a click the driver refused before sending it goes out after its window came to the front", async () => {
  const { Cua } = require("../app/cua");
  const bounds = { width: 1000, height: 1000 };
  const refused = "foreground_unavailable: desktop target not active";
  const run = async (answers, toFront) => {
    const c = new Cua(".");
    const clicks = [];
    c.tools = new Map(
      ["click", "get_screen_size"].map((name) => [name, { inputSchema: {} }]),
    );
    c.connect = c.cursor = async () => {};
    c.client = {
      callTool: async ({ name, arguments: args }) => {
        if (name === "get_screen_size") return { structuredContent: bounds };
        clicks.push([args.x, args.y]);
        const text = answers.shift();
        return text
          ? { isError: true, content: [{ type: "text", text }] }
          : { structuredContent: { effect: "unverifiable" } };
      },
    };
    const result = await nativeStep(
      c,
      { action: "click", x: 100, y: 200 },
      null,
      bounds,
      new AbortController().signal,
      async () => {},
      undefined,
      false,
      null,
      { x: -1000, y: 0, ...bounds },
      toFront,
    ).catch((error) => error);
    return { result, clicks };
  };
  const asked = [];
  const yes = async ({ x, y }) => asked.push([x, y]);
  const once = await run([refused], yes);
  assert.deepEqual(once.result, { effect: "unverifiable" });
  assert.deepEqual(once.clicks, [
    [-900, 200],
    [-900, 200],
  ]);
  assert.deepEqual(asked, [[-900, 200]]);
  // Refused twice, or the window could not come to the front: nothing sent.
  for (const [answers, toFront, tries] of [
    [[refused, refused], yes, 2],
    [[refused], async () => false, 1],
    [[refused], null, 1],
  ]) {
    const { result, clicks } = await run(answers, toFront);
    assert.equal(result.code, "CUA_NO_MOUSE_INPUT");
    assert.equal(result.refused, true);
    assert.equal(clicks.length, tries);
  }
  // A click that may have gone out is never sent again.
  asked.length = 0;
  for (const text of [
    "foreground_unavailable: other",
    "foreground_unavailable: exact target HWND 0x1 or a verified same-process post-action window was not foreground after the click (actual foreground HWND 0x2)",
  ])
    assert.equal((await run([text], yes)).clicks.length, 1);
  assert.deepEqual(asked, []);
});

test("an interrupted input is told apart from other refusals", async () => {
  const { Cua } = require("../app/cua");
  for (const [text, code] of [
    [
      "input interrupted: desktop changed after target validation",
      "CUA_INPUT_INTERRUPTED",
    ],
    ["The window says input interrupted: test", undefined],
  ]) {
    const c = new Cua(".");
    c.tools = new Map([["type_text", { inputSchema: {} }]]);
    c.client = {
      callTool: async () => ({
        isError: true,
        content: [{ type: "text", text }],
      }),
    };
    await assert.rejects(
      c.request("type_text", { text: "hello" }),
      (e) => e.code === code && e.message === "Cua Driver · " + text,
    );
  }
});

test("Cua binds a verified center button to a local window snapshot and never falls back after input", async () => {
  const nativeWindow = { pid: 123, window_id: 456 };
  const item = {
    role: "button",
    x: 500,
    y: 500,
    nativeWindow,
    target: {
      control: { x: 400, y: 380, width: 200, height: 40, name: "Test" },
    },
  };
  const button = {
    label: "Test",
    role: "Button",
    frame: { x: 400, y: 380, w: 200, h: 40 },
    enabled: true,
    actions: ["invoke"],
    element_token: "s00000001:1",
  };
  const bounds = { width: 1000, height: 800 };
  for (const scenario of [
    "exact",
    "unavailable",
    "stale",
    "moved",
    "ambiguous",
    "disabled",
    "cancel",
    "off-center",
    "right_click",
  ]) {
    const calls = [];
    const c = {
      connect: async () => {},
      cursor: async () => {},
      call: async (name, args) => {
        calls.push([name, args]);
        if (name === "get_screen_size") return bounds;
        if (name === "get_window_state") {
          assert.equal(args.include_screenshot, false);
          assert.equal(args.window_id, nativeWindow.window_id);
          return {
            ...nativeWindow,
            pid: scenario === "stale" ? 124 : 123,
            ui_tree_revision: 777,
            elements:
              scenario === "ambiguous"
                ? [button, button]
                : scenario === "moved"
                  ? [{ ...button, frame: { ...button.frame, x: 10 } }]
                  : [{ ...button, enabled: scenario !== "disabled" }],
          };
        }
        if (scenario === "unavailable") throw Error("background_unavailable");
      },
    };
    const run = () =>
      nativeStep(
        c,
        {
          action: scenario === "right_click" ? scenario : "click",
          x: scenario === "off-center" ? 525 : 500,
          y: 500,
        },
        null,
        bounds,
        new AbortController().signal,
        async () => {
          if (scenario === "cancel") throw Error("cancelled");
        },
        item,
      );
    if (["stale", "disabled", "cancel", "unavailable"].includes(scenario))
      await assert.rejects(run(), /changed|cancelled|background_unavailable/);
    else await run();
    const clicks = calls.filter(([n]) => n.includes("click"));
    if (["stale", "disabled", "cancel"].includes(scenario)) {
      assert.equal(clicks.length, 0);
      continue;
    }
    assert.equal(clicks.length, 1);
    if (["exact", "unavailable"].includes(scenario))
      assert.deepEqual(clicks[0][1], {
        element_token: button.element_token,
        ui_tree_revision: 777,
        delivery_mode: "background",
      });
    else assert.equal(clicks[0][1].scope, "desktop");
  }
});

test("a mismatched desktop aspect ratio blocks pointer input", async () => {
  const driver = {
    connect: async () => {},
    cursor: async () => {},
    call: async (name) => {
      assert.equal(name, "get_screen_size");
      return { width: 1920, height: 1080 };
    },
  };
  await assert.rejects(
    nativeStep(
      driver,
      { action: "click", x: 500, y: 500 },
      null,
      { width: 3840, height: 1080 },
      null,
      assert.fail,
    ),
    /display changed/,
  );
});

test("the first Paint stroke after a click gets a click on its path", async () => {
  const paint = { hwnd: 7, app: { id: "mspaint.exe" } };
  const other = { hwnd: 8, app: { id: "photoshop.exe" } };
  const click = { action: "click", x: 400, y: 80 };
  const drag = { action: "drag", x: 100, y: 500, toX: 200, toY: 500 };
  const stroke = new PaintStroke();
  assert.equal(stroke.lost(drag, paint), false, "no click before");
  stroke.sent(click, paint);
  assert.equal(stroke.lost(click, paint), false);
  assert.equal(stroke.lost(drag, other), false);
  assert.equal(stroke.lost(drag, { ...paint, hwnd: 9 }), false);
  assert.equal(stroke.lost(drag, null), false);
  assert.equal(stroke.lost(drag, paint), true);
  stroke.sent(drag, paint);
  assert.equal(stroke.lost(drag, paint), false, "only the first stroke");
  stroke.sent(click, other);
  assert.equal(stroke.lost(drag, other), false, "only in Paint");

  const properties = Object.fromEntries(
    ["scope", "from_x", "from_y", "to_x", "to_y"].map((k) => [k, {}]),
  );
  const run = async (first, abort, step = drag) => {
    const calls = [];
    const stop = new AbortController();
    const cua = {
      connect: async () => new Map([["drag", { inputSchema: { properties } }]]),
      cursor: async () => {},
      call: async (name, args) => {
        if (name === "get_screen_size") return { width: 1000, height: 1000 };
        calls.push([name, args.x ?? args.from_x, args.y ?? args.from_y]);
        if (abort) stop.abort();
      },
    };
    const bounds = { width: 1000, height: 1000 };
    const sent = nativeStep(
      cua,
      step,
      null,
      bounds,
      stop.signal,
      async () => calls.push("checked"),
      undefined,
      first,
    );
    if (abort) await assert.rejects(sent, { name: "AbortError" });
    else await sent;
    return calls;
  };
  assert.deepEqual(await run(false), ["checked", ["drag", 100, 500]]);
  assert.deepEqual(await run(true), [
    "checked",
    ["click", 112, 500],
    ["drag", 100, 500],
  ]);
  // Never past the end of a short stroke.
  assert.deepEqual((await run(true, false, { ...drag, toX: 105 }))[1], [
    "click",
    105,
    500,
  ]);
  assert.deepEqual(
    await run(true, true),
    ["checked", ["click", 112, 500]],
    "Stop in between keeps the stroke from being sent",
  );
});
test("native drag works in either direction and validates both endpoints before dispatch", async () => {
  const step = { action: "drag", x: 900, y: 25, toX: 0, toY: 1000 };
  assert.deepEqual(validate([step]), [step]);
  const props = Object.fromEntries(
    ["scope", "from_x", "from_y", "to_x", "to_y"].map((k) => [k, {}]),
  );
  const calls = [];
  const cua = {
    connect: async () =>
      new Map([["drag", { inputSchema: { properties: props } }]]),
    cursor: async () => {},
    call: async (name, args) => {
      if (name === "get_screen_size") return { width: 3840, height: 2160 };
      calls.push([name, args]);
    },
  };
  const send = () =>
    nativeStep(
      cua,
      step,
      null,
      { width: 1920, height: 1080 },
      new AbortController().signal,
      async () => calls.push("checked"),
    );
  await send();
  assert.deepEqual(calls, [
    "checked",
    [
      "drag",
      { scope: "desktop", from_x: 3456, from_y: 54, to_x: 0, to_y: 2159 },
    ],
  ]);
  delete props.scope;
  await assert.rejects(send, /unavailable/);
  assert.equal(calls.length, 2);
  for (const wrong of [
    { toX: NaN },
    { y: null },
    { toY: 1001 },
    { x: -1 },
    { toX: 900, toY: 25 },
    { toX: "15" },
  ])
    assert.throws(() => validate([{ ...step, ...wrong }]));
  const { Recovery } = require("../app/tasks");
  const r = new Recovery();
  r.protect([step]);
  assert.throws(() => r.assertFresh({ ...step }), /already sent/);
  assert.throws(
    () => r.assertFresh({ ...step, toX: step.toX + 2 }),
    /already sent/,
  );
  // Same start, different end: another line, such as the next ray of a sun.
  r.assertFresh({ ...step, toX: 40 });
});

test("the agent cursor uses Scend's theme unless Cua's own is chosen", () => {
  const { cursorTheme } = require("../app/cua");
  assert.equal(cursorTheme(undefined), "scend");
  // The Sunset theme was replaced; a saved choice moves to Scend's theme.
  assert.equal(cursorTheme("sunset"), "scend");
  assert.equal(cursorTheme("scend"), "scend");
  assert.equal(cursorTheme("default"), "default");
});

test("the packaged cursor theme matches its generator", () => {
  require("node:child_process").execFileSync(
    process.execPath,
    [require.resolve("../scripts/cursor-theme.js"), "--check"],
    { stdio: "pipe" },
  );
});

test("a cursor colour is a named or a hex one, and picks its own theme", () => {
  const {
    cursorAccent,
    cursorLottie,
    defaultAccent,
    themeId,
  } = require("../app/cursor-theme");
  for (const bad of [undefined, null, "", "none", "teal", "#fff", "#12345g", 7])
    assert.equal(cursorAccent(bad), defaultAccent);
  assert.equal(cursorAccent("#3B82F6"), "#3b82f6");
  assert.equal(cursorAccent("pink"), "pink");
  assert.equal(themeId("#3b82f6"), "app.scend.cursor4.3b82f6");
  assert.equal(themeId("blue"), themeId("#3b82f6"));
  assert.equal(themeId(), themeId(defaultAccent));
  // The first theme's id must not come back: it may still be installed.
  assert.notEqual(themeId(), "app.scend.cursor");
  assert(!cursorLottie("#3b82f6").equals(cursorLottie("black")));
});

test("the cursor's look replaces only the driver's defaults", async () => {
  const { Cua } = require("../app/cua");
  const c = new Cua(".", undefined, () => ({}));
  let cursor = { rotate: "heading", halo: true };
  const sent = [];
  c.tools = new Map(
    ["get_config", "set_config"].map((n) => [n, { inputSchema: {} }]),
  );
  c.request = async (name, args) => {
    if (name === "get_config") return { cursor };
    sent.push(args);
  };
  await c.look(true);
  await c.look(false); // the driver's defaults are already there
  cursor = { rotate: "off", halo: false }; // a turn the person chose
  await c.look(true);
  await c.look(false);
  cursor = { rotate: "lean", halo: false };
  await c.look(true);
  await c.look(false);
  cursor = { rotate: "lean" }; // a driver without the light
  await c.look(false);
  assert.deepEqual(sent, [
    { "cursor.rotate": "lean", "cursor.halo": "off" },
    { "cursor.halo": "default" },
    { "cursor.rotate": "default", "cursor.halo": "default" },
    { "cursor.rotate": "default" },
  ]);
});

test("the agent cursor stays up through a task and fades after it", async () => {
  const { Cua } = require("../app/cua");
  const c = new Cua(".", undefined, () => ({}));
  const sent = [];
  c.tools = new Map([["set_agent_cursor_motion", { inputSchema: {} }]]);
  c.client = {
    callTool: async ({ name, arguments: a }) => {
      sent.push([name, a.idle_hide_ms]);
      return { content: [{ type: "text", text: "ok" }] };
    },
  };
  c.style = "[]";
  await c.hold(true);
  await c.hold(true); // no repeat while busy
  await c.hold(false);
  assert.equal(sent.length, 2);
  assert.equal(sent[0][1], 0, "never hides during the task");
  assert.ok(sent[1][1] > 0 && sent[1][1] < 2000, "fades soon after");
  // With the cursor off, nothing is sent.
  const off = new Cua(".", undefined, () => ({ showCursor: false }));
  off.tools = c.tools;
  off.client = c.client;
  off.style = "[]";
  await off.hold(true);
  assert.equal(sent.length, 2);
});

test("the arrow's travel time follows the distance", async () => {
  const { Cua, landsAfter } = require("../app/cua");
  assert.equal(landsAfter(0), 60);
  assert(landsAfter(100) < landsAfter(400));
  assert.equal(landsAfter(5000), 300);
  assert(landsAfter(400, true) > landsAfter(400));
  const c = new Cua(".", undefined, () => ({}));
  const sent = [];
  c.request = async (name, args) => {
    if (name === "get_agent_cursor_state")
      return { position: { x: 100, y: 100 } };
    sent.push([args.glide_duration_ms, args.effects.ripple]);
  };
  assert.equal(await c.arrowAt(), null, "no arrow yet");
  c.style = "[]";
  const to = { x: 500, y: 100 };
  // The driver draws the ripple unless Scend does.
  assert.equal(await c.pace(c.arrowAt(), to, true), landsAfter(400));
  c.ripple = () => {};
  await c.pace(c.arrowAt(), to, true);
  await c.pace(c.arrowAt(), to, false);
  assert.deepEqual(
    sent.map(([, ripple]) => ripple),
    ["on", "off", "on"],
  );
  assert(sent[0][0] > landsAfter(400), "the glide goes on after landing");
  // The driver's own clicks get the usual pace and the driver's ripple.
  await c.unpace();
  await c.unpace();
  assert.equal(sent.length, 4);
  assert.equal(sent[3][1], "on");
  // A driver that refuses costs the look, not the click.
  c.request = async () => {
    throw Error("no");
  };
  assert.equal(await c.pace(c.arrowAt(), to, true), null);
  assert.equal(await c.pace({ x: 0, y: 0 }, to, true), null);
});

test("a click draws its ripple when the arrow lands, not when it fails", async () => {
  const { nativeStep } = require("../app/cua-actions");
  const order = [];
  const cua = {
    connect: async () => new Map(),
    cursor: async () => {},
    arrowAt: async () => ({ x: 0, y: 0 }),
    pace: async (from, to, click) => {
      order.push(["pace", to, click]);
      return 120;
    },
    ripple: (at, lands) => {
      order.push(["ripple", at, lands]);
      return () => order.push("taken back");
    },
    call: async (name) => {
      if (name === "get_screen_size") return { width: 1000, height: 500 };
      order.push(name);
      if (cua.fails) throw Error("refused");
      return {};
    },
  };
  const click = () =>
    nativeStep(
      cua,
      { action: "click", x: 500, y: 500 },
      null,
      { x: 0, y: 0, width: 1000, height: 500 },
      undefined,
      async () => {},
    );
  await click();
  assert.deepEqual(order, [
    ["pace", { x: 500, y: 250 }, true],
    ["ripple", { x: 0.5, y: 0.5 }, 120],
    "click",
  ]);
  cua.fails = true;
  await assert.rejects(click(), /refused/);
  assert.equal(order.at(-1), "taken back");
});
