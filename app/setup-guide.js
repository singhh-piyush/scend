// The guide stages a choice in Connection. Only the normal Save flow can
// persist it, ask for device access or start a voice session.
let guideTicket = 0;
let guideRoute;
let recommendation;
function showChoices() {
  guideTicket++;
  tabs("Guide");
  $("guideChoices").hidden = false;
  $("guideResult").hidden = true;
  $("guideTitle").textContent = tr("What do you want to use?");
  $("guideTitle").focus();
}
$("chooseSetup").onclick = showChoices;
$("guideBack").onclick = () => {
  if ($("guideChoices").hidden) return showChoices();
  tabs("Model");
  $("chooseSetup").focus();
};
$("guideDocs").onclick = () =>
  scend
    .invoke(
      "localGuide",
      guideRoute === "chat"
        ? recommendation?.model
          ? "whisper"
          : "codex"
        : "",
    )
    .catch((e) => warning(message(e)));
function keyAvailable(id) {
  const cred = prefs.credentials[id];
  if (selected() === id && !cred.env)
    return !!$("key").value.trim() || (cred.saved && !remove);
  return !!(cred.env || cred.saved);
}

async function suggest(route, choice) {
  const ticket = ++guideTicket;
  guideRoute = route;
  const live = route === "live";
  const chat = route === "chat";
  const list = $("guideProvider");
  const providers = live
    ? ["gemini", "routerlive"]
    : chat
      ? ["chatgpt"]
      : ["ollama", "studio"];
  recommendation = null;
  $("guideChoices").hidden = true;
  $("guideResult").hidden = false;
  $("guideTitle").textContent = tr("Suggested setup");
  list.replaceChildren(...providers.map((id) => new Option(names[id], id)));
  list.hidden = $("guideResult").querySelector("label").hidden = chat;
  list.value = choice || providers[0];
  list.disabled = $("useSetup").disabled = true;
  $("guideDocs").hidden = $("guideRefresh").hidden = live;
  $("guideDocs").textContent = tr("Setup guide ↗");
  $("guideModel").textContent = tr("Checking your setup…");
  $("guideInstall").hidden = true;
  $("guideStatus").textContent =
    $("guideSpeed").textContent =
    $("guidePrivacy").textContent =
      "";
  warning();
  if (!choice) $("guideTitle").focus();
  let id, model, speech, speed, privacy;
  let nativeAudio = false;
  const notes = [];
  try {
    if (live) {
      id = choice || providers.find(keyAvailable) || "gemini";
      model = prefs.liveModels[id][0];
      notes.push(
        keyAvailable(id)
          ? tr("API key found")
          : tr("Add your {provider} API key on the next screen.", {
              provider: names[id],
            }),
      );
      privacy = tr(descriptions[id]);
      speed =
        id === "gemini"
          ? tr("1.31 s to request a label in our changing-screen test.")
          : tr("1.16 s to request a label in our changing-screen test.");
    } else {
      if (chat) {
        id = "chatgpt";
        const [models, local] = await Promise.all([
          selected() === id && choices.length
            ? choices
            : scend.invoke("account", false).catch(() => []),
          scend.invoke("gatewayModels", id),
        ]);
        const voiceModel =
          models.find((m) => m.audio && m.preferred) ||
          models.find((m) => m.audio);
        nativeAudio = Boolean(
          voiceModel && (!local.speech || languageEntry()?.whisper === false),
        );
        model = (
          nativeAudio
            ? voiceModel
            : models.find((m) => m.preferred) || models[0]
        )?.id;
        if (!model) notes.push(tr("Sign in to ChatGPT on the next screen."));
        speech = local.speech;
        privacy = nativeAudio
          ? tr(descriptions.chatgpt)
          : tr(
              "Audio stays here with Whisper. ChatGPT gets text and screenshots when needed. Plan limits apply.",
            );
      } else {
        const local = await scend.invoke("localSetup");
        id = choice || providers.find((p) => local[p]) || "ollama";
        model = local[id];
        speech = local.speech;
        if (!model)
          notes.push(
            id === "ollama"
              ? tr(
                  "No vision model found. Run this in a terminal, then refresh.",
                )
              : tr(
                  "Load a vision model in Studio, enable its local API and refresh.",
                ),
          );
        privacy = tr(
          "Speech and screenshots stay on this computer. Turn off Ollama cloud features for local use.",
        );
      }
      if (nativeAudio) notes.push(tr("Voice clips · Screen snapshots"));
      else if (languageEntry()?.whisper === false)
        notes.push(
          tr("Text only in this language. Change the language to use Whisper."),
        );
      else
        notes.push(
          speech
            ? tr("Whisper ready")
            : tr("Text only until you start local Whisper and refresh."),
        );
      speed = nativeAudio
        ? tr("ChatGPT receives a voice clip when you finish speaking.")
        : model === "qwen3-vl:2b-instruct"
          ? tr(
              "1.14 s to point at a control in our screenshot test. Built-in commands skip the vision model.",
            )
          : tr("Built-in commands skip the vision model.");
    }
    if (ticket !== guideTicket || page !== "Guide" || $("settings").hidden)
      return;
    recommendation = { id, model, nativeAudio };
    if (chat && !model) $("guideDocs").textContent = tr("Get Codex CLI ↗");
    if (nativeAudio) $("guideDocs").hidden = true;
    list.value = id;
    $("guideModel").textContent = model || names[id];
    $("guideStatus").textContent = notes.join(" ");
    $("guideInstall").hidden = !!model || id !== "ollama";
    $("guidePrivacy").textContent = privacy;
    $("guideSpeed").textContent = speed;
    $("useSetup").disabled = false;
  } catch (e) {
    if (ticket === guideTicket && page === "Guide") {
      $("guideModel").textContent = tr("Couldn’t check this connection.");
      warning(message(e));
    }
  } finally {
    if (ticket === guideTicket) list.disabled = false;
  }
}
for (const button of $("guideChoices").querySelectorAll("button")) {
  button.onclick = () => suggest(button.dataset.route);
}
$("guideProvider").onchange = $("guideRefresh").onclick = () =>
  suggest(guideRoute, $("guideProvider").value);
$("useSetup").onclick = async () => {
  if (!recommendation || page !== "Guide") return;
  const { id, model } = recommendation;
  const keepKey = id === selected() && !!prefs.liveModels[id];
  $("provider").value = id;
  $("localVoice").checked = id === "chatgpt" && !recommendation.nativeAudio;
  tabs("Model");
  const loading = loadProvider(false, false, keepKey);
  const ticket = generation;
  $("autoListen").checked = false;
  try {
    await loading;
    if (ticket !== generation || page !== "Model") return;
    if (model && choices.some((m) => m.id === model)) {
      $("modelList").value = model;
      $("modelList").onchange();
    } else if (id === "ollama") {
      // Do not silently replace a missing recommendation with a text-only tag.
      $("modelList").value = "custom";
      $("model").value = "";
      $("modelList").onchange();
      warning(
        tr("Install a vision model, then refresh or enter its model ID."),
      );
      return;
    }
    if (prefs.liveModels[id] && !keyAvailable(id)) $("key").focus();
    else if (id === "chatgpt" && !choices.length) $("login").focus();
    else $("provider").focus();
  } catch (e) {
    if (ticket === generation) warning(message(e));
  }
};
