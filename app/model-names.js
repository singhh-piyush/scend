const names = {
  chatgpt: "ChatGPT",
  api: "OpenAI",
  gemini: "Google Gemini",
  routerlive: "OpenRouter",
  openrouter: "OpenRouter",
  trustedrouter: "TrustedRouter",
  vercel: "Vercel AI Gateway",
  deepseek: "DeepSeek",
  custom: "OpenAI-compatible API",
  ollama: "Ollama",
  studio: "MonstarX Studio",
  minicpm: "Local live",
};

// What the model sees while you talk: a live stream or screenshots on demand.
function screenMode(prefs) {
  return prefs?.liveModels?.[prefs.provider] || prefs?.provider === "minicpm"
    ? "Live screen"
    : "Snapshots";
}
if (typeof module !== "undefined") module.exports = { names, screenMode };
