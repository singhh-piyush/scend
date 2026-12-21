// Compare identical task IDs only, including failed runs.
const assert = require("node:assert/strict");
const { median } = require("./results");
const names = ["Gemini 4 Live", "GPT-6.3 Astra"];
const models = ["gemini-4-live", "gpt-6.3-astra"];
function compare(data) {
  return models.map((model, i) => {
    const { rows, summary } = data.find((d) => d.summary.model === model);
    assert.equal(summary.os, "win32");
    assert.equal(summary.arch, "x64");
    assert.equal(summary.total, rows.length);
    const byId = new Map(rows.map((row) => [row.id, row]));
    assert.equal(byId.size, rows.length, "Duplicate task ID");
    const count = (group) =>
      group.filter((row) => row.outcome === "passed").length;
    assert.equal(summary.passed, count(rows));
    const shared = Array.from({ length: 10 }, (_, n) => {
      const row = byId.get(n + 1);
      assert(
        row &&
          Number.isFinite(row.firstMs) &&
          Number.isFinite(row.elapsedMs) &&
          row.elapsedMs >= row.firstMs &&
          row.firstMs >= 0,
        "Missing or invalid timing for task " + (n + 1),
      );
      return row;
    });
    return {
      name: names[i],
      shared,
      score: count(shared),
      total: rows.length,
      passed: count(rows),
      first: median(shared.map((r) => r.firstMs)),
      elapsed: median(shared.map((r) => r.elapsedMs)),
    };
  });
}
const seconds = (ms, fr = false) =>
  (Math.round(ms / 10) / 100).toFixed(2).replace(".", fr ? "," : ".") + " s";
module.exports = { compare, seconds };
