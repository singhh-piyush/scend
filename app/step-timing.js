// Per-step timing for development. Off unless SCEND_TIMING names a local
// file. Each finished step is one JSON line: phase durations in ms. Nothing
// here leaves the computer, and no screen text or arguments are recorded.
const fs = require("node:fs");
const { performance } = require("node:perf_hooks");

class StepTiming {
  constructor(file = process.env.SCEND_TIMING, write = fs.appendFileSync) {
    this.file = file || null;
    this.write = write;
    this.task = 0;
    this.n = 0;
    this.step = null;
  }
  get on() {
    return !!this.file;
  }
  newTask() {
    this.end();
    this.task++;
    this.n = 0;
  }
  begin() {
    if (!this.on) return;
    this.end();
    this.step = {
      task: this.task,
      step: ++this.n,
      at: new Date().toISOString(),
      t0: performance.now(),
      phases: {},
    };
  }
  add(name, ms) {
    const p = this.step?.phases;
    if (p) p[name] = (p[name] || 0) + ms;
  }
  async time(name, fn) {
    const { step } = this;
    if (!step) return fn();
    const t = performance.now();
    try {
      return await fn();
    } finally {
      // A launch can still be answering when a later step has begun.
      if (this.step === step) this.add(name, performance.now() - t);
    }
  }
  note(fields) {
    if (this.step) Object.assign(this.step, fields);
  }
  end(fields) {
    const s = this.step;
    if (!s) return;
    this.step = null;
    Object.assign(s, fields);
    const total = performance.now() - s.t0;
    delete s.t0;
    for (const k of Object.keys(s.phases))
      s.phases[k] = Math.round(s.phases[k]);
    s.total = Math.round(total);
    try {
      this.write(this.file, JSON.stringify(s) + "\n");
    } catch {}
  }
}
module.exports = new StepTiming();
module.exports.StepTiming = StepTiming;
