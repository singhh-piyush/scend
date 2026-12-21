// Running cost estimate and a hard spending cap for bench runs.
// Prices are USD per million tokens (docs/costs.md). Scend records only a
// task's total tokens, so a task is priced at a conservative blend of input
// and output, at the peak-hour rate unless told otherwise. The estimate runs
// high on purpose: the cap must stop a run before it goes over.
const { rates } = require("../costs");

const OUTPUT_SHARE = 0.03; // measured: 2% of tokens, mostly screenshots in
const CACHED_SHARE = 0.85; // measured: 85% of input tokens hit the cache
const CACHED_PRICE = 0.1; // cached input costs a tenth of a miss
const PEAK = 2; // DeepSeek charges twice as much at peak hours

function perMillion(provider, offPeak = false) {
  const r = rates[provider];
  if (!r) return null;
  const input = r.input ?? r.text;
  const effective =
    input * (1 - CACHED_SHARE) + input * CACHED_PRICE * CACHED_SHARE;
  const price = effective * (1 - OUTPUT_SHARE) + r.output * OUTPUT_SHARE;
  return provider === "deepseek" && !offPeak ? price * PEAK : price;
}

// A custom gateway serving a DeepSeek model is priced as DeepSeek.
const priceKey = (provider, model) =>
  rates[provider]
    ? provider
    : /deepseek/i.test(model || "")
      ? "deepseek"
      : provider;

class Budget {
  // capUsd: the run stops before spending more than this.
  constructor({
    capUsd,
    provider,
    model,
    offPeak = false,
    perTaskTokens = 120000,
    taskTokenCap = 1500000,
  }) {
    if (!Number.isFinite(capUsd) || capUsd <= 0)
      throw Error("A spending cap in USD is required.");
    this.capUsd = capUsd;
    this.price = perMillion(priceKey(provider, model), offPeak);
    this.taskTokenCap = taskTokenCap;
    if (this.price == null)
      throw Error("No price known for provider " + provider + ".");
    this.perTaskTokens = perTaskTokens;
    this.tokens = 0;
    this.reported = 0; // USD the provider itself reported, if any
    this.done = 0;
  }
  get spentUsd() {
    return Math.max(this.reported, (this.tokens * this.price) / 1e6);
  }
  // Planned cost of n more tasks at the observed or assumed tokens per task.
  estimate(n) {
    const each = this.done ? this.tokens / this.done : this.perTaskTokens;
    return (n * each * this.price) / 1e6;
  }
  // Add a finished task: { tokens, usd }.
  add(task = {}) {
    this.tokens += Number(task.tokens) || 0;
    this.reported += Number(task.usd) || 0;
    this.done++;
  }
  // Live token count of the task in progress, for the mid-task check.
  over(liveTokens = 0) {
    if (liveTokens >= this.taskTokenCap) return true;
    return this.spentUsd + (liveTokens * this.price) / 1e6 >= this.capUsd;
  }
  // False when one more task, at the average so far, could cross the cap.
  canStart() {
    return this.spentUsd + this.estimate(1) <= this.capUsd;
  }
  line() {
    return `$${this.spentUsd.toFixed(3)} of $${this.capUsd.toFixed(2)} cap`;
  }
}
module.exports = { Budget, perMillion, OUTPUT_SHARE };
