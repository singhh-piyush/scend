const fs = require("node:fs");
const path = require("node:path");
const { validateManifest } = require("./bench-lib/manifest");
const { scorePointing } = require("./bench-lib/sets");

function printSummary(summary) {
  const row = ({ n, rate }) => ({
    Targets: n,
    Rate: rate == null ? "n/a" : `${rate}%`,
  });
  const table = { Overall: row(summary) };
  for (const [scale, stats] of Object.entries(summary.byScale))
    table[`Scale ${scale}%`] = row(stats);
  for (const [kind, stats] of Object.entries(summary.byClass))
    table[`Class ${kind}`] = row(stats);
  console.table(table);

  const distance = summary.medianCentreDistance;
  console.log(
    "Median centre distance:",
    distance == null ? "n/a" : `${distance.toFixed(2)} px`,
  );
  console.log(
    "Flagged scales:",
    summary.flaggedScales.map((s) => s + "%").join(", ") || "none",
  );
}

function main(manifestPath, answersPath) {
  if (!manifestPath || !answersPath)
    throw new Error(
      "Usage: node scripts/score-pointing.js <manifest.json> <answers.json>",
    );

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const errors = validateManifest(manifest, path.dirname(manifestPath));
  if (errors.length) throw new Error(errors.join("\n"));

  const answers = JSON.parse(fs.readFileSync(answersPath, "utf8"));
  if (!answers || typeof answers !== "object" || Array.isArray(answers))
    throw new Error("Expected an object of answers keyed by target id");
  printSummary(scorePointing(manifest, answers));
}

try {
  main(...process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
