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
  if (busy && progress) return draws(progress.action) ? "drawing" : "working";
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

const draws = (action) =>
  ["label", "line", "box", "numbers", "annotate"].includes(action);
// What the model is writing, from the tool it calls: Drawing shows while the
// drawing arrives. Any other call is named once it runs (pill-step.js).
function writingStep(tool) {
  return draws(tool) ? { action: tool } : null;
}
// Scend waits for the model or looks again, so the last step is over.
const waits = ["Thinking…", "Thinking locally…", "Looking…", "Checking…"];
function isWaiting(text, tr = (t) => t) {
  return waits.some((m) => text === m || text === tr(m));
}

// The step the pill names. It stays while the step runs. After that its words
// stay while the model works out the next one, until they would be old news.
class StepLine {
  static most = 6000;
  now = null;
  constructor(change) {
    this.change = change;
  }
  set(step) {
    // Looking is no news while the pill still names something Scend did.
    if (step.look && this.now && !this.now.look) return this.rest();
    clearTimeout(this.old);
    this.old = null;
    this.now = step;
    this.change();
  }
  // The step is over, or another one runs that has no words.
  rest() {
    if (!this.now || this.old) return;
    this.old = setTimeout(() => {
      this.clear();
      this.change();
    }, StepLine.most);
  }
  clear() {
    clearTimeout(this.old);
    this.old = this.now = null;
  }
}

// While a task runs, what the pill says stays long enough to read, however
// quickly the work changes underneath. What is newest by then comes next.
class SteadyView {
  static least = 1200;
  shown = null;
  constructor(change) {
    this.change = change;
  }
  // view: { state, text, sign }
  show(view) {
    clearTimeout(this.timer);
    const { shown } = this;
    if (shown?.state === view.state && shown.text === view.text) return shown;
    const left = shown ? this.since + SteadyView.least - Date.now() : 0;
    // The first word of a task may go at once, so a quick one still names its
    // step. A countdown is never late.
    if (left > 0 && !this.first && ![shown.sign, view.sign].includes("wait")) {
      this.timer = setTimeout(this.change, left);
      return shown;
    }
    this.first = !shown;
    this.since = Date.now();
    return (this.shown = view);
  }
  clear() {
    clearTimeout(this.timer);
    this.shown = null;
  }
}

// How long the pill has said Thinking without a break, so a long wait doesn't
// look stuck.
class LongWait {
  static long = 12000;
  static minute = 60000;
  since = null;
  constructor(change) {
    this.change = change;
  }
  start() {
    if (this.since !== null) return;
    this.since = Date.now();
    this.next();
  }
  next() {
    const past = Date.now() - this.since;
    const { long, minute } = LongWait;
    const at = past < long ? long : (Math.floor(past / minute) + 1) * minute;
    this.timer = setTimeout(() => {
      this.next();
      this.change();
    }, at - past);
  }
  stop() {
    clearTimeout(this.timer);
    this.since = null;
  }
  text(tr) {
    const past = this.since === null ? 0 : Date.now() - this.since;
    if (past < LongWait.long) return tr("Thinking");
    const minutes = Math.floor(past / LongWait.minute);
    return minutes
      ? tr("Still thinking · {minutes} min").replace("{minutes}", minutes)
      : tr("Still thinking");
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
    draws,
    writingStep,
    StepLine,
    SteadyView,
    LongWait,
    SpokenWords,
  };
