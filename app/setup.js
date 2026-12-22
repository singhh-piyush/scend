const descriptions = {
  chatgpt:
    "Uses your Codex sign-in and ChatGPT plan limits. Screenshots and voice clips go to ChatGPT when needed.",
  api: "Billed by OpenAI, apart from ChatGPT. While listening, OpenAI gets your audio and some screenshots.",
  gemini:
    "While listening, Google gets your mic and the screen in use, up to 1 frame a second, even in silence. On the free tier, Google may use this data to improve its products.",
  routerlive:
    "While listening, OpenRouter and Google get your mic and the screen in use, up to 1 frame a second, even in silence. Uses your OpenRouter credits. Realtime is in alpha.",
  vercel:
    "Gemini 4 Neon Fast uses Vercel’s pricier Fast tier. Vercel and the model provider get prompts and screenshots when needed. Voice uses local Whisper.",
  deepseek:
    "DeepSeek gets prompts and screenshots when needed. Thinking is off for faster clicks. Voice uses local Whisper.",
  custom:
    "Needs a model with images and tool calls. Your server gets prompts and screenshots when needed. Mic audio stays here with Whisper.",
  openrouter:
    "Billed to your OpenRouter account. Prompts, screenshots and voice clips may go to other model providers.",
  trustedrouter:
    "TrustedRouter and the model provider receive prompts and screenshots on demand. Voice uses local Whisper.",
  ollama:
    "Choose a local vision model and turn off Ollama cloud features. Voice uses local Whisper.",
  studio:
    "Load a vision model in MonstarX Studio, then refresh. Voice uses local Whisper. No API key needed.",
  minicpm:
    "While listening, MiniCPM gets your mic and a screenshot every second, even in silence. It writes temporary files on this computer. It only answers; type built-in commands to act.",
};
const localProviders = ["studio", "minicpm", "ollama"];
let localSpeech = false;
let prefs,
  page,
  generation = 0,
  choices = [],
  remove = false,
  first = false,
  checking = false,
  pendingProviderLoad = false;
// True while Scend downloads Whisper (refreshWhisperGet).
let whisperGetting = false;
let phononGetting = false;
const tested = new Set();
const selected = () => $("provider").value;
const modelId = () =>
  $("model").hidden ? $("modelList").value : $("model").value.trim();
const chatWhisper = () => selected() === "chatgpt" && $("localVoice").checked;
const gatewayProviders = ["trustedrouter", "vercel", "deepseek", "custom"];
const routerWhisper = () =>
  selected() === "openrouter" &&
  choices.some((m) => m.id === modelId() && !m.audio);
const usesWhisper = () =>
  routerWhisper() ||
  chatWhisper() ||
  ["studio", "ollama", ...gatewayProviders].includes(selected());
const languageEntry = () =>
  prefs.languages.find(({ id }) => id === $("language").value);
const speechBlocked = () => usesWhisper() && languageEntry()?.whisper === false;
const canSpeak = () =>
  !speechBlocked() &&
  (chatWhisper() || routerWhisper()
    ? localSpeech && choices.some((m) => m.id === modelId())
    : choices.some((m) => m.id === modelId() && m.audio) ||
      selected() === "api" ||
      (["ollama", ...gatewayProviders].includes(selected()) && localSpeech));

let languageNames;
function loadLanguages() {
  languageNames = uiLanguage.startsWith("zh-")
    ? new Intl.DisplayNames(uiLanguage, { type: "language", fallback: "none" })
    : null;
  $("language").replaceChildren(
    new Option(tr("Automatic · Match my request"), "auto"),
    ...prefs.languages.map(({ id, label, native }) => {
      const name = languageNames?.of(id) || label;
      const text = !native || name === native ? name : name + " · " + native;
      return new Option(text, id);
    }),
  );
  $("language").value = prefs.language;
}

function updateLanguage() {
  const entry = languageEntry();
  $("languageHint").hidden = !entry && !usesWhisper();
  $("languageHint").parentElement.classList.toggle("keep", speechBlocked());
  $("languageHint").textContent =
    selected() === "minicpm"
      ? tr("MiniCPM detects speech itself. This sets built-in commands.")
      : speechBlocked()
        ? tr(
            prefs.whisperModel === "parakeet"
              ? "Parakeet doesn’t know {language}. Choose a Whisper model under Voice."
              : "Text only. Whisper can’t transcribe {language}.",
            {
              language: languageNames?.of(entry.id) || entry.label,
            },
          )
        : usesWhisper() && !prefs.whisperModel
          ? tr(
              "Needs a multilingual Whisper model. base.en understands English only.",
            )
          : tr("For commands and replies. Voice depends on the model.");
  const examples = $("languageExamples");
  examples.hidden = !entry?.examples;
  examples.replaceChildren();
  if (entry?.examples) {
    examples.append(tr("Try "));
    for (const text of entry.examples.slice(0, 2)) {
      const example = document.createElement("bdi");
      example.lang = entry.id;
      example.textContent = "“" + text + "”";
      if (examples.childElementCount) examples.append(tr(" or "));
      examples.append(example);
    }
  }
}
const message = (e) =>
  e.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
function warning(text = "") {
  $("setupError").hidden = !text;
  $("setupError").textContent = text;
  if (text) $("setupError").scrollIntoView({ block: "nearest" });
}
function buttons() {
  $("save").disabled =
    checking ||
    (!pendingProviderLoad &&
      !choices.length &&
      [
        "chatgpt",
        "openrouter",
        "trustedrouter",
        "vercel",
        "deepseek",
        "studio",
        "minicpm",
      ].includes(selected()));
  $("secondary").disabled = checking;
  $("secondary").hidden = !prefs?.configured;
  $("settingsActions").hidden =
    setupActive() ||
    !["Model", "Find"].includes(page) ||
    !staged() ||
    (page === "Find" && !prefs.configured && !$("key").value.trim());
  if (setupActive()) {
    setupButtons();
    if (setupAt === 1) setupMode();
  }
}
// Settings sections, by tab name.
const pages = {
  Model: "connectionPage",
  Voice: "voicePage",
  Access: "permissionPage",
  Appearance: "appearancePage",
  Instructions: "instructionsPage",
  Advanced: "optionsPage",
};
let lastPage = "Model";
function tabs(name) {
  if (page !== name) saveText();
  // Leaving Model drops a connection that was picked but not used, so
  // looking around never changes where requests go.
  if (page === "Model" && !["Model", "Guide"].includes(name)) dropStaged();
  page = name;
  const finding = name === "Find";
  if (!finding && name !== "Guide") lastPage = name;
  $("guidePage").hidden = name !== "Guide";
  $("findBar").hidden = !finding;
  $("sections").classList.toggle("finding", finding);
  for (const [tab, id] of Object.entries(pages))
    $(id).hidden = !finding && name !== tab;
  here("tab" + (name === "Guide" ? "Model" : name));
  $("sections").scrollTop = 0;
  warning();
  buttons();
  if (finding || page === "Access")
    refreshPermissions().catch((e) => warning(tr(message(e))));
  // Model and Voice both follow the provider, so load it before either.
  if (pendingProviderLoad && (finding || ["Model", "Voice"].includes(page))) {
    pendingProviderLoad = false;
    loadProvider(false, first).catch((e) => warning(tr(message(e))));
  }
  if (finding) {
    find();
    $("findText").focus();
  } else countMore();
}
// From the sidebar or Home. Home reads the saved settings again.
async function goTo(name) {
  try {
    if ($("settings").hidden) await openSettings(null, false, name);
    else tabs(name);
  } catch (e) {
    fail(e);
  }
}
for (const tab of [...Object.keys(pages), "Find"])
  $("tab" + tab).onclick = () => goTo(tab);
for (const id of ["navStudio", "studio", "inputHelp"])
  $(id).onclick = () => scend.invoke("studio").catch(fail);

// A hint waits behind its row's name. Hints about what is shared or risked
// have no .tip and always show.
for (const tip of document.querySelectorAll("#sections .tip")) {
  const text = tip.closest(".text");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "name";
  button.setAttribute("aria-expanded", "false");
  text.querySelector("b").before(button);
  button.append(text.querySelector("b"));
  button.insertAdjacentHTML(
    "beforeend",
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8v.2"/></svg>',
  );
  button.onclick = () =>
    button.setAttribute("aria-expanded", String(text.classList.toggle("open")));
}
const settingRows = [
  ...document.querySelectorAll(
    "#sections .card :is(.row, .permission, .field, .fold)",
  ),
];
function countMore() {
  for (const more of document.querySelectorAll(".more")) {
    const count = settingRows.filter(
      (row) =>
        more.contains(row) &&
        !row.hidden &&
        !row.parentElement.closest(".more [hidden]"),
    ).length;
    more.hidden = !count;
    more.querySelector(".count").textContent = String(count);
  }
}
// Find shows the real rows, so a setting can be changed right there.
let opened = [];
function find() {
  const query = $("findText").value.trim().toLocaleLowerCase();
  for (const row of settingRows) {
    const text = (
      row.querySelector(".text, label, summary") || row
    ).textContent.toLocaleLowerCase();
    const hit = !!query && !row.closest("[hidden]") && text.includes(query);
    row.classList.toggle("hit", hit);
    row.classList.toggle("miss", !hit);
  }
  for (const more of document.querySelectorAll(".more")) more.open = true;
  $("findNone").hidden =
    !query || settingRows.some((row) => row.classList.contains("hit"));
}
$("findText").oninput = find;
// A problem with the connection: show it where it can be fixed.
function toConnection() {
  if (setupActive()) setupStep(0);
  else tabs("Model");
}
function capabilities() {
  const tiers =
    selected() === "chatgpt" && choices.find((m) => m.id === modelId())?.tiers;
  $("speedOptions").hidden = !tiers?.length;
  $("speed").replaceChildren(
    new Option(tr("Use Codex settings"), ""),
    ...(tiers || []).map((t) => new Option(t.name, t.id)),
  );
  if (tiers && tiers.some((t) => t.id === prefs.speed))
    $("speed").value = prefs.speed;
  showReasoning();
  refreshVoice();
}
// Only the levels this model takes. A custom gateway can't say, so it gets all.
const reasoningNames = {
  none: "Off",
  low: "Low",
  medium: "Medium",
  high: "High",
};
function showReasoning() {
  const id = selected();
  const levels =
    id === "custom"
      ? Object.keys(reasoningNames)
      : ["chatgpt", "openrouter"].includes(id)
        ? choices.find((m) => m.id === modelId())?.levels || []
        : [];
  $("reasoningRow").hidden = !levels.length;
  $("reasoning").replaceChildren(
    new Option(tr("Automatic"), ""),
    ...levels.map((level) => new Option(tr(reasoningNames[level]), level)),
  );
  const saved = prefs.reasoning[id + ":" + modelId()];
  $("reasoning").value = levels.includes(saved) ? saved : "";
  countMore();
}
let customRoot = "";
function updateCustomRoot() {
  const cred = prefs.credentials.custom;
  let root = "";
  let hint;
  try {
    root = normalizeBaseUrl($("baseUrl").value);
  } catch (error) {
    if ($("baseUrl").value.trim()) hint = tr(error.message);
  }
  // Never carry a freshly typed key across a change of destination either.
  if (customRoot !== root) $("key").value = "";
  customRoot = root;
  const changed = !!prefs.customBaseUrl && root !== prefs.customBaseUrl;
  const fromEnv = !!root && root === cred.envBaseUrl;
  const saved = cred.saved && !changed && !remove;
  if (changed && root)
    hint = tr(
      "A new URL removes the old key and turns off “Listen when Scend opens”.",
    );
  $("baseHint").textContent =
    hint ||
    tr("Use HTTPS or a local server. Scend adds {path}.", {
      path: chatCompletionsPath(root),
    });
  $("key").disabled = !root || fromEnv;
  $("key").placeholder = fromEnv
    ? tr("Using {variable}", { variable: "SCEND_CUSTOM_API_KEY" })
    : saved
      ? tr("Saved in your key store")
      : remove
        ? tr("Removed when you use this connection")
        : tr("Leave blank if no key is required");
  $("remove").hidden = !saved || fromEnv;
  $("autoListen").disabled = changed;
  buttons();
  if (changed) $("autoListen").checked = false;
}
$("baseUrl").oninput = () => {
  warning();
  updateCustomRoot();
  refreshVoice();
};
function refreshVoice() {
  updateLanguage();
  refreshWhisperGet();
  const live = prefs.liveModels[selected()] || selected() === "minicpm";
  $("modelPath").textContent = !modelId()
    ? ""
    : selected() === "minicpm"
      ? tr("Live screen · Read-only answers")
      : live
        ? tr("Live microphone and screen")
        : selected() === "api"
          ? tr("Live microphone · Screen snapshots")
          : usesWhisper()
            ? tr("Local Whisper · Screen snapshots")
            : canSpeak()
              ? tr("Voice clips · Screen snapshots")
              : selected() === "chatgpt"
                ? tr("Choose a voice input model or turn on local Whisper.")
                : tr("Text + screen");
  $("capability").textContent = live
    ? tr("Live audio + video")
    : canSpeak()
      ? tr("Voice + screen")
      : tr("Text + screen");
  $("voiceOptions").hidden = !canSpeak();
  // MiniCPM hears everything and decides by itself.
  $("hearingOptions").hidden = selected() === "minicpm";
  $("holdRow").hidden = !prefs.canHoldToTalk || selected() === "minicpm";
  $("holdLabel").textContent = tr("Hold {shortcut} to talk", {
    shortcut: prefs.shortcut,
  });
  // Streaming to a provider is said up front.
  $("voiceNote").parentElement.classList.toggle(
    "keep",
    !!live || selected() === "api",
  );
  $("micDetail").textContent = canSpeak()
    ? tr("For voice. Not needed to type.")
    : tr("To talk, choose a voice model or turn on local Whisper.");
  $("voiceNote").textContent = $("autoListen").disabled
    ? tr("Use the new URL first.")
    : selected() === "minicpm"
      ? tr(
          "Streams your mic and screen to the local MiniCPM server when Scend opens.",
        )
      : usesWhisper()
        ? tr(
            "Turns on the mic when Scend opens. Whisper transcribes here; the model gets text and screenshots when needed.",
          )
        : live
          ? tr(
              "From when Scend opens until you stop, your mic and the screen in use stream to {provider}. API charges may apply.",
              {
                provider:
                  selected() === "gemini"
                    ? "Google"
                    : tr("OpenRouter and Google"),
              },
            )
          : selected() === "api"
            ? tr("Streams your mic to OpenAI when Scend opens.")
            : tr(
                "Turns on the mic when Scend opens. Voice commands and screenshots go to {provider}.",
                { provider: names[selected()] },
              );
  buttons();
  countMore();
}
let expandedModels = false;
let allowCustom = false;
// Curate only IDs returned by the connected provider. Never replace a
// compatible saved model or infer a model's audio support from its name.
function shortlist(list, saved) {
  if (list.length <= 6) return list;
  const index = new Map(list.map((m) => [m.id, m]));
  const vendors = new Map();
  for (const { id } of list) {
    const vendor = id.split("/")[0];
    if (!vendors.has(vendor)) vendors.set(vendor, id);
  }
  const ids = new Set([
    saved,
    prefs.defaults[selected()],
    list.find((m) => m.preferred)?.id,
    list.find((m) => m.audio)?.id,
    // Give each vendor in the compatible catalog a slot before filling
    // with more variants. Respect the provider's ranking and saved choice.
    ...vendors.values(),
    ...index.keys(),
  ]);
  return [...ids]
    .filter((id) => index.has(id))
    .slice(0, 6)
    .map((id) => index.get(id));
}
function populate(list, custom = false, saved = prefs.models[selected()]) {
  choices = list;
  allowCustom = custom;
  const more = $("moreModels");
  more.hidden = list.length <= 6;
  more.textContent = expandedModels
    ? tr("Suggested models")
    : tr("All compatible ({count})", { count: list.length });
  more.setAttribute("aria-expanded", String(expandedModels));
  const visible = expandedModels ? list : shortlist(list, saved);
  const menu = $("modelList");
  const manual = selected() === "custom";
  $("modelLabel").htmlFor = manual ? "model" : "modelList";
  menu.replaceChildren(
    ...visible.map(
      (m) =>
        new Option(
          m.id +
            (m.audio && (selected() === "openrouter" || !usesWhisper())
              ? tr(" · Voice input")
              : ""),
          m.id,
        ),
    ),
  );
  if (custom) menu.add(new Option(tr("Custom model…"), "custom"));
  menu.hidden = manual;
  if (list.some((m) => m.id === saved)) menu.value = saved;
  else if (
    custom &&
    saved &&
    (selected() !== "ollama" || !list.length || saved !== prefs.models.ollama)
  )
    menu.value = "custom";
  if (saved && list.length && menu.value !== saved && menu.value !== "custom")
    $("autoListen").checked = false;
  $("model").value = saved || "";
  $("model").hidden = !manual && menu.value !== "custom";
  capabilities();
}
$("moreModels").onclick = () => {
  const picked = modelId(),
    speed = $("speed").value;
  expandedModels = !expandedModels;
  populate(choices, allowCustom, picked);
  if ([...$("speed").options].some((o) => o.value === speed))
    $("speed").value = speed;
  $("modelList").focus();
};
$("modelList").onchange = () => {
  $("model").hidden = $("modelList").value !== "custom";
  if (!$("model").hidden) $("model").focus();
  capabilities();
  if (selected() === "openrouter") {
    $("autoListen").checked = false;
    return checkModelSpeech().then(saveModel);
  }
  return saveModel();
};
$("model").oninput = capabilities;
$("speed").onchange = () => saveConnection();
$("autoListen").onchange = () => saveConnection();
$("language").onchange = () => {
  refreshVoice();
  return saveConnection();
};
let speechCheck = 0;
async function checkModelSpeech() {
  const ticket = ++speechCheck;
  const providerTicket = generation;
  localSpeech = false;
  $("localPanel").hidden = !usesWhisper();
  $("notice").textContent = chatWhisper()
    ? tr("Audio stays on this computer. ChatGPT plan limits apply.")
    : routerWhisper()
      ? tr(
          "OpenRouter and the model provider receive text and screenshots on demand. Voice uses local Whisper.",
        )
      : tr(descriptions[selected()]);
  refreshVoice();
  if (!usesWhisper()) return;
  $("localState").dataset.state = "";
  $("localState").textContent = tr("Checking local Whisper…");
  const result = await scend
    .invoke("gatewayModels", selected())
    .catch(() => ({ speech: false }));
  if (ticket !== speechCheck || providerTicket !== generation) return;
  localSpeech = result.speech;
  $("localState").dataset.state = localSpeech ? "ready" : "";
  $("localState").textContent = localSpeech
    ? speechReady()
    : tr("Text only · Start Whisper to use voice");
  refreshVoice();
}
$("localVoice").onchange = () => {
  $("autoListen").checked = false;
  return checkModelSpeech().then(() => saveConnection());
};
// Phonon, the natural voice. Settings offers the download until it is here,
// then the voice moves to its own row. Setup keeps one row for both.
function refreshPhonon(chosen, unused) {
  const installed = !!prefs.phonon?.installed;
  const setup = setupActive();
  $("phononVoiceRow").hidden = !chosen || setup;
  $("phononGet").hidden = !prefs.phonon || unused || (installed && !setup);
  $("phononDownload").hidden = installed;
  for (const id of ["phononVoice", "phononPick"]) {
    const kept = $(id).value;
    $(id).replaceChildren(
      ...(prefs.phonon?.voices || []).map(
        (v) => new Option(v.name + " · " + tr(v.kind), v.id),
      ),
    );
    $(id).value = installed ? prefs.phononVoice : kept || prefs.phononVoice;
  }
  if (!phononGetting)
    $("phononGetState").textContent = installed
      ? tr("Ready. Reads English replies on this computer.")
      : tr(
          "Reads English replies on this computer. {size} MB from Hugging Face.",
          { size: prefs.phonon?.size },
        );
}
function phononProgress(percent) {
  if (phononGetting)
    $("phononGetState").textContent = tr("Downloading… {percent}%", {
      percent,
    });
}
$("phononDownload").onclick = async () => {
  if (phononGetting) return;
  phononGetting = true;
  $("phononDownload").disabled = $("phononPick").disabled = true;
  phononProgress(0);
  const provider = selected(),
    voice = $("phononPick").value;
  let problem = "";
  try {
    await scend.invoke("phononInstall", provider, voice);
    prefs.phonon.installed = true;
    prefs.phononVoice = voice;
    prefs.readers = { ...prefs.readers, [provider]: "phonon" };
  } catch (e) {
    problem = tr(message(e));
  } finally {
    phononGetting = false;
    $("phononDownload").disabled = $("phononPick").disabled = false;
  }
  updateReplyVoices();
  if (problem) $("phononGetState").textContent = problem;
};
$("phononPick").onchange = async () => {
  if (!prefs.phonon?.installed) return;
  try {
    await scend.invoke("driverSetting", "phononVoice", $("phononPick").value);
    prefs.phononVoice = $("phononPick").value;
  } catch (e) {
    fail(e);
  }
  updateReplyVoices();
};
function updateReplyVoices() {
  const id = selected();
  const live = ["api", "gemini", "routerlive"].includes(id);
  const enabled = $("speakReplies").checked;
  $("replyOptions").hidden = !!prefs.wayland;
  $("readerRow").hidden = live || !enabled;
  const engine =
    prefs.readers?.[id] || (prefs.phonon?.installed ? "phonon" : "system");
  $("reader").value = engine;
  const target = live
    ? id
    : ["system", "phonon"].includes(engine)
      ? engine
      : engine.startsWith("gemini-")
        ? "gemini"
        : "api";
  $("systemVoiceRow").hidden = target !== "system" || !enabled;
  refreshPhonon(target === "phonon" && enabled, live || !enabled);
  const voices =
    globalThis.speechSynthesis?.getVoices().filter((v) => v.localService) || [];
  $("systemVoice").replaceChildren(
    new Option(tr("Automatic · Match language"), ""),
    ...voices.map((v) => new Option(v.name + " · " + v.lang, v.voiceURI)),
  );
  $("systemVoice").value = voices.some((v) => v.voiceURI === prefs.systemVoice)
    ? prefs.systemVoice
    : "";
  const connected = (name) =>
    prefs.credentials?.[name]?.saved || prefs.credentials?.[name]?.env;
  for (const opt of Array.from($("reader").options || [])) {
    if (opt.value === "phonon") opt.disabled = !prefs.phonon?.installed;
    else if (opt.value !== "system")
      opt.disabled = !connected(
        opt.value.startsWith("gemini-") ? "gemini" : "api",
      );
  }
  for (const [provider, choices] of Object.entries(prefs.replyVoices || {})) {
    const key = provider + "Voice";
    $(key + "Row").hidden = target !== provider || !enabled;
    if (provider !== target) continue;
    $(key).replaceChildren(
      ...choices.map(
        (name) =>
          new Option(
            name
              ? name[0].toUpperCase() + name.slice(1)
              : live
                ? "Provider default"
                : "Kore (default)",
            name,
          ),
      ),
    );
    $(key).value = prefs[key];
    $(key).disabled = !$("speakReplies").checked;
  }
  // Where the words go always shows. Reading aloud on this computer is a hint.
  const here = target === "system";
  $("replyHint").hidden =
    !enabled || target === "phonon" || (here && !!voices.length);
  $("replyHint").textContent = !live
    ? here
      ? tr(
          "No voices found on this computer. Install a system voice, or pick another reply voice.",
        )
      : tr(
          "Sends final reply text to {provider} for AI speech. API charges may apply. No microphone or screenshot is sent to this reader.",
          { provider: target === "api" ? "OpenAI" : "Google" },
        )
    : id === "routerlive"
      ? tr(
          "OpenRouter Live uses the provider’s default voice. Audio charges may apply.",
        )
      : tr(
          "Plays speech from your Live model. Audio charges may apply. Built-in commands stay silent.",
        );
  $("readerHint").textContent = tr(
    "Reads answers on this computer. For cloud voices, first save a Gemini or OpenAI API key in Model.",
  );
}
globalThis.speechSynthesis?.addEventListener?.("voiceschanged", () => {
  if (prefs && !$("settings").hidden) updateReplyVoices();
});
let memoryProvider;
function loadMemory(id) {
  if (memoryProvider === id) return;
  memoryProvider = id;
  $("memory").value = prefs.memories?.[id] || "";
  $("remember").checked = !!$("memory").value;
  $("memoryField").hidden = !$("remember").checked;
}
$("remember").onchange = () => {
  $("memoryField").hidden = !$("remember").checked;
  if ($("remember").checked) $("memory").focus();
  return saveText();
};
async function loadProvider(login = false, detect = false, refresh = false) {
  if (!refresh) expandedModels = false;
  const ticket = ++generation;
  $("chooseSetup").disabled = login;
  const id = selected();
  $("remember").closest("label").hidden = false;
  for (const option of handsOffOptions())
    option.disabled = prefs.platform === "linux";
  loadMemory(id);
  updateReplyVoices();
  const cred = prefs.credentials[id];
  // Switching providers must never opt someone into sharing their screen on launch.
  if (!refresh)
    $("autoListen").checked =
      prefs.provider === id &&
      prefs.autoListen &&
      (id !== "chatgpt" || chatWhisper() === !!prefs.localVoice);
  $("controlOptions").hidden = id === "minicpm" || prefs.hypr || prefs.gnome;
  // Local models keep their own short loop.
  showLimits(id);
  if (!refresh)
    $("shareControls").checked = prefs.provider === id && !!prefs.shareControls;
  $("getKey").hidden = !cred || !!cred.env || id === "custom";
  if (!refresh) {
    remove = false;
    $("key").value = "";
    $("autoListen").disabled = false;
    if (id === "custom") {
      $("baseUrl").value = prefs.customBaseUrl || cred.envBaseUrl;
      updateCustomRoot();
    }
  }
  warning();
  $("customBase").hidden = id !== "custom";
  $("api").hidden = !cred;
  $("plan").hidden = id !== "chatgpt";
  $("chatVoice").hidden = id !== "chatgpt";
  $("localPanel").hidden = !localProviders.includes(id) && !usesWhisper();
  $(localProviders.includes(id) ? "serviceSlot" : "whisperSlot").append(
    $("localPanel"),
  );
  localSpeech = false;
  $("notice").textContent = tr(descriptions[id]);
  $("fallback").hidden = true;
  $("codexGuide").hidden = true;
  $("login").hidden = true;
  $("account").textContent = login
    ? tr("Finish signing in in your browser…")
    : tr("Checking ChatGPT…");
  if (cred)
    $("keyLabel").textContent =
      id === "custom"
        ? tr("API key (optional)")
        : tr("{provider} API key", { provider: names[id] });
  if (cred && id !== "custom" && !refresh) {
    $("key").disabled = !!cred.env;
    $("key").placeholder = cred.env
      ? tr("Using {variable}", { variable: cred.env })
      : cred.saved
        ? tr("Saved in your key store")
        : id === "vercel"
          ? tr("Paste your AI Gateway key")
          : id === "gemini"
            ? tr("Paste your Google AI Studio key")
            : id === "openrouter" || id === "routerlive"
              ? "sk-or-…"
              : id === "trustedrouter"
                ? "sk-tr-v1-…"
                : "sk-…";
    $("remove").hidden = !cred.saved || !!cred.env;
  }
  if (prefs.liveModels[id]) {
    populate(prefs.liveModels[id].map((id) => ({ id, audio: true })));
    return;
  }
  if (id === "api") {
    populate(
      [
        { id: "gpt-realtime-2.1", audio: true },
        { id: "gpt-realtime-2.1-mini", audio: true },
        { id: "gpt-realtime", audio: true },
      ],
      true,
    );
    return;
  }
  if (gatewayProviders.includes(id)) {
    $("localState").dataset.state = "";
    $("localState").textContent = tr("Checking local Whisper…");
    // A refresh keeps the menu, so an overlapping refresh still sees the pick.
    if (!refresh) {
      populate([]);
      if (id !== "custom")
        $("modelList").replaceChildren(
          new Option(tr("Loading vision models…"), ""),
        );
    }
    const result = await scend.invoke("gatewayModels", id);
    if (ticket !== generation) return;
    localSpeech = result.speech;
    $("localState").dataset.state = localSpeech ? "ready" : "";
    $("localState").textContent = localSpeech
      ? speechReady()
      : tr("Text only · Start Whisper to use voice");
    if (id === "custom") {
      refreshVoice();
      return;
    }
    // DeepSeek lists models only with a key, so a new user sees the default.
    const listed = id !== "deepseek" || cred.saved || cred.env;
    if (!result.models.length && listed) {
      warning(
        id === "deepseek"
          ? tr("Couldn’t load DeepSeek models. Check your key or refresh.")
          : id === "trustedrouter"
            ? tr(
                "Couldn’t load the TrustedRouter catalog. Check the model ID or refresh.",
              )
            : tr(
                "Couldn’t load the gateway catalog. Check the model ID or refresh.",
              ),
      );
    }
    // Read the pick after loading so edits made during Refresh survive.
    const picked = refresh && modelId();
    populate(
      result.models.length ? result.models : [{ id: prefs.models[id] }],
      true,
      picked || undefined,
    );
    return;
  }
  if (localProviders.includes(id)) {
    $("localState").dataset.state = "";
    $("localState").textContent = tr("Checking local services…");
    const keepModel = refresh && id === "ollama";
    if (!keepModel) {
      populate([]);
      $("modelList").replaceChildren(new Option(tr("Looking for models…"), ""));
    }
    const result = await scend.invoke("localModels", id);
    if (ticket !== generation) return;
    localSpeech = result.speech;
    const mini = id === "minicpm";
    const models =
      mini && !result.error ? [prefs.models.minicpm] : result.models;
    $("localState").dataset.state =
      !result.error && (mini || result.speech) ? "ready" : "";
    $("localState").textContent =
      tr(result.error) ||
      (mini
        ? tr("Live server ready · On this computer")
        : result.speech
          ? speechReady()
          : tr("Text only · Start Whisper to use voice"));
    // Read the draft after discovery so edits made during Refresh survive.
    const picked = keepModel && modelId();
    populate(
      models.map((id) => ({ id, audio: mini || localSpeech })),
      id === "ollama",
      picked || undefined,
    );
    if (!models.length && id !== "ollama")
      $("modelList").replaceChildren(new Option(tr("No model connected"), ""));
    return;
  }
  populate([]);
  $("modelList").add(new Option(tr("Checking available models…"), ""));
  if (id === "chatgpt") checkModelSpeech();
  let list = [],
    reason = "";
  try {
    list =
      id === "chatgpt"
        ? await scend.invoke("account", login)
        : await scend.invoke("routerModels");
  } catch (e) {
    reason = tr(message(e));
  }
  if (ticket !== generation) return;
  if (id === "chatgpt") {
    $("chooseSetup").disabled = false;
    if (!list.length && detect) {
      $("provider").value = prefs.fallbackProvider;
      const loading = loadProvider();
      $("fallback").hidden = false;
      $("fallback").textContent = tr("Not signed in to ChatGPT.");
      await loading;
      return;
    }
    $("account").textContent = list.length
      ? tr("Connected to ChatGPT")
      : reason || tr("Sign in to load your models.");
    $("login").hidden = !!list.length;
    $("codexGuide").hidden = !!list.length || !reason;
    if (!list.length) {
      $("modelList").replaceChildren(new Option(tr("No available models"), ""));
      return;
    }
  }
  if (id === "openrouter" && !list.length) {
    list = [{ id: prefs.defaults.openrouter, audio: true }];
    warning(tr("Couldn’t load OpenRouter models. Showing the default."));
  }
  populate(list);
  if (id === "openrouter") await checkModelSpeech();
}
const speechReady = () =>
  tr(prefs.whisperModel === "parakeet" ? "Parakeet ready" : "Whisper ready");
// One-click speech recognition (Windows): shown while voice needs it and none
// answers on this computer, and later to change the model. A Whisper server
// the person runs themselves has no choice here.
const speechNotes = {
  base: "Smallest download. Misses the most words.",
  small: "Hears more than Base, but is the slowest.",
  parakeet:
    "Hears best and is the fastest. 25 European languages. Uses 1 GB of memory.",
};
const inUse = () =>
  localSpeech && $("whisperModel").value === prefs.whisperModel;
function whisperNote() {
  return inUse()
    ? tr("In use. Runs on this computer.")
    : tr(speechNotes[$("whisperModel").value]);
}
let whisperPicked = false;
$("whisperModel").onchange = () => {
  whisperPicked = true;
  refreshWhisperGet();
};
function refreshWhisperGet() {
  const own = prefs?.whisperModel;
  if (own && !whisperPicked) $("whisperModel").value = own;
  $("whisperGet").hidden = !(
    prefs?.whisperSupported &&
    usesWhisper() &&
    (own === "parakeet" || !speechBlocked()) &&
    (!localSpeech || (own && !setupActive()))
  );
  $("whisperDownload").hidden = inUse();
  if (!whisperGetting) $("whisperGetState").textContent = whisperNote();
}
function whisperProgress(percent) {
  if (whisperGetting)
    $("whisperGetState").textContent = tr("Downloading… {percent}%", {
      percent,
    });
}
$("whisperDownload").onclick = async () => {
  if (whisperGetting) return;
  whisperGetting = true;
  $("whisperDownload").disabled = $("whisperModel").disabled = true;
  whisperProgress(0);
  try {
    Object.assign(
      prefs,
      await scend.invoke("whisperInstall", $("whisperModel").value),
    );
    whisperGetting = whisperPicked = false;
    updateLanguage();
    prefs.whisperInstalled = true;
    if (!setupActive() || !skipped) await $("rescan").onclick();
  } catch (e) {
    whisperGetting = false;
    $("whisperGetState").textContent = tr(message(e));
    return;
  } finally {
    $("whisperDownload").disabled = $("whisperModel").disabled = false;
  }
  refreshWhisperGet();
  if (setupActive() && setupAt === 1) setupMode();
};
$("rescan").onclick = () =>
  chatWhisper() || routerWhisper()
    ? checkModelSpeech()
    : loadProvider(false, false, true);
$("localGuide").onclick = () =>
  scend
    .invoke(
      "localGuide",
      usesWhisper() && !localProviders.includes(selected()) ? "whisper" : "",
    )
    .catch((e) => warning(message(e)));
$("codexGuide").onclick = () =>
  scend.invoke("localGuide", "codex").catch((e) => warning(message(e)));
$("login").onclick = () => loadProvider(true);
$("getKey").onclick = () =>
  scend.invoke("getKey", selected()).catch((e) => warning(message(e)));
$("provider").onchange = () => {
  if (page === "Find") tabs("Model");
  return loadProvider();
};
$("key").oninput = () => buttons();
$("remove").onclick = () => {
  remove = true;
  $("key").value = "";
  $("key").placeholder = tr("Removed when you use this connection");
  $("remove").hidden = true;
  buttons();
};
function isReady(name, state) {
  return state === "ready" || (state === "test" && tested.has(name));
}
// What went wrong with each check, and the check that is running now.
const accessNames = ["input", "screen", "mic"];
const accessProblems = {};
let checkingNow = null;
async function refreshPermissions() {
  const before = prefs.permissions || {};
  const p = await scend.invoke("permissions");
  prefs.permissions = p;
  // Fixed in the system's own settings.
  for (const name of accessNames)
    if (
      p[name] === "ready" ||
      (before[name] === "settings" && p[name] !== before[name])
    )
      delete accessProblems[name];
  showAccess();
  buttons();
}
function accessState(name) {
  const state = prefs.permissions[name];
  if (checkingNow === name) return "checking";
  if (accessProblems[name]) return "problem";
  if (["settings", "restricted", "help"].includes(state)) return "attention";
  return isReady(name, state) ? "ready" : "unknown";
}
// Every check is always listed, with its result and its own button.
function showAccess() {
  const p = prefs.permissions;
  $("inputName").textContent = tr("Desktop control");
  $("inputDetail").textContent = [tr("Clicks and types for you."), tr(p.detail)]
    .filter(Boolean)
    .join(" ");
  $("screenDetail").textContent = tr(
    p.screenDetail || "See what’s on your screen.",
  );
  const states = accessNames.map(accessState);
  accessNames.forEach((name, i) => {
    const state = states[i];
    const mark = $(name + "State");
    if (mark.dataset.state !== state) {
      mark.dataset.state = state;
      mark.replaceChildren(icon(state === "attention" ? "problem" : state));
    }
    $(name + "Word").textContent = tr(
      {
        checking: "Checking…",
        problem: "Needs attention",
        attention: p[name] === "settings" ? "Turned off" : "Needs attention",
        ready: "Ready",
        unknown: "Not checked yet",
      }[state],
    );
    $(name + "Problem").textContent = accessProblems[name] || "";
    $(name + "Problem").hidden = !accessProblems[name];
    const button = $(name + "Perm");
    button.disabled =
      checking || p[name] === "ready" || p[name] === "restricted";
    button.textContent = tr(
      {
        settings: "Settings ↗",
        restricted: "Restricted",
        help: "Set up ↗",
        allow: "Allow ↗",
        ready: "Ready",
      }[p[name]] ||
        (tested.has(name) || accessProblems[name] ? "Test again" : "Test"),
    );
  });
  // Apps and tools shows whether the driver behind desktop control runs.
  $("inputHelp").hidden = !accessProblems.input || !!prefs.gnome;
  const count = (state) => states.filter((s) => s === state).length;
  const open = count("problem") + count("attention");
  const passed = !checking && count("ready") === states.length;
  $("accessRow").dataset.state = checking
    ? "checking"
    : count("problem")
      ? "problem"
      : open
        ? "attention"
        : passed
          ? "ready"
          : "unknown";
  $("accessRow").firstElementChild.replaceWith(
    icon(passed ? "ready" : "computer"),
  );
  $("permissionStatus").textContent = checking
    ? tr("Checking access…")
    : open
      ? tr("Needs attention: {count} of {total}", {
          count: open,
          total: states.length,
        })
      : count("ready") === states.length
        ? tr("Access is ready.")
        : count("ready")
          ? tr("{count} of {total} ready", {
              count: count("ready"),
              total: states.length,
            })
          : tr("Not checked yet");
}
// What to do about a failed check, in place of the system's own words where
// those don't help.
function accessAdvice(name, error) {
  if (name === "mic") {
    const known = {
      NotFoundError: "No microphone found. Plug one in, then test again.",
      NotReadableError:
        "Another app may be using the microphone. Close it, then test again.",
      NotAllowedError:
        prefs.platform === "win32" &&
        "Turn on the mic in Windows Settings, then come back.",
    }[error.name];
    if (known) return tr(known);
  }
  return [
    tr(message(error)),
    name === "input" &&
      !prefs.gnome &&
      tr("Restart Scend and test again. Apps and tools shows the connection."),
    name === "screen" && !prefs.gnome && tr("Restart Scend, then test again."),
  ]
    .filter(Boolean)
    .join(" ");
}
async function checkPermission(name) {
  if (prefs.permissions[name] === "help") {
    await scend.invoke("permissions", "help");
    return;
  }
  if (name === "mic" && prefs.permissions.mic === "settings") {
    await scend.invoke("permissions", "mic");
    return;
  }
  if (name === "input") {
    await scend.invoke("permissions", "input");
    // GNOME has no setting to read, so this opened a session and captured the
    // screen. One permission covers both. Don't ask twice.
    if (prefs.gnome) tested.add("input").add("screen");
    else if (prefs.permissions.input === "test") tested.add("input");
    return;
  }
  try {
    if (name === "screen") {
      await scend.invoke("testScreen");
      tested.add(name);
      if (prefs.gnome) tested.add("input");
      return;
    }
    const sample = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
      if (!sample.getAudioTracks().some((track) => track.readyState === "live"))
        throw Error("No microphone input is available.");
    } finally {
      sample.getTracks().forEach((t) => t.stop());
    }
    tested.add(name);
  } catch (e) {
    tested.delete(name);
    if (prefs.gnome && name === "screen") tested.delete("input");
    if (
      name === "mic" &&
      prefs.platform === "win32" &&
      e.name === "NotAllowedError"
    )
      await scend.invoke("permissions", name);
    throw e;
  }
}
async function checkAccess(names, recheck = false) {
  if (checking) return false;
  checking = true;
  buttons();
  warning();
  $("checkAll").disabled = true;
  for (const tab of Object.keys(pages)) $("tab" + tab).disabled = true;
  let failed;
  const checked = new Set();
  try {
    await refreshPermissions();
    for (const name of names) {
      if ($("settings").hidden) break;
      if (checked.has(name)) continue;
      const state = prefs.permissions[name];
      if (isReady(name, state) && !(recheck && state === "test")) continue;
      // Its row already says what to set up. Only its own button opens help.
      if (state === "help" && names.length > 1) continue;
      delete accessProblems[name];
      if (prefs.gnome && name !== "mic") {
        checked.add("input").add("screen");
        const other = name === "input" ? "screen" : "input";
        delete accessProblems[other];
        tested.delete(other);
      }
      if (state === "restricted") {
        accessProblems[name] = tr("Your system blocks this.");
        continue;
      }
      tested.delete(name);
      checkingNow = name;
      showAccess();
      try {
        await checkPermission(name);
      } catch (e) {
        accessProblems[name] = accessAdvice(name, e);
      }
    }
  } catch (e) {
    failed = e;
  } finally {
    checking = false;
    checkingNow = null;
    $("checkAll").disabled = false;
    for (const tab of Object.keys(pages)) $("tab" + tab).disabled = false;
    buttons();
    await refreshPermissions().catch((e) => (failed ||= e));
  }
  if (
    names.includes("mic") &&
    prefs.platform === "win32" &&
    prefs.permissions.mic === "settings"
  ) {
    accessProblems.mic = tr(
      "Turn on the mic in Windows Settings, then come back.",
    );
    showAccess();
  }
  if (failed) warning(tr(message(failed)));
  return (
    !failed && names.every((name) => isReady(name, prefs.permissions[name]))
  );
}
for (const name of accessNames) {
  $(name + "Perm").onclick = () => checkAccess([name], true);
}
$("checkAll").onclick = () => checkAccess(accessNames, true);
window.addEventListener("focus", () => {
  if (page === "Access" && !$("settings").hidden && !checking) {
    refreshPermissions().catch((e) => warning(tr(message(e))));
  }
});
navigator.mediaDevices?.addEventListener?.("devicechange", () => {
  tested.delete("mic");
  delete accessProblems.mic;
  if (page === "Access" && !$("settings").hidden && !checking)
    refreshPermissions().catch((e) => warning(tr(message(e))));
});
function closeSettings() {
  leaveSetup();
  saveText();
  generation++;
  pendingProviderLoad = false;
  $("settings").hidden = true;
  $("key").value = "";
  warning();
}
async function openSettings(saved, reconnect = false, initialPage = "Model") {
  prefs = saved || (await scend.invoke("settings"));
  tested.clear();
  for (const name of accessNames) delete accessProblems[name];
  // Setup that was closed part way resumes at its saved step.
  first = !prefs.onboarded || Number.isInteger(prefs.setupStep);
  view("settings");
  summaries();
  refreshActivity();
  $("shortcut").textContent = prefs.shortcut;
  $("startAtLogin").checked = !!prefs.startAtLogin;
  $("startAtLogin").disabled =
    !prefs.startAtLoginAvailable || !!prefs.startAtLoginError;
  $("loginUnavailable").hidden = !!prefs.startAtLoginAvailable;
  $("loginError").hidden = !prefs.startAtLoginError;
  $("loginError").textContent = prefs.startAtLoginError || "";
  $("windowsBar").hidden = prefs.platform !== "win32";
  for (const key of ["barInTaskbar", "captureBar"])
    $(key).checked = prefs[key] === true;
  $("showCursor").checked = prefs.showCursor;
  $("cursorOptions").hidden = !prefs.showCursor;
  $("speakReplies").checked = prefs.speakReplies;
  $("holdToTalk").checked = prefs.holdToTalk;
  $("voicePause").value = prefs.voicePause;
  $("micSensitivity").value = prefs.micSensitivity;
  $("cuaTheme").value = prefs.cuaTheme || "scend";
  showAccent();
  $("theme").value = prefs.theme || "dark";
  $("pointerMode").value = prefs.pointerMode;
  $("appVersion").textContent = "Scend " + prefs.version;
  $("updateRow").hidden = !prefs.packaged || prefs.windowsStore;
  if (prefs.windowsStore) {
    $("updateStatus").textContent = "Microsoft Store";
    $("githubMark")?.remove();
    $("startAtLogin").closest("label").hidden = true;
    $("loginHint").hidden = $("loginUnavailable").hidden = true;
  }
  $("automaticUpdates").checked = prefs.automaticUpdates;
  $("provider").value = prefs.provider;
  $("localVoice").checked = !!prefs.localVoice;
  loadLanguages();
  $("preferences").value = prefs.preferences;
  memoryProvider = null;
  loadMemory(selected());
  showOptions();
  for (const option of handsOffOptions()) {
    option.disabled = prefs.platform === "linux";
    if (option.disabled)
      option.textContent =
        tr("Autopilot") + " · " + tr("Not available on Linux yet");
  }
  if (prefs.platform === "linux")
    $("riskHint").textContent =
      tr("Reading the screen never asks.") +
      " " +
      handsOffOptions()
        .map((option) => option.textContent)
        .join(". ");
  $("autoListen").checked = prefs.autoListen;
  pendingProviderLoad = !["Model", "Voice", "Find"].includes(initialPage);
  if (pendingProviderLoad) {
    showLimits(selected());
    $("controlOptions").hidden =
      !prefs.configured ||
      selected() === "minicpm" ||
      prefs.hypr ||
      prefs.gnome;
    for (const option of handsOffOptions())
      option.disabled ||= !prefs.configured;
    $("remember").closest("label").hidden = !prefs.configured;
  }
  if (first && !reconnect) return beginSetup();
  tabs(initialPage);
  if (!pendingProviderLoad) await loadProvider(false, first || reconnect);
}
$("quit").onclick = () => scend.send("quit");

// Settings apply as they change. Saves run one at a time, each on top of
// what the one before it stored.
const optionControls = {
  slow: "checked",
  stepLimit: "value",
  autoSteps: "value",
  autoTokens: "value",
  contextWindow: "value",
  voiceApproval: "checked",
  questions: "value",
  reviewMode: "value",
  shareControls: "checked",
};
// Live connections work in one round, so the caps don't apply.
const oneRound = ["api", "gemini", "routerlive"];
function showLimits(id) {
  $("agentLimits").hidden = localProviders.includes(id);
  $("autoLimits").hidden =
    $("stepLimit").value !== "0" || oneRound.includes(id);
}
const numbers = ["stepLimit", "autoSteps", "autoTokens", "contextWindow"];
function showOptions() {
  for (const [key, field] of Object.entries(optionControls))
    $(key)[field] =
      field === "checked" ? !!prefs[key] : String(prefs[key] || 0);
  showLevel(prefs.reviewMode);
  showLimits(selected());
}
// The levels that act without asking put the risk mark on their row too.
const handsOffOptions = () =>
  [...$("reviewMode").options].filter((option) => option.value in levelHints);
function showLevel(level) {
  const auto = level in levelHints;
  $("autoHint").hidden = !auto;
  if (auto) $("autoHint").textContent = tr(levelHints[level]);
  $("reviewMode")
    .closest(".row")
    .querySelector(".icon")
    .replaceWith(icon(auto ? "risk" : "shield"));
}
let saving = Promise.resolve();
function queueSave(name, values) {
  return (saving = saving.then(async () => {
    try {
      const next = values();
      if (!next) return;
      prefs = await scend.invoke(name, next);
      // Approvals go back to asking when the model changes.
      if (next.reviewMode in levelHints && !(prefs.reviewMode in levelHints))
        warning(tr("Model changed. Approvals are back to risky actions."));
    } catch (error) {
      warning(tr(message(error)));
    }
    if (!setupActive()) showOptions();
    summaries();
    buttons();
  }));
}
function saveOption(changes) {
  return queueSave("saveOptions", () => ({
    slow: prefs.slow,
    stepLimit: prefs.stepLimit,
    autoSteps: prefs.autoSteps,
    autoTokens: prefs.autoTokens,
    contextWindow: prefs.contextWindow,
    preferences: prefs.preferences,
    voiceApproval: prefs.voiceApproval,
    questions: prefs.questions,
    reviewMode: prefs.reviewMode,
    shareControls: prefs.shareControls,
    memory: prefs.memories?.[prefs.provider] || "",
    ...changes,
  }));
}
for (const [key, field] of Object.entries(optionControls))
  $(key).onchange = () => {
    if (setupActive()) return;
    const value = $(key)[field];
    if (key === "reviewMode") showLevel(value);
    if (key === "stepLimit") showLimits(selected());
    return saveOption({
      [key]: numbers.includes(key) ? +value : value,
    });
  };
// It belongs to the model shown. One that isn't in use yet saves with it.
$("reasoning").onchange = () => {
  if (setupActive() || staged()) return;
  return saveOption({ reasoning: $("reasoning").value });
};
// Text saves when the person leaves the field, the section or the window.
function saveText() {
  if (!prefs || setupActive() || $("settings").hidden) return;
  const changes = {};
  if ($("preferences").value !== prefs.preferences)
    changes.preferences = $("preferences").value;
  if (prefs.configured && memoryProvider === prefs.provider) {
    const memory = $("remember").checked ? $("memory").value.trim() : "";
    if (memory !== (prefs.memories?.[prefs.provider] || ""))
      changes.memory = memory;
  }
  if (Object.keys(changes).length) return saveOption(changes);
}
$("preferences").onchange = $("memory").onchange = saveText;
window.addEventListener("blur", saveText);

// A new provider, key, address or typed model waits for one press, because
// it decides who receives screenshots. Everything else is already saved.
function stagedConnection() {
  const id = selected();
  return (
    !prefs.configured ||
    id !== prefs.provider ||
    remove ||
    !!$("key").value.trim() ||
    (id === "custom" && customRoot !== prefs.customBaseUrl)
  );
}
function staged() {
  return (
    stagedConnection() ||
    (!!modelId() && modelId() !== prefs.models[selected()])
  );
}
function dropStaged() {
  if (!prefs?.configured || setupActive() || !staged()) return;
  $("provider").value = prefs.provider;
  $("localVoice").checked = !!prefs.localVoice;
  loadProvider().catch((e) => warning(tr(message(e))));
}
// Voice, speed and language changes to the connection already in use.
function saveConnection(model = false) {
  if (setupActive() || pendingProviderLoad) return;
  if (model ? stagedConnection() : staged()) return;
  return queueSave("save", () =>
    formPrefs(
      $("autoListen").checked &&
        !speechBlocked() &&
        // Whisper may still be answering. Keep what was already on.
        (canSpeak() || (!model && prefs.autoListen)),
    ),
  );
}
// A model picked from the list. A typed ID waits for the button.
function saveModel() {
  if ($("model").hidden && modelId()) return saveConnection(true);
}

// Check the connection fields before saving. Shows the problem and returns
// true if something is missing.
function connectionProblem() {
  const id = selected();
  const cred = prefs.credentials[id];
  if (
    id !== "custom" &&
    cred &&
    !cred.env &&
    !cred.saved &&
    !$("key").value.trim()
  ) {
    toConnection();
    warning(
      tr("Enter your {provider} API key.", {
        provider: names[id],
      }),
    );
    $("key").focus();
    return true;
  }
  if (id === "custom") {
    updateCustomRoot();
    if (!customRoot) {
      toConnection();
      $("baseUrl").focus();
      warning(
        $("baseUrl").value.trim()
          ? $("baseHint").textContent
          : tr("Enter the API base URL."),
      );
      return true;
    }
  }
  if (!modelId()) {
    toConnection();
    warning(tr("Choose a model first."));
    return true;
  }
  return false;
}
// What Save sends. Setup decides automatic listening itself.
function formPrefs(autoListen) {
  const id = selected();
  const cred = prefs.credentials[id];
  return {
    provider: id,
    model: modelId(),
    baseUrl: id === "custom" ? customRoot : undefined,
    language: $("language").value,
    speed: $("speed").value,
    localVoice: chatWhisper(),
    key: cred ? $("key").value.trim() : "",
    remove,
    preferences: $("preferences").value,
    memory:
      memoryProvider === id && $("remember").checked ? $("memory").value : "",
    slow: $("slow").checked,
    stepLimit: Number($("stepLimit").value),
    autoSteps: Number($("autoSteps").value),
    autoTokens: Number($("autoTokens").value),
    contextWindow: Number($("contextWindow").value),
    reasoning: $("reasoningRow").hidden ? undefined : $("reasoning").value,
    reviewMode: $("reviewMode").value,
    voiceApproval: $("voiceApproval").checked,
    questions: $("questions").value,
    shareControls: !$("controlOptions").hidden && $("shareControls").checked,
    autoListen,
  };
}
async function save() {
  if (
    page === "Guide" ||
    pendingProviderLoad ||
    checking ||
    $("save").disabled ||
    connectionProblem()
  )
    return;
  try {
    $("save").disabled = true;
    const requested = $("reviewMode").value;
    prefs = await scend.invoke(
      "save",
      formPrefs(canSpeak() && $("autoListen").checked),
    );
    // The bar still holds a request that needed a model. Home launches it.
    if (sentForModel) home();
    else await openSettings(prefs);
    if (requested in levelHints && !(prefs.reviewMode in levelHints))
      fail(Error("Model changed. Approvals are back to risky actions."));
  } catch (error) {
    toConnection();
    warning(tr(message(error)));
  } finally {
    buttons();
  }
}
$("settings").onsubmit = (e) => {
  e.preventDefault();
  if (setupActive()) setupNext();
  else save();
};
$("secondary").onclick = () => {
  dropStaged();
  $("provider").focus();
};
$("checkUpdates").onclick = async () => {
  try {
    await scend.invoke("checkUpdates");
  } catch (e) {
    warning(message(e));
  }
};
for (const key of ["barInTaskbar", "captureBar"]) {
  const toggle = $(key);
  toggle.onchange = async () => {
    toggle.disabled = true;
    try {
      await scend.invoke("windowsBar", key, toggle.checked);
      prefs[key] = toggle.checked;
    } catch (e) {
      toggle.checked = prefs[key] === true;
      warning(message(e));
    } finally {
      toggle.disabled = false;
    }
  };
}
$("showCursor").onchange = async () => {
  const toggle = $("showCursor");
  toggle.disabled = true;
  try {
    await scend.invoke("showCursor", toggle.checked);
    prefs.showCursor = toggle.checked;
    $("cursorOptions").hidden = !toggle.checked;
  } catch (e) {
    toggle.checked = prefs.showCursor;
    warning(message(e));
  } finally {
    toggle.disabled = false;
  }
};
// The glow colour: a named one, none, or the person's own from the picker.
function showAccent() {
  const accent = prefs.cursorAccent;
  const named = [...$("accent").options].some((o) => o.value === accent);
  $("accent").value = named ? accent : "custom";
  $("accentColor").hidden = named;
  // The picker starts from the colour in use.
  const colour = named
    ? getComputedStyle(document.documentElement)
        .getPropertyValue("--cursor-" + accent)
        .match(/#[0-9a-f]{6}/i)?.[0]
    : accent;
  if (colour) $("accentColor").value = colour;
  $("accentRow").hidden = $("cuaTheme").value !== "scend";
}
async function saveAccent(value) {
  $("accent").disabled = $("accentColor").disabled = true;
  try {
    await scend.invoke("driverSetting", "cursorAccent", value);
    prefs.cursorAccent = value;
  } catch (e) {
    warning(message(e));
  } finally {
    $("accent").disabled = $("accentColor").disabled = false;
    showAccent();
  }
}
$("accent").onchange = () => {
  if ($("accent").value !== "custom") return saveAccent($("accent").value);
  $("accentColor").hidden = false;
  $("accentColor").focus();
};
$("accentColor").onchange = () => saveAccent($("accentColor").value);
$("pointerMode").onchange = async () => {
  const select = $("pointerMode");
  select.disabled = true;
  try {
    await scend.invoke("pointerMode", select.value);
    prefs.pointerMode = select.value;
  } catch (e) {
    select.value = prefs.pointerMode;
    warning(message(e));
  } finally {
    select.disabled = false;
  }
};
$("startAtLogin").onchange = async () => {
  const toggle = $("startAtLogin");
  toggle.disabled = true;
  try {
    toggle.checked = await scend.invoke("startAtLogin", toggle.checked);
    prefs.startAtLogin = toggle.checked;
  } catch (e) {
    toggle.checked = !toggle.checked;
    warning(message(e));
  } finally {
    toggle.disabled = false;
  }
};
$("automaticUpdates").onchange = async () => {
  const toggle = $("automaticUpdates");
  toggle.disabled = true;
  try {
    await scend.invoke("automaticUpdates", toggle.checked);
    prefs.automaticUpdates = toggle.checked;
  } catch (e) {
    toggle.checked = prefs.automaticUpdates;
    warning(message(e));
  } finally {
    toggle.disabled = false;
  }
};

for (const key of [
  "speakReplies",
  "holdToTalk",
  "voicePause",
  "micSensitivity",
  "cuaTheme",
  "theme",
  "geminiVoice",
  "apiVoice",
  "reader",
  "systemVoice",
  "phononVoice",
]) {
  const el = $(key);
  el.onchange = async () => {
    const field = el.type === "checkbox" ? "checked" : "value";
    el.disabled = true;
    try {
      if (key === "reader") {
        const provider = selected(),
          engine = el.value;
        await scend.invoke("driverSetting", key, { provider, engine });
        prefs.readers = { ...prefs.readers, [provider]: engine };
      } else {
        await scend.invoke("driverSetting", key, el[field]);
        prefs[key] = el[field];
      }
    } catch (e) {
      el[field] = prefs[key];
      fail(e);
    } finally {
      el.disabled = false;
      if (key === "cuaTheme") showAccent();
      else if (key !== "theme") updateReplyVoices();
    }
  };
}
