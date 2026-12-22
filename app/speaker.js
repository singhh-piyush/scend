// Both Live APIs stream little-endian mono PCM16 at 24 kHz. Keep a single
// monotonic schedule, clearing it immediately on interruption or Stop.
class ReplyAudio {
  constructor(create = () => new AudioContext({ sampleRate: 24000 })) {
    this.create = create;
    this.nodes = new Set();
    this.next = 0;
    this.revision = 0;
  }
  get active() {
    return !!(this.reading || this.nodes.size);
  }
  async narrate(data) {
    // Speech that arrives while it is made: { pending }, then pieces, then
    // { end }. Pieces that come after a stop are dropped.
    if (data.pcm || data.end) {
      if (!this.reading) return;
      this.pending = false;
      if (data.pcm) this.play(data.pcm);
      else {
        this.reading = false;
        this.change?.(this.active);
      }
      return;
    }
    this.stop();
    const revision = this.revision;
    this.reading = true;
    this.pending = !!data.pending;
    this.change?.(true);
    if (data.pending) return;
    const done = (error = false) => {
      if (revision !== this.revision) return;
      this.reading = false;
      this.change?.(this.active);
      if (error) this.unavailable?.();
    };
    try {
      if (data.error) return done(true);
      if (data.text) {
        const speech = globalThis.speechSynthesis;
        const voices = speech.getVoices().filter((v) => v.localService);
        const lang = (
          data.language && data.language !== "auto"
            ? data.language
            : navigator.language
        ).split("-")[0];
        const voice =
          voices.find((v) => v.voiceURI === data.voice) ||
          voices.find((v) => v.lang.split("-")[0] === lang) ||
          voices.find((v) => v.default) ||
          voices[0];
        if (!voice) return done(true);
        const utterance = new SpeechSynthesisUtterance(data.text);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.onend = () => done();
        utterance.onerror = () => done(true);
        this.utterance = utterance;
        speech.speak(utterance);
        return;
      }
      const bytes = Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0));
      const ctx = (this.ctx ??= this.create());
      if (ctx.state === "suspended") await ctx.resume();
      let buffer;
      if (data.format === "wav")
        buffer = await ctx.decodeAudioData(bytes.buffer);
      else if (data.format === "pcm" && bytes.length % 2 === 0) {
        buffer = ctx.createBuffer(1, bytes.length / 2, 24000);
        const pcm = new Int16Array(bytes.buffer),
          out = buffer.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 32768;
      } else throw Error("Unsupported audio");
      if (this.revision !== revision) return;
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      node.onended = () => {
        this.nodes.delete(node);
        node.disconnect();
        done();
      };
      this.nodes.add(node);
      node.start();
    } catch {
      done(true);
    }
  }
  play(encoded) {
    if (
      typeof encoded !== "string" ||
      !encoded.length ||
      encoded.length > 2000000
    )
      return;
    const bytes = atob(encoded);
    if (!bytes.length || bytes.length % 2) return;
    const ctx = (this.ctx ??= this.create());
    if (ctx.state === "suspended") ctx.resume().catch(() => this.stop());
    if (this.next - ctx.currentTime > 60)
      throw Error("Voice playback queue is full.");
    const buffer = ctx.createBuffer(1, bytes.length / 2, 24000);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const raw = bytes.charCodeAt(2 * i) | (bytes.charCodeAt(2 * i + 1) << 8);
      samples[i] = ((raw << 16) >> 16) / 32768;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    this.nodes.add(source);
    source.onended = () => {
      this.nodes.delete(source);
      source.disconnect();
      this.change?.(this.active);
    };
    const start = Math.max(this.next, ctx.currentTime + 0.025);
    source.start(start);
    this.next = start + buffer.duration;
    this.change?.(true);
  }
  stop() {
    this.revision++;
    this.pending = false;
    this.reading = false;
    if (this.utterance) {
      this.utterance = null;
      globalThis.speechSynthesis?.cancel();
    }
    for (const n of this.nodes) {
      n.onended = null;
      n.stop();
      n.disconnect();
    }
    this.nodes.clear();
    this.next = 0;
    this.change?.(false);
  }
}
if (typeof module !== "undefined") module.exports = ReplyAudio;
