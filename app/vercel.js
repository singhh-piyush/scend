const ChatCompletions = require("./chat-completions");
const { instant } = require("./commands");
const { ready, transcribe } = require("./local-services");
const { usableModel, supports } = require("./providers");
const { normalizeBaseUrl, chatCompletionsPath } = require("./gateway-url");

const base = "https://ai-gateway.vercel.sh/v1";
async function gatewayModels(request = fetch) {
  const response = await request(base + "/models", {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Vercel AI Gateway model list unavailable.");
  const { data } = await response.json();
  return data
    .filter(
      (m) =>
        usableModel(m?.id) &&
        m.type === "language" &&
        supports(m.modalities?.input, "image") &&
        supports(m.modalities?.output, "text") &&
        (m.supported_parameters == null
          ? supports(m.tags, "tool-use")
          : supports(m.supported_parameters, "tools")),
    )
    .map(({ id }) => ({ id }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

class WhisperGateway extends ChatCompletions {
  static rate = 16000;

  constructor(...args) {
    super(...args);
    this.speech.useLocalTranscription(
      (audio, signal) =>
        transcribe(audio, this.request, signal, this.language, this.tr),
      this.partial && ((text) => this.partial(text)),
      (text) => instant(text, this.language),
    );
  }
  voiceReady() {
    return ready("whisper", this.request);
  }
}
class Vercel extends WhisperGateway {
  static stream = true;
  static label = "Vercel AI Gateway";
  static endpoint = base + "/chat/completions";
}

class CustomGateway extends WhisperGateway {
  // Streamed where the gateway can (chat-completions.js).
  static stream = "try";
  static label = "Custom gateway";

  constructor(key, options, request) {
    super(key, options, request);
    const root = normalizeBaseUrl(options.baseUrl);
    this.endpoint = root + chatCompletionsPath(root);
  }
  // Only the benchmark sets this (--reasoning). A host that doesn't know the
  // field can refuse the request, so the app itself never sends it.
  effort() {
    return this.reasoning ? { reasoning_effort: this.reasoning } : {};
  }
}

module.exports = { Vercel, CustomGateway, WhisperGateway, gatewayModels };
