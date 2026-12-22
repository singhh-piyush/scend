const test = require("node:test");
const assert = require("node:assert/strict");
const { language, translate, translateDocument } = require("../app/i18n");

test("Korean regional variants select Korean and unsupported UI locales fall back to English", () => {
  for (const locale of ["ko", "ko-KR", "ko_KR", "KO-kp"])
    assert.equal(language(locale), "ko");
  for (const locale of ["en", "ja-JP", "kok", undefined])
    assert.equal(language(locale), "en");
  assert.equal(translate("en", "Speak replies"), "Speak replies");
  assert.equal(translate("ko", "Speak replies"), "답변 읽어 주기");
  assert.equal(translate("ko", "External diagnostic"), "External diagnostic");
});

test("Home and setup labels have Korean and both Chinese translations", () => {
  for (const locale of ["ko", "zh-Hans", "zh-Hant"])
    for (const label of [
      "Home",
      "Scend is ready",
      "Launch Scend",
      "Find a setting",
      "Control",
      "Look",
      "Instructions",
      "App",
      "Use this connection",
      "Open",
      "Connect a model",
      "Scend needs one to see the screen and plan.",
      "Sign in with ChatGPT",
      "Use your ChatGPT plan",
      "DeepSeek, Gemini, OpenRouter and others",
      "Run a model on this computer",
      "Skip for now",
      "Built-in commands like “open Notepad” still work.",
      "Type only for now",
      "When should Scend ask?",
      "You can change this any time.",
      "Ask before each change.",
      "Sending, deleting, payments and passwords.",
      "Task",
      "Control computer",
      "Speak",
      "Text only",
      "Local Whisper",
      "Label",
      "Screenshot",
      "Press",
      "Drawing",
      "{count} s",
      "Run task",
      "Start",
      "Connect a model in Settings to use voice.",
      "Stop the current task first.",
      "Invalid setup step",
      "Invalid sender",
    ])
      assert.notEqual(translate(locale, label), label, locale + " " + label);
});
test("follow-up questions are translated", () => {
  for (const locale of ["ko", "zh-Hans", "zh-Hant"])
    for (const label of [
      "Follow-up questions",
      "When a request could mean two things, Scend can ask which one you mean before it goes on. This is separate from approvals.",
      "Never ask",
      "Ask when a wrong guess matters",
      "Ask whenever it’s unclear",
      "Or type your own",
      "Send answer",
      "Speak your answer",
    ])
      assert.notEqual(translate(locale, label), label, locale + " " + label);
});
test("the approval reset notice is translated", () => {
  const notice = "Model changed. Approvals are back to risky actions.";
  for (const locale of ["ko", "zh-Hans", "zh-Hant"])
    assert.notEqual(translate(locale, notice), notice);
});

test("Chinese UI honors the script before the region and survives a second lookup", () => {
  for (const locale of [
    "zh",
    "zh-CN",
    "zh_SG",
    "zh-MY",
    "ZH-hans-TW",
    "zh-Hans-HK",
  ])
    assert.equal(language(locale), "zh-Hans");
  for (const locale of ["zh-TW", "zh_hk", "ZH-MO", "zh_Hant_CN", "zh-Hant-TW"])
    assert.equal(language(locale), "zh-Hant");
  for (const locale of ["zh-Hans", "zh-Hant"])
    assert.equal(language(language(locale)), locale);
  for (const locale of ["zhx", "en-ZH", "en-HK", "ja-TW", null])
    assert.equal(language(locale), "en");
});

test("Chinese privacy and review prompts preserve recipients, consent and diagnostics", () => {
  const notice =
    "From when Scend opens until you stop, your mic and the screen in use stream to {provider}. API charges may apply.";
  for (const [locale, privacy, allow] of [
    [
      "zh-Hans",
      /麦克风音频和正在使用的屏幕画面.*OpenRouter 和 Google.*直到你停止监听.*API 费用/,
      "允许",
    ],
    [
      "zh-Hant",
      /麥克風音訊和使用中的螢幕畫面.*OpenRouter 和 Google.*直到你停止聆聽.*API 費用/,
      "允許",
    ],
  ]) {
    const provider = translate(locale, "OpenRouter and Google");
    assert.match(translate(locale, notice, { provider }), privacy);
    assert.equal(translate(locale, "Allow"), allow);
    assert.match(
      translate(locale, "{permission} access failed. {error}", {
        permission: translate(locale, "Screen"),
        error: "NotAllowedError {provider}",
      }),
      /NotAllowedError \{provider\}$/,
    );
    assert.equal(
      translate(locale, "External diagnostic"),
      "External diagnostic",
    );
  }
});

test("the Approvals setting and its warnings are translated", () => {
  const html = require("node:fs").readFileSync(
    require.resolve("../app/desktop.html"),
    "utf8",
  );
  const warning = html
    .match(/<small id="autoHint"[^>]*>([^<]+)<\/small\s*>/)[1]
    .trim()
    .replace(/\s+/g, " ");
  assert.match(warning, /whole task without asking/);
  // Settings, Home and the setup say the same.
  const source = require("node:fs").readFileSync(
    require.resolve("../app/desktop.js"),
    "utf8",
  );
  const block = /levelHints = \{([^]+?)\};/.exec(source)[1];
  const hints = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(hints.length, 2);
  assert.equal(hints[1], warning);
  const page = html.replace(/\s+/g, " ");
  assert.equal(page.split(warning).length, 3);
  // Hidden for now (approvals.js).
  assert.doesNotMatch(html, /value="auto" data-icon|name="level" value="auto"/);
  const strings = [
    warning,
    "Approvals",
    "Reading the screen never asks.",
    "Ask for everything",
    "Ask for risky actions",
    ...hints,
    "Ask when it matters",
    "Autopilot",
    "Not available on Linux yet",
    "Ask for risky actions again",
    ...["Paying", "Deleting", "Sending", "Confirming", "Allowing"].map(
      (word) => word + " in {seconds} · Esc pauses",
    ),
    "Turning off in {seconds} · Esc pauses",
    "Quit Scend",
    "Responding",
    "Details",
    "Hide details",
  ];
  for (const locale of ["ko", "zh-Hans", "zh-Hant"])
    for (const text of strings)
      assert.notEqual(translate(locale, text), text, locale + ": " + text);
});

test("provider notices preserve dynamic values and privacy details", () => {
  const notice =
    "From when Scend opens until you stop, your mic and the screen in use stream to {provider}. API charges may apply.";
  assert.equal(
    translate("en", notice, { provider: "Google" }),
    "From when Scend opens until you stop, your mic and the screen in use stream to Google. API charges may apply.",
  );
  const ko = translate("ko", notice, { provider: "OpenRouter와 Google" });
  assert.match(ko, /중지할 때까지 마이크 음성과 사용 중인 화면/);
  assert.match(ko, /OpenRouter와 Google/);
  assert.match(ko, /API 요금/);
});

test("static localization updates text and ARIA, but not option values or scripts", () => {
  const label = { parentElement: { closest: () => null } };
  const script = { data: "Stop", parentElement: { closest: () => true } };
  const attrs = new Map([["value", "Settings"]]);
  const element = {
    hasAttribute: (name) => attrs.has(name),
    setAttribute: (name, value) => attrs.set(name, value),
    getAttribute: (name) => attrs.get(name),
  };
  const doc = {
    documentElement: {},
    body: {},
    createTreeWalker: () => {
      const nodes = [label, script];
      return { nextNode: () => nodes.shift() };
    },
    querySelectorAll: () => [element],
  };
  for (const [locale, settings, voice] of [
    ["ko", "설정", "음성 시작"],
    ["zh-Hans", "设置", "启动语音"],
    ["zh-Hant", "設定", "啟動語音"],
  ]) {
    label.data = "  Settings\n";
    attrs.set("aria-label", "Start voice");
    attrs.set("title", "Settings");
    attrs.set("placeholder", "Settings");
    translateDocument(doc, locale);
    assert.equal(doc.documentElement.lang, locale);
    assert.equal(label.data, settings);
    assert.equal(script.data, "Stop");
    assert.equal(attrs.get("aria-label"), voice);
    assert.equal(attrs.get("title"), settings);
    assert.equal(attrs.get("placeholder"), settings);
    assert.equal(attrs.get("value"), "Settings");
  }
});

test("launch-at-login preferences are localized without changing the English copy", () => {
  const html = require("node:fs").readFileSync(
    require.resolve("../app/desktop.html"),
    "utf8",
  );
  const labels = [
    /for="startAtLogin"[^>]*>\s*<span class="text"\s*>\s*<b>([^<]+)</,
    /<small class="tip" id="loginHint"\s*>([^<]+)</,
    /<small id="loginUnavailable" hidden\s*>([^<]+)</,
  ].map((pattern) => html.match(pattern)[1].trim().replace(/\s+/g, " "));
  const expected = {
    en: [
      "Open at login",
      "Waits in the tray. Mic and screen stay off.",
      "Only in the installed app.",
    ],
    ko: [
      "로그인할 때 열기",
      "트레이에서 대기합니다. 마이크와 화면은 꺼져 있습니다.",
      "설치된 앱에서만 가능합니다.",
    ],
    "zh-Hans": [
      "登录时打开",
      "在托盘中待命。麦克风和屏幕保持关闭。",
      "仅适用于已安装的应用。",
    ],
    "zh-Hant": [
      "登入時開啟",
      "在系統匣中待命。麥克風和螢幕保持關閉。",
      "僅適用於已安裝的應用程式。",
    ],
  };
  for (const [locale, copy] of Object.entries(expected))
    assert.deepEqual(
      labels.map((label) => translate(locale, label)),
      copy,
      locale,
    );
});
