const ChatCompletions = require("./chat-completions");
const { routerModels } = require("./providers");

async function catalog(request = fetch) {
  const response = await request("https://openrouter.ai/api/v1/models", {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("OpenRouter model list unavailable.");
  return routerModels((await response.json()).data);
}

function withRouter(Base) {
  return class extends Base {
    static stream = true;
    static label = "OpenRouter";
    static endpoint = "https://openrouter.ai/api/v1/chat/completions";
    static headers = { "X-Title": "Scend" };
    options() {
      return ["google/gemini-3.5-flash", "google/gemini-4-neon"].includes(
        this.model,
      )
        ? { reasoning: { effort: "low" } }
        : {};
    }
    effort() {
      return this.reasoning ? { reasoning: { effort: this.reasoning } } : {};
    }
  };
}
const { WhisperGateway } = require("./vercel");
class OpenRouter extends withRouter(ChatCompletions) {
  static rate = 24000;
  async voiceReady() {
    if (!this.audioEnabled)
      throw Error("This model needs local Whisper for voice.");
  }
}
class RouterText extends withRouter(WhisperGateway) {}
module.exports = { OpenRouter, RouterText, catalog };
