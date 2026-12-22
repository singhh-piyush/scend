// Model, voice, approvals and ready share the app window. The model
// editor stays in its original form so validation and credentials follow
// exactly the same path in setup and Settings.
const setupGroups = [
  {
    name: "Sign in (ChatGPT)",
    choices: [
      {
        id: "chatgpt",
        name: "ChatGPT",
        note: "Sign in with your ChatGPT plan",
      },
    ],
  },
  {
    name: "Cloud",
    choices: [
      { id: "deepseek", name: "DeepSeek" },
      { id: "gemini", name: "Gemini Live", note: "Live voice and screen" },
      {
        id: "routerlive",
        name: "Gemini Live · OpenRouter",
        note: "Live voice and screen",
      },
      { id: "api", name: "OpenAI Realtime", note: "Live voice" },
      {
        id: "custom",
        name: "OpenAI-compatible API",
        note: "Your own server or gateway",
      },
      { id: "openrouter", name: "OpenRouter" },
      { id: "trustedrouter", name: "TrustedRouter" },
      { id: "vercel", name: "Vercel AI Gateway" },
    ],
  },
  {
    name: "Local",
    choices: [
      { id: "minicpm", name: "MiniCPM Live", note: "Experimental" },
      { id: "studio", name: "MonstarX Studio" },
      { id: "ollama", name: "Ollama" },
    ],
  },
].map((group) => ({
  ...group,
  choices: group.choices.toSorted((a, b) => a.name.localeCompare(b.name, "en")),
}));
const setupChoices = $("setupProvider");
let setupAt = 0,
  skipped = false,
  group = null,
  savingStep = false;
function setupActive() {
  return !$("setupFlow").hidden;
}
function beginSetup() {
  skipped = !!prefs.setupSkipped;
  group = null;
  $("settings").classList.add("setup");
  $("navigation").hidden = true;
  $("setupProgress").hidden =
    $("setupActions").hidden =
    $("setupFlow").hidden =
      false;
  $("reviewMode").value = prefs.setupReview || prefs.reviewMode;
  const step = prefs.setupStep ?? 0;
  if (step > 0 && !skipped) {
    group =
      setupGroups.find((g) => g.choices.some((c) => c.id === selected())) ||
      null;
    if (group) populateGroup(group);
    loadProvider().catch(fail);
  }
  setupStep(step);
}
function leaveSetup() {
  if (!setupActive()) return;
  $("settings").classList.remove("setup");
  $("navigation").hidden = false;
  $("setupProgress").hidden =
    $("setupActions").hidden =
    $("setupFlow").hidden =
      true;
  $("settings").removeAttribute("data-step");
  tabs("Model");
}
function setupStep(step) {
  setupAt = step;
  $("settings").dataset.step = String(step);
  const model = step === 0 && group !== null;
  const voice = step === 1;
  for (const id of Object.values(pages)) $(id).hidden = true;
  $("connectionPage").hidden = !model;
  $("voicePage").hidden = !voice;
  $("settings").classList.toggle("skipped", skipped);
  $("setupGroups").hidden = model;
  $("setupProviders").hidden = !model;
  $("skipRow").hidden = model || !!prefs.configured;
  [...$("setupFlow").children].forEach((el, i) => (el.hidden = i !== step));
  [...$("setupProgress").children].forEach((el, i) => {
    el.classList.toggle("on", i <= step);
    el.classList.toggle("current", i === step);
  });
  $("sections").scrollTop = 0;
  warning();
  if (step === 1) {
    $("autoListen").checked = !!prefs.setupListen;
    updateReplyVoices();
    setupMode();
  }
  if (step === 2) {
    for (const option of $("levels").querySelectorAll("input")) {
      option.disabled =
        option.value in levelHints && (skipped || prefs.platform === "linux");
      option.checked = option.value === $("reviewMode").value;
    }
  }
  if (step === 3) {
    const keys = prefs.shortcut.split(" + ");
    $("setupReady").textContent =
      keys.length > 1
        ? tr("Press {keys} to open Scend.", { keys: keys.join(" ") })
        : tr("Open Scend from the tray icon.");
    $("setupKeys").replaceChildren(
      ...keys.map((key) =>
        Object.assign(document.createElement("kbd"), { textContent: key }),
      ),
    );
  }
  setupButtons();
  $("setupFlow")
    .children[step].querySelector("h1")
    .focus({ preventScroll: true });
}
function setupButtons() {
  $("setupBack").disabled = savingStep;
  $("setupBack").hidden = setupAt === 0 && group === null;
  $("setupNext").textContent = tr(setupAt === 3 ? "Start" : "Continue");
  $("setupNext").disabled =
    savingStep ||
    checking ||
    (setupAt === 0 && (group === null || $("save").disabled));
  $("skipModel").disabled = $("typeOnly").disabled = savingStep;
}
function setupMode() {
  $("setupModeNote").textContent = skipped
    ? tr("Connect a model in Settings to use voice.")
    : usesWhisper()
      ? tr(
          localSpeech
            ? "Whisper ready"
            : "Voice needs Whisper on this computer.",
        )
      : $("notice").textContent;
  if (skipped) {
    $("whisperGet").hidden = !prefs.whisperSupported || prefs.whisperInstalled;
    if (!whisperGetting) $("whisperGetState").textContent = whisperNote();
  }
  $("typeOnly").hidden = skipped && $("whisperGet").hidden;
}
function populateGroup(group) {
  setupChoices.replaceChildren(
    ...group.choices.map((c) => new Option(tr(c.name), c.id)),
  );
  if (group.choices.some((c) => c.id === selected()))
    setupChoices.value = selected();
  else if (group === setupGroups[2]) setupChoices.value = "ollama";
  else if (group === setupGroups[1])
    setupChoices.value = prefs.fallbackProvider;
  if (!setupChoices.value) setupChoices.selectedIndex = 0;
}
for (const [index, button] of [...$("setupGroups").children].entries()) {
  button.onclick = () => {
    group = setupGroups[index];
    populateGroup(group);
    setupStep(0);
    setupChoices.onchange();
  };
}
setupChoices.onchange = () => {
  $("provider").value = setupChoices.value;
  loadProvider().catch(fail);
};
$("levels").onchange = (e) => {
  $("reviewMode").value = e.target.value;
};
async function advance(step) {
  prefs = await scend.invoke("setupProgress", step, {
    skipped,
    reviewMode: $("reviewMode").value,
    localVoice: chatWhisper(),
    autoListen:
      setupAt === 1 && step === 2
        ? !skipped &&
          canSpeak() &&
          !$("autoListen").disabled &&
          $("autoListen").checked
        : undefined,
  });
  if (step === 4) home();
  else setupStep(step);
}
async function setupNext(skip = false) {
  if (savingStep || checking || (!skip && $("setupNext").disabled)) return;
  savingStep = true;
  setupButtons();
  try {
    if (setupAt === 0) {
      skipped = skip;
      if (!skip) {
        if (connectionProblem()) return;
        // Going back to Model must not apply an approval chosen on
        // the following screen before setup is complete.
        prefs = await scend.invoke("save", {
          ...formPrefs(false),
          reviewMode: prefs.reviewMode,
          setupStep: 1,
        });
        $("key").value = "";
        $("reviewMode").value = prefs.reviewMode;
        setupStep(1);
        return;
      }
      if ($("reviewMode").value in levelHints) $("reviewMode").value = "risky";
    }
    await advance(setupAt + 1);
  } catch (e) {
    fail(e);
  } finally {
    savingStep = false;
    setupButtons();
  }
}
$("setupBack").onclick = () => {
  if (savingStep) return;
  if (setupAt === 0) {
    group = null;
    generation++;
    $("key").value = "";
    setupStep(0);
  } else {
    savingStep = true;
    setupButtons();
    advance(setupAt - 1)
      .catch(fail)
      .finally(() => {
        savingStep = false;
        setupButtons();
      });
  }
};
$("skipModel").onclick = () => setupNext(true);
$("typeOnly").onclick = () => {
  $("autoListen").checked = false;
  setupNext();
};
