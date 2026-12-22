// One task surface. Late events from the previous turn cannot beat a live task.
function barState({
  busy,
  progress,
  voice,
  hearing,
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
  };
