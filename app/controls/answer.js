// Hears “Allow” or the other button while an approval is open, or a whole
// answer to a follow-up question. Speech becomes
// text on this computer, even when a live model was listening before.
const { Speech } = require("../speech");

const bare = (text) =>
  String(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const refusals = [
  "no",
  "cancel",
  "stop",
  "dont",
  "no thanks",
  "dont do it",
  "non",
  "annuler",
  "annule",
  "arrête",
  "refuser",
];

// “Allow” counts only as the whole sentence. Saying no is easier on purpose.
function spokenAnswer(text, { yes, no }) {
  const said = bare(text);
  if (!said) return null;
  if ([bare(no), ...refusals].includes(said)) return false;
  return said === bare(yes) || said === "allow" ? true : null;
}

class Answer {
  constructor({ rate, pause, words, opened, transcribe, answer }) {
    this.controller = new AbortController();
    // Whatever was being said when the question appeared isn't an answer to it.
    // A mic opened just for the answer has nothing older to skip.
    this.quiet = opened ? 8 : 0;
    const { signal } = this.controller;
    this.speech = new Speech(
      () => {
        this.utterance = (this.utterance || 0) + 1;
      },
      async (audio) => {
        const current = this.utterance;
        const text = await transcribe(audio, signal).catch(() => "");
        if (signal.aborted || this.utterance !== current) return;
        // Without words to wait for, whatever was said is the answer.
        const result = words ? spokenAnswer(text, words) : text.trim() || null;
        if (result !== null) answer(result);
      },
      undefined,
      rate,
      pause,
    );
  }
  // talking: whether main.js heard speech in this block (Ears).
  audio(bytes, talking) {
    if (this.controller.signal.aborted) return;
    const data = Buffer.from(bytes);
    if (data.length !== this.speech.rate / 25) return;
    if (this.quiet < 8) {
      let power = 0;
      for (let i = 0; i + 1 < data.length; i += 2)
        power += data.readInt16LE(i) ** 2;
      const loud = talking ?? power / (data.length / 2) >= 380 ** 2;
      this.quiet = loud ? 0 : this.quiet + 1;
      return;
    }
    this.speech.push(data, talking);
  }
  close() {
    this.controller.abort();
    this.speech.reset();
  }
}
module.exports = { Answer, spokenAnswer };
