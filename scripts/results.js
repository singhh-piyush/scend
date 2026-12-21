// Re-score saved normalized coordinates against the original PNGs. The logs
// keep the box and hit flag from the original run for independent comparison.
const fs = require("node:fs");
const path = require("node:path");
const {
  fixtureVersion,
  controls,
  windows,
  score,
  fixture,
} = require("./pointing");
const root = path.join(__dirname, "../docs");
function rows(name) {
  return fs
    .readFileSync(path.join(root, "benchmarks", name + ".jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
function median(numbers) {
  if (!numbers.length || !numbers.every(Number.isFinite))
    throw Error("Missing time");
  const sorted = numbers.toSorted((a, b) => a - b);
  return (
    (sorted[Math.floor((sorted.length - 1) / 2)] +
      sorted[Math.floor(sorted.length / 2)]) /
    2
  );
}
function scroll(data) {
  const [setup, ...trials] = data;
  if (!setup?.rounds || trials.length !== setup.rounds + 1)
    throw Error("Incomplete scroll log");
  for (const [i, row] of trials.entries()) {
    const down = i === 0 || i % 2 === 1;
    if (
      row.trial !== i ||
      row.warmup !== (i === 0) ||
      !row.ok ||
      row.direction !== (down ? "down" : "up") ||
      row.beforeY !== 560 ||
      !(down ? row.afterY > row.beforeY : row.afterY < row.beforeY) ||
      ![row.whisperMs, row.actionMs, row.paintMs].every(Number.isFinite) ||
      row.whisperMs > row.actionMs ||
      row.actionMs > row.paintMs
    )
      throw Error("Invalid scroll trial " + i);
  }
  const warm = trials.slice(1);
  const paint = warm.map((row) => row.paintMs);
  return {
    connection: setup.connection,
    runs: warm.length,
    actionMs: median(warm.map((row) => row.actionMs)),
    paintMs: median(paint),
    minMs: Math.min(...paint),
    maxMs: Math.max(...paint),
    under300: paint.filter((t) => t < 300).length,
  };
}
function pointing(name, data = rows(name)) {
  const [setup, ...runs] = data;
  if (setup?.fixtureVersion !== fixtureVersion)
    throw Error("Pointing fixture version mismatch for " + name);
  const targets = setup.set === "windows" ? windows : controls;
  if (runs.length !== targets.length)
    throw Error("Unexpected fixture count for " + name);
  const results = targets.map(([screen, target, box], index) => {
    const entry = runs[index];
    if (entry.screen !== screen || entry.target !== target)
      throw Error("Unexpected target in " + name);
    const png = fs.readFileSync(fixture(screen));
    const { x, y, hit } = score(png, box, entry.point);
    return { screen, ms: entry.ms, x, y, original: entry.hit, hit };
  });
  const times = results.map((r) => r.ms);
  return {
    name,
    model: setup.model,
    medianMs: median(times),
    min: Math.min(...times),
    max: Math.max(...times),
    original: results.filter((r) => r.original).length,
    hits: results.filter((r) => r.hit).length,
    results,
  };
}
if (require.main === module) {
  const files = fs
    .readdirSync(path.join(root, "benchmarks"))
    .filter((name) => name.endsWith(".jsonl"));
  const available = (name) => files.includes(name + ".jsonl");
  if (!files.length)
    console.log(
      "No local results in docs/benchmarks. Run npm run check for synthetic scoring tests.",
    );
  const scrolls = ["scroll-chatgpt", "scroll-local"].filter(available);
  if (scrolls.length) console.table(scrolls.map((file) => scroll(rows(file))));
  const data = files
    .filter((f) => /^(?:qwen|gemma|studio)/.test(f))
    .flatMap((f) => {
      const name = f.slice(0, -6);
      const data = rows(name);
      if (data[0]?.fixtureVersion === fixtureVersion)
        return [pointing(name, data)];
      console.warn(
        "Skipping older pointing fixtures in " +
          f +
          ". Use the checkout that produced this log.",
      );
      return [];
    });
  if (data.length) console.table(data.map(({ results, ...run }) => run));
  for (const file of [
    "whisper",
    "whisper-repeat",
    "minicpm-start",
    "minicpm-warm",
    "minicpm-saver",
    "minicpm-saver-repeat",
  ]) {
    if (!available(file)) continue;
    const attempts = rows(file).filter((r) => r.ms != null);
    const speech = file.startsWith("whisper");
    console.log(
      file,
      speech ? "warm median (ms)" : "median (ms)",
      median(attempts.slice(speech ? 1 : 0).map((s) => s.ms)),
      "correct",
      attempts.filter((s) => s.hit).length,
      "of",
      attempts.length,
    );
  }
  if (available("gemini"))
    for (const provider of ["google", "openrouter"]) {
      const attempts = rows("gemini").filter((r) => r.provider === provider);
      console.log(
        provider,
        "setup (ms)",
        median(attempts.map((s) => s.setupMs)),
        "first action (ms)",
        median(attempts.map((s) => s.actionMs)),
      );
    }
  if (available("overlay"))
    console.log("Local labels (ms)", median(rows("overlay")[0].labelMs));
}
module.exports = { rows, pointing, median, scroll };
