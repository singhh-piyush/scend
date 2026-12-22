const { Vad, block } = require("./vad");
// The renderer sends 20 ms mono PCM16 blocks at the provider’s native rate.
function wave(data, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write("RIFF");
  h.writeUInt32LE(data.length + 36, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return "data:audio/wav;base64," + Buffer.concat([h, data]).toString("base64");
}
// Learn the quiet end of the last second, including fan noise just below
// the old cutoff. Never learn from a loud block or raise the threshold
// indefinitely. Server VAD and explicit stops remain independent.
class NoiseFloor {
  samples = new Uint16Array(50);
  index = 0;
  threshold = 380;
  loud(data) {
    let power = 0;
    for (let i = 0; i < data.length; i += 2) power += data.readInt16LE(i) ** 2;
    const rms = Math.sqrt(power / (data.length / 2));
    const loud = rms > this.threshold;
    if (!loud) {
      this.samples[this.index++ % this.samples.length] = rms;
      if (this.index % 10 === 0)
        this.threshold = Math.min(
          650,
          Math.max(380, this.samples.slice().sort()[9] * 1.65),
        );
    }
    return loud;
  }
}
// What Settings offers. The pause is how long silence lasts before Scend takes
// the sentence as finished. Sensitivity is how sure the detector must be.
const pauses = { short: 400, normal: 700, long: 1200 };
const sensitivities = { low: 0.75, normal: 0.5, high: 0.3 };
const listening = (config = {}) => ({
  pause: Object.hasOwn(pauses, config.voicePause)
    ? config.voicePause
    : "normal",
  sensitivity: Object.hasOwn(sensitivities, config.micSensitivity)
    ? config.micSensitivity
    : "normal",
});
// Decides for every 20 ms block whether someone is talking. A fan, typing or
// music can be louder than a voice, so this asks a small speech model on this
// computer (vad.js) and not the volume. The volume is only the fallback.
class Ears {
  constructor(rate, sensitivity = "normal", model = () => new Vad()) {
    this.rate = rate;
    this.sure = sensitivities[sensitivity];
    try {
      this.vad = model();
    } catch (error) {
      console.warn("Speech model:", error.message);
      this.floor = new NoiseFloor();
    }
    this.samples = new Float32Array(block);
    this.filled = 0;
    this.talking = false;
  }
  push(bytes) {
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return false;
    if (this.floor) return this.floor.loud(data);
    // The model hears 16 kHz. From 24 kHz, three samples become two.
    const step = this.rate / 16000;
    for (let at = 0; at < data.length / 2; at += step) {
      const i = Math.floor(at);
      const next = Math.ceil(at);
      this.samples[this.filled++] =
        (data.readInt16LE(i * 2) + data.readInt16LE(next * 2)) / 65536;
      if (this.filled < block) continue;
      this.filled = 0;
      const p = this.vad.probability(this.samples);
      // Once someone talks, softer ends of words still count.
      this.talking = p >= (this.talking ? this.sure - 0.15 : this.sure);
    }
    return this.talking;
  }
}
// Whether to show that Scend hears someone, for services that find the end of
// a sentence themselves. Speech.active says the same for the others.
class Hearing {
  active = false;
  run = 0;
  constructor(pause = pauses.normal) {
    this.pauseBlocks = pause / 20;
  }
  push(talking) {
    // Count blocks that disagree with what is shown.
    this.run = talking === this.active ? 0 : this.run + 1;
    if (this.run >= (this.active ? this.pauseBlocks : 4)) {
      this.active = talking;
      this.run = 0;
    }
    return this.active;
  }
}
// Keep sending audio to the live service. Only the local action queue is
// time-critical. Wait for the service's own speech event to start a new turn.
class SpeechOnset {
  floor = new NoiseFloor();
  blocks = 0;
  push(data, rate, talking) {
    this.blocks =
      data.length === rate / 25 && (talking ?? this.floor.loud(data))
        ? this.blocks + 1
        : 0;
    return this.blocks === 4;
  }
}
function beginUtterance(client) {
  const revision = client.speech.recognize && client.voiceRevision?.();
  client.interrupt();
  client.speech.revision = revision;
  client.status("Listening…");
}
function noTranscript(client) {
  // Clear any provisional words so they don't look like an accepted command.
  client.partial?.("");
  const message = "Didn’t catch that. Try again or type it.";
  client.done(client.tr?.(message) ?? message);
}
class Speech {
  floor = new NoiseFloor();
  // pause: the silence that ends a sentence, in ms. Settings decides it.
  constructor(start, submit, prepare, rate = 24000, pause) {
    this.rate = rate;
    this.chosen = pause;
    this.pauseBlocks = pause ? pause / 20 : 18;
    this.prepare = prepare;
    this.start = start;
    this.submit = submit;
    this.reset();
  }
  // whole(text) says that a text is a complete built-in command, such as
  // "scroll down". Those don't wait for the full pause.
  useLocalTranscription(recognize, onPartial, whole) {
    if (!this.chosen) this.pauseBlocks = 13;
    this.recognize = recognize;
    this.onPartial = onPartial;
    this.whole = whole;
  }
  discardTranscript() {
    this.pending?.controller.abort();
    this.pending = null;
  }
  discardPartial() {
    this.partialRequest?.controller.abort();
    this.partialRequest = null;
  }
  startPartial() {
    if (!this.onPartial || this.parts.length < 12) return;
    const controller = new AbortController();
    const request = { controller };
    this.partialRequest = request;
    this.recognize(
      wave(Buffer.concat(this.parts), this.rate),
      controller.signal,
    )
      .then((text) => {
        if (this.partialRequest === request && text && text.trim())
          this.onPartial(text.trim());
      })
      .catch(() => {})
      .finally(() => {
        if (this.partialRequest === request) this.partialRequest = null;
      });
  }
  // The person goes on after a pause. What was read in it is no longer the
  // whole sentence, but its words can already show.
  keepPending() {
    const { controller, result } = this.pending;
    if (!this.onPartial || controller.signal.aborted)
      return this.discardTranscript();
    this.pending = null;
    const request = (this.partialRequest = { controller });
    result.then((text) => {
      if (this.partialRequest !== request) return;
      this.partialRequest = null;
      if (text) this.onPartial(text);
    });
  }
  async transcript(audio, signal, pending) {
    if (pending) {
      const text = await pending.result;
      signal.throwIfAborted();
      if (pending.timeout) throw pending.timeout;
      if (text) return text;
    }
    return this.recognize(audio, signal);
  }
  reset() {
    this.revision = null;
    this.discardTranscript();
    this.discardPartial();
    this.partialBlocks = 0;
    this.attempts = 0;
    this.parts = [];
    this.loud = 0;
    this.quiet = 0;
    this.active = false;
  }
  // held: the key to talk is down, so a pause doesn't end the sentence.
  held = false;
  // The key to talk was let go: what was said so far is the whole sentence.
  finish() {
    if (this.active) this.end();
  }
  end() {
    const revision = this.revision;
    // The submitted turn now owns cancellation of the local request.
    const pending = this.pending;
    this.pending = null;
    const audio = wave(Buffer.concat(this.parts), this.rate);
    this.reset();
    this.submit(audio, pending, revision);
  }
  push(bytes, talking) {
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    const loud = talking ?? this.floor.loud(data);
    this.parts.push(data);
    if (!this.active) {
      // Keep 400 ms from before the voice was noticed, for its first sound.
      if (this.parts.length > 20) this.parts.shift();
      this.loud = loud ? this.loud + 1 : 0;
      if (this.loud >= 4) {
        const prefix = this.parts;
        this.start();
        this.parts = prefix;
        this.active = true;
        this.partialBlocks = 0;
      }
    } else {
      if (loud && this.pending) this.keepPending();
      if (loud && !this.partialRequest) {
        this.partialBlocks++;
        // The clip grows, so the reads of a long one get further apart.
        if (this.partialBlocks >= Math.max(15, this.parts.length / 20)) {
          this.partialBlocks = 0;
          this.startPartial();
        }
      }
      this.quiet = loud ? 0 : this.quiet + 1;
      // Hide the bar while waiting for the end of speech. The screenshot itself
      // is still acquired at submission so a resumed sentence gets a fresh view.
      if (this.quiet === this.pauseBlocks - 7) this.prepare?.();
      // Only Whisper can start early. Keep every action, screenshot and
      // remote request behind the normal end-of-speech boundary.
      // Limit repeat work on the local server during longer dictation.
      if (
        this.recognize &&
        this.quiet === Math.min(this.pauseBlocks - 7, 10) &&
        this.parts.length <= 500 &&
        this.attempts < 4
      ) {
        this.attempts++;
        // The clip up to this pause has everything the last one had.
        this.discardPartial();
        const controller = new AbortController();
        const clip = wave(Buffer.concat(this.parts), this.rate);
        // A timed-out clip already used the full Whisper budget. Report it
        // only if this pause ends the sentence. Other failures can retry.
        const pending = { controller };
        pending.result = this.recognize(clip, controller.signal).then(
          (text) => (pending.text = text),
          (error) => {
            if (error?.cause?.name === "TimeoutError") pending.timeout = error;
          },
        );
        this.pending = pending;
      }
      const whole =
        this.quiet >= 13 &&
        this.pending?.text &&
        this.whole?.(this.pending.text);
      if (
        (!this.held && (this.quiet >= this.pauseBlocks || whole)) ||
        this.parts.length >= 1500
      )
        this.end();
    }
  }
}
module.exports = {
  Speech,
  wave,
  noTranscript,
  SpeechOnset,
  Ears,
  Hearing,
  pauses,
  sensitivities,
  listening,
  beginUtterance,
};
