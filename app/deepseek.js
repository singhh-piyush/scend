const { WhisperGateway } = require("./vercel");
const { usableModel, supports } = require("./providers");

const base = "https://api.deepseek.com";
async function deepseekModels(key, request = fetch) {
  if (!key) return [];
  const response = await request(base + "/models", {
    headers: { Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("DeepSeek model list unavailable.");
  const { data } = await response.json();
  return data
    .filter(
      (m) =>
        usableModel(m?.id) &&
        supports(m.input_modalities, "image") &&
        (m.output_modalities === undefined ||
          supports(m.output_modalities, "text")) &&
        (m.supported_parameters === undefined ||
          supports(m.supported_parameters, "tools")),
    )
    .map(({ id }) => ({ id }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

class DeepSeek extends WhisperGateway {
  static stream = true;
  static label = "DeepSeek";
  static endpoint = base + "/chat/completions";
  // Thinking is on by default and would need reasoning_content round-trips.
  options() {
    return { ...super.options?.(), thinking: { type: "disabled" } };
  }
}
module.exports = { DeepSeek, deepseekModels };
