let prefs;
function displayModel(provider, id) {
  modelTitle = prefs.configured
    ? tr(names[provider]) + " · " + (id || tr("Automatic model"))
    : tr("Built-in commands");
}
function applyPreferences(saved) {
  prefs = saved;
  applyLanguage(saved);
  if (saved.wayland) {
    modelTitle = tr("Wayland · Local commands only");
    return;
  }

  displayModel(saved.provider, saved.models[saved.provider]);
}
function openSettings(view = "settings", draft) {
  scend.send("openDesktop", view, draft);
}

scend
  .invoke("settings")
  .then(async (saved) => {
    setUiLanguage(saved.locale);
    applyPreferences(saved);
    if (
      saved.startedAtLogin ||
      saved.wayland ||
      !saved.configured ||
      saved.setupStep !== null
    )
      return;
    if (saved.autoListen) await beginVoice(true);
  })
  .catch(fail);
