// Keep the interactive app and the opt-in provider checks on the same adapters.
function clientFor(provider, audioEnabled) {
  switch (provider) {
    case "api":
      return require("./realtime");
    case "gemini":
    case "routerlive":
      return require("./gemini").Gemini;
    case "ollama":
    case "studio":
      return require("./local-vision");
    case "minicpm":
      return require("./minicpm");
    case "chatgpt":
      return require("./codex").Subscription;
    case "openrouter":
      return audioEnabled === true
        ? require("./openrouter").OpenRouter
        : require("./openrouter").RouterText;
    case "trustedrouter":
      return require("./trustedrouter").TrustedRouter;
    case "vercel":
      return require("./vercel").Vercel;
    case "custom":
      return require("./vercel").CustomGateway;
    case "deepseek":
      return require("./deepseek").DeepSeek;
    default:
      throw Error("Unknown connection.");
  }
}

// Cloud chat-completions clients take the request function as their third
// argument. Others keep their own transport.
const requestClients = new Set([
  "openrouter",
  "trustedrouter",
  "vercel",
  "custom",
  "deepseek",
]);

function createAgent(key, cua, options) {
  const { provider } = options;
  const Client = clientFor(provider, options.audioEnabled);
  const local = ["minicpm", "ollama", "studio"].includes(provider);
  const { askGuide, askTool, autopilotGuide } = require("./question");
  const asks =
    !local &&
    !options.bound &&
    !!options.questions &&
    options.questions !== "off";
  const request =
    requestClients.has(provider) && options.request ? [options.request] : [];
  return new Client(
    key,
    {
      ...options,
      ...((asks || options.autopilot) && {
        preferences: [
          options.autopilot && autopilotGuide,
          asks && askGuide,
          options.preferences,
        ]
          .filter(Boolean)
          .join("\n"),
      }),
      nativeCatalog: local
        ? undefined
        : require("./driver-tools").catalog(
            cua,
            ["gemini", "routerlive"].includes(provider),
            undefined,
            options.bound,
            asks ? [askTool(options.questions)] : [],
          ),
    },
    ...request,
  );
}
module.exports = { createAgent };
