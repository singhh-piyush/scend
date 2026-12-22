const test = require("node:test");
const assert = require("node:assert/strict");
const {
  saveConfig,
  readKey,
  modelSettings,
  availableKey,
  credentials,
  routerModels,
  codexModels,
} = require("../app/providers");
const { permissions } = require("../app/permissions");
const { Visibility } = require("../app/visibility");
const { OpenRouter } = require("../app/openrouter");
test("Gemini 4 defaults respect explicit model choices and provider credentials", () => {
  const env = { GEMINI_API_KEY: "google", AI_GATEWAY_API_KEY: "gateway" };
  assert.equal(availableKey({}, env), "gemini");
  assert.equal(availableKey({}, { AI_GATEWAY_API_KEY: "only" }), "vercel");
  assert.equal(availableKey({}, {}), undefined);
  assert.equal(availableKey({ geminiSecret: "saved" }, {}), "gemini");
  const models = modelSettings({}, {});
  assert.equal(models.gemini, "gemini-4-live");
  assert.equal(models.vercel, "google/gemini-4-neon-fast");
  assert.equal(models.openrouter, "google/gemini-4-neon");
  const saved = {
    vercel: "openai/gpt-5.4-mini",
    gemini: "gemini-3.8-live",
    openrouter: "google/gemini-3.5-flash",
  };
  assert.deepEqual(modelSettings({ models: saved }, env), {
    ...models,
    ...saved,
  });
});
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s),
  decryptString: (b) => b.toString(),
};
const sample = {
  provider: "api",
  key: "openai-test",
  preferences: "",
  model: "gpt-realtime",
  autoListen: true,
};
test("ChatGPT local voice is opt-in and survives switching providers", () => {
  const prefs = { provider: "chatgpt", model: "mock", preferences: "" };
  const initial = saveConfig({}, prefs, storage, {});
  assert.equal(initial.localVoice, false);
  const enabled = saveConfig(
    initial,
    { ...prefs, localVoice: true },
    storage,
    {},
  );
  const switched = saveConfig(
    enabled,
    { ...sample, localVoice: false },
    storage,
    {},
  );
  assert.equal(saveConfig(switched, prefs, storage, {}).localVoice, true);
  assert.equal(
    saveConfig(switched, { ...prefs, localVoice: false }, storage, {})
      .localVoice,
    false,
  );
});
test("provider secrets, overrides and model selections stay independent", () => {
  const a = saveConfig({}, sample, storage, {});
  const b = saveConfig(
    a,
    {
      ...sample,
      provider: "openrouter",
      key: "sk-or-test",
      model: "google/example",
    },
    storage,
    {},
  );
  assert.equal(readKey("api", b, storage, {}), "openai-test");
  assert.equal(
    readKey("openrouter", b, storage, { OPENAI_API_KEY: "other" }),
    "sk-or-test",
  );
  assert.equal(readKey("chatgpt", b, storage, {}), null);
  assert.equal(modelSettings(b).api, "gpt-realtime");
  assert.equal(modelSettings(b).openrouter, "google/example");
  assert(!JSON.stringify(credentials(b, {})).includes("sk-or-test"));
  const c = saveConfig(b, { ...sample, remove: true, key: "" }, storage, {});
  assert.equal(c.autoListen, false);
  assert.equal(readKey("openrouter", c, storage, {}), "sk-or-test");
  assert.equal(readKey("api", c, storage, {}), "");
});
test("block key mixups and insecure key storage", () => {
  assert.throws(
    () => saveConfig({}, { ...sample, key: "sk-or-invalid" }, storage, {}),
    /OpenRouter/,
  );
  assert.throws(
    () => saveConfig({}, { ...sample, provider: "openrouter" }, storage, {}),
    /OpenRouter/,
  );
  assert.throws(
    () =>
      saveConfig(
        {},
        sample,
        { ...storage, getSelectedStorageBackend: () => "basic_text" },
        {},
      ),
    /key store/,
  );
  assert.throws(
    () => saveConfig({}, { ...sample, key: "" }, storage, {}),
    /OpenAI/,
  );
});
test("catalogs prefer voice, require vision, and exclude batch-only or tool-less routes", () => {
  const router = (id) => ({
    id,
    architecture: { input_modalities: ["audio", "image"] },
    supported_parameters: ["tools"],
  });
  assert.deepEqual(
    routerModels([
      router("abc"),
      router("abc:batch"),
      { ...router("bad"), supported_parameters: [] },
    ]),
    [{ id: "abc", audio: true, levels: [] }],
  );
  const list = codexModels([
    { model: "a", inputModalities: ["image"], isDefault: true },
    { model: "b", inputModalities: ["audio", "image"] },
    { model: "c", inputModalities: ["text"] },
  ]);
  assert.deepEqual(
    list.map((m) => m.id),
    ["b", "a"],
  );
});
test("permission checks represent the active OS and missing Omarchy tools", () => {
  assert.equal(
    permissions("linux", null, false, {}, () => false).input,
    "help",
  );
  assert.equal(
    permissions("linux", null, false, { DISPLAY: ":0" }, () => false).input,
    "test",
  );
  const win = permissions("win32");
  assert.deepEqual([win.input, win.screen, win.mic], ["test", "test", "test"]);
  assert.equal(
    permissions("win32", { getMediaAccessStatus: () => "denied" }).mic,
    "settings",
  );
  assert.match(
    permissions("linux", null, true, {}, (bin) => bin !== "hyprctl").detail,
    /hyprctl/,
  );
  assert.equal(
    permissions(
      "linux",
      null,
      false,
      { WAYLAND_DISPLAY: "wayland-1" },
      () => true,
    ).input,
    "help",
  );
  assert.equal(
    permissions(
      "linux",
      null,
      false,
      { WAYLAND_DISPLAY: "wayland-1" },
      () => true,
    ).screen,
    "help",
  );
});
test("a covered target parks the bar once and restores it without taking focus", () => {
  let visible = true,
    restored = 0;
  const bar = {
    getBounds: () => ({ x: 10, y: 10, width: 100, height: 40 }),
    isFocused: () => false,
    isVisible: () => visible,
    hide: () => (visible = false),
    showInactive: () => {
      visible = true;
      restored++;
    },
    isDestroyed: () => false,
  };
  const v = new Visibility(bar);
  assert(!v.park({ x: 110, y: 10 }));
  assert(v.park({ x: 10, y: 10 }));
  assert(!visible);
  assert(!v.park());
  v.restore();
  v.restore();
  assert.equal(restored, 1);
  visible = false;
  v.park();
  v.restore();
  assert(!visible);
});
test("only a target under the drawn pill or a card parks the bar", () => {
  let visible = true;
  const bar = {
    getBounds: () => ({ x: 0, y: 0, width: 560, height: 720 }),
    isFocused: () => false,
    isVisible: () => visible,
    hide: () => (visible = false),
    isDestroyed: () => false,
  };
  const pill = { x: 100, y: 12, width: 360, height: 56 };
  const v = new Visibility(bar, false, () => [pill]);
  // The transparent part of the window lets clicks through: no need to hide.
  assert(!v.park({ x: 300, y: 400 }));
  assert(visible);
  assert(v.park({ x: 300, y: 40 }));
  assert(!visible);
});
test("OpenRouter voice, vision, action feedback and text use the selected model", async () => {
  const calls = [],
    events = [];
  const mock = async (url, options) => {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer demo");
    const body = JSON.parse(options.body);
    calls.push(body);
    const message =
      calls.length === 1
        ? {
            role: "assistant",
            tool_calls: [
              {
                id: "test",
                function: {
                  name: "desktop",
                  arguments: JSON.stringify({
                    steps: [{ action: "scroll", dy: 50 }],
                  }),
                },
              },
            ],
          }
        : { role: "assistant", content: "Finished" };
    return { ok: true, json: async () => ({ choices: [{ message }] }) };
  };
  const bot = new OpenRouter(
    "demo",
    {
      model: "vision",
      preferences: "",
      audioEnabled: true,
      frame: async () => "data:image/jpeg;base64,AA==",
      act: async (steps) => {
        events.push(steps);
      },
      done: (t) => events.push(t),
      error: assert.fail,
      status() {},
      arm() {},
    },
    mock,
  );
  await bot.voiceReady();
  await bot.ask(null, "data:audio/wav;base64,AAA=");
  assert.equal(calls[0].model, "vision");
  assert.equal(calls[0].messages.at(-1).content[0].input_audio.data, "AAA=");
  assert.equal(calls[0].messages.at(-1).content[1].type, "image_url");
  assert.equal(calls[1].messages.at(-2).tool_call_id, "test");
  assert.deepEqual(events, [[{ action: "scroll", dy: 50 }], "Finished"]);
  assert(!JSON.stringify(bot.history).includes("base64"));
});
test("voice preparation overlaps the pause without submitting partial speech", () => {
  const { Speech } = require("../app/speech");
  const events = [];
  const speech = new Speech(
    () => events.push("start"),
    () => events.push("submit"),
    () => events.push("prepare"),
  );
  const push = (count, level) => {
    for (let i = 0; i < count; i++) speech.push(Buffer.alloc(960, level));
  };
  push(12, 40);
  push(11, 0);
  assert.deepEqual(events, ["start", "prepare"]);
  push(5, 40);
  push(17, 0);
  assert(!events.includes("submit"));
  push(1, 0);
  assert.equal(events.at(-1), "submit");
});

test("Linux access hints do not advertise other desktops", () => {
  for (const [hypr, gnome] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    for (const installed of [false, true]) {
      const state = permissions(
        "linux",
        {},
        hypr,
        { WAYLAND_DISPLAY: "wayland-1" },
        () => installed,
        gnome,
      );
      assert.doesNotMatch(
        [state.detail, state.screenDetail].join(" "),
        /GNOME|Hyprland|niri|Sway|Omarchy/i,
      );
    }
  }
});
