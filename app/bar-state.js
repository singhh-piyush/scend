// One task surface. Late events from the previous turn cannot beat a live task.
function barState({
  busy,
  progress,
  voice,
  hearing,
  heard,
  speaking,
  paused,
  outcome,
  notice,
  asking,
}) {
  if (asking) return "asking";
  if (paused && !busy) return "paused";
  // Talking starts a turn at once. Show that Scend hears you, not that it
  // thinks, until you stop.
  if (voice && hearing) return "listening";
  // Your last words stay a moment, so you can see what Scend understood.
  if (heard && !speaking) return "listening";
  if (busy && progress)
    return ["label", "line", "box", "numbers", "annotate"].includes(
      progress.action,
    )
      ? "drawing"
      : "working";
  if (busy && !speaking) return "thinking";
  if (voice || speaking) return "listening";
  if (notice) return "notice";
  if (outcome) return outcome === "Finished" ? "done" : "result";
  return "input";
}
function outcomeLabel(outcome) {
  switch (outcome) {
    case "Finished":
      return "Done";
    case "Check result":
      return "Check result";
    case "Simulated":
      return "Simulated";
    case "Cancelled":
    case "Stopped":
      return "Stopped";
    default:
      return outcome.startsWith("Stopped ·") ? "Stopped" : "Failed";
  }
}

// What the model is writing, from the tool it calls: the state to show while
// its words arrive. Its own plan or a question for you is still thinking.
function writingStep(tool) {
  return typeof tool === "string" && tool && !["plan", "ask"].includes(tool)
    ? { action: tool }
    : null;
}
// Scend waits for the model or looks again, so the last step is over.
const waits = ["Thinking…", "Thinking locally…", "Looking…", "Checking…"];
function isWaiting(text, tr = (t) => t) {
  return waits.some((m) => text === m || text === tr(m));
}

// The step the pill names. An action is over in a moment, so its words stay
// while the model works out the next one, until they would be old news. Quick
// steps in a row don't flicker: the newest waits its turn.
class StepLine {
  static least = 700;
  static most = 6000;
  now = null;
  constructor(change) {
    this.change = change;
  }
  set(step) {
    clearTimeout(this.old);
    clearTimeout(this.turn);
    const wait = this.now ? this.since + StepLine.least - Date.now() : 0;
    if (wait > 0 && step.text !== this.now.text)
      this.turn = setTimeout(() => this.show(step), wait);
    else this.show(step);
  }
  show(step) {
    if (step.text !== this.now?.text) this.since = Date.now();
    this.now = step;
    this.old = setTimeout(() => {
      this.now = null;
      this.change();
    }, StepLine.most);
    this.change();
  }
  clear() {
    clearTimeout(this.old);
    clearTimeout(this.turn);
    this.now = null;
  }
}

// The words you say, while you say them. Whisper reads the whole sentence again
// each time, so a word can still change. It is sure once two reads agree on it.
class SpokenWords {
  // How long the final words stay, and how long to wait for them.
  static hold = 1100;
  static wait = 2500;
  words = [];
  // You stopped talking, and these words still show.
  held = false;
  constructor(change) {
    this.change = change;
  }
  static split(text) {
    const words = [];
    // Not every language has spaces. Punctuation stays with its word.
    for (const { segment, isWordLike } of new Intl.Segmenter(undefined, {
      granularity: "word",
    }).segment(text.trim().replace(/\s+/g, " ")))
      if (isWordLike || !words.length) words.push(segment);
      else words[words.length - 1] += segment;
    return words;
  }
  read(text, final) {
    const bare = (word = "") =>
      word.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    const before = this.words;
    this.words = SpokenWords.split(text).map((word, i) => ({
      word,
      sure: final || bare(word) === bare(before[i]?.word),
    }));
    if (final) this.keep(SpokenWords.hold);
  }
  // You stopped talking. The final text is on its way.
  ended() {
    if (this.words.length) this.keep(SpokenWords.wait);
  }
  keep(ms) {
    clearTimeout(this.timer);
    this.held = this.words.length > 0;
    if (!this.held) return;
    this.timer = setTimeout(() => {
      this.clear();
      this.change();
    }, ms);
  }
  clear() {
    clearTimeout(this.timer);
    this.words = [];
    this.held = false;
  }
}

const progressMessages = [
  "Thinking…",
  "Thinking locally…",
  "Looking…",
  "Checking…",
  "Checking the new window…",
  "Transcribing locally…",
  "Listening…",
  "Waiting for Cua Driver…",
  "Connecting to ChatGPT…",
  "Reconnecting to ChatGPT…",
];
function isProgress(text, tr = (t) => t) {
  return progressMessages.some((m) => text === m || text === tr(m));
}

if (typeof module !== "undefined")
  module.exports = {
    barState,
    outcomeLabel,
    isProgress,
    isWaiting,
    writingStep,
    StepLine,
    SpokenWords,
  };
