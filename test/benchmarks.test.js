const test = require("node:test");
const assert = require("node:assert/strict");
const { median, pointing, scroll } = require("../scripts/results");
const {
  fixtureVersion,
  controls,
  windows,
  score,
  fixture,
} = require("../scripts/pointing");
const fs = require("node:fs");

test("scroll timings validate directions and exclude only the warm-up", () => {
  const data = [
    { rounds: 10 },
    ...Array.from({ length: 11 }, (_, trial) => {
      const down = trial === 0 || trial % 2 === 1;
      return {
        trial,
        warmup: trial === 0,
        ok: true,
        direction: down ? "down" : "up",
        beforeY: 560,
        afterY: down ? 600 : 500,
        whisperMs: 20,
        actionMs: 50,
        paintMs: trial ? 260 + trial : 800,
      };
    }),
  ];
  assert.deepEqual(scroll(data), {
    connection: undefined,
    runs: 10,
    actionMs: 50,
    paintMs: 265.5,
    minMs: 261,
    maxMs: 270,
    under300: 10,
  });
  assert.throws(() => scroll(data.slice(0, -1)), /Incomplete/);
  data.at(-1).afterY = 560;
  assert.throws(() => scroll(data), /Invalid/);
});
test("the command button is scored at the measured fixture coordinates", () => {
  const png = fs.readFileSync(fixture("command"));
  const box = controls.find(([name]) => name === "command")[2];
  const middle = [0, 1].map((axis) =>
    Math.round(
      ((box[axis] + box[axis + 2]) * 500) / png.readUInt32BE(16 + 4 * axis),
    ),
  );
  assert.equal(score(png, box, middle).hit, true);
  assert.equal(score(png, box, [0, 0]).hit, false);
  assert.equal(score(png, box, null).hit, false);
});

test("all desktop targets fit their PNGs and score normalized centers", () => {
  for (const [screen, , box] of [...controls, ...windows]) {
    const png = fs.readFileSync(fixture(screen));
    const point = [0, 1].map((i) => {
      const size = png.readUInt32BE(16 + 4 * i);
      assert.ok(
        box[i] >= 0 && box[i] < box[i + 2] && box[i + 2] <= size,
        screen,
      );
      return Math.round(((box[i] + box[i + 2]) * 500) / size);
    });
    assert.ok(score(png, box, point).hit, screen);
  }
});
test("re-scoring checks v2 pixels and rejects mismatched runs", () => {
  const rows = [
    { model: "test", fixtureVersion },
    ...controls.map(([screen, target, box], i) => ({
      screen,
      target,
      ms: i + 1,
      hit: false,
      point:
        screen === "command"
          ? [0, 1].map((axis) =>
              Math.round(
                ((box[axis] + box[axis + 2]) * 500) /
                  fs.readFileSync(fixture(screen)).readUInt32BE(16 + 4 * axis),
              ),
            )
          : null,
    })),
  ];
  const result = pointing("test", rows);
  assert.equal(result.hits, 1);
  assert.equal(result.original, 0);
  assert.equal(result.medianMs, 4);
  assert.throws(() => pointing("test", rows.slice(0, -1)), /fixture count/);
  assert.throws(
    () =>
      pointing("test", [
        { ...rows[0], fixtureVersion: "v1" },
        ...rows.slice(1),
      ]),
    /version mismatch/,
  );
  rows[1].target = "unknown";
  assert.throws(() => pointing("test", rows), /target/);
});
test("timings use the two middle values and reject invalid attempts", () => {
  assert.equal(median([3, 10, 1, 4]), 3.5);
  for (const invalid of [[], [3, NaN]])
    assert.throws(() => median(invalid), /Missing time/);
});
test("timing comparisons align IDs and include failed attempts", () => {
  const { compare, seconds } = require("../scripts/performance");
  const runs = ["gemini-4-live", "gpt-6.3-astra"].map((model, i) => {
    const total = i ? 10 : 50,
      passed = i ? 6 : 48;
    return {
      summary: { model, total, passed, os: "win32", arch: "x64" },
      rows: Array.from({ length: total }, (_, j) => ({
        id: j + 1,
        firstMs: 1000 + j * 10,
        elapsedMs: 2000 + j * 20,
        outcome: j < passed ? "passed" : "failed",
      })).reverse(),
    };
  });
  const [a, b] = compare(runs);
  assert.deepEqual(
    a.shared.map((r) => r.id),
    b.shared.map((r) => r.id),
  );
  assert.deepEqual(
    [a.score, a.total, a.passed, b.score, b.first, b.elapsed],
    [10, 50, 48, 6, 1045, 2090],
  );
  assert.equal(seconds(b.elapsed, true), "2,09 s");
  assert.equal(seconds(b.elapsed), "2.09 s");
  const short = runs[1];
  short.rows[0].id = 12;
  assert.throws(() => compare(runs), /Missing or invalid timing/);
  short.rows[0].id = 1;
  assert.throws(() => compare(runs), /Duplicate task/);
});
