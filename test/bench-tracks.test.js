const test = require("node:test");
const assert = require("node:assert/strict");
const s = require("../scripts/bench-lib/score");
const { Budget } = require("../scripts/bench-lib/budget");
const sets = require("../scripts/bench-lib/sets");
const { tasks: core } = require("../scripts/bench-desktop-tasks");
const { tasks: tricky } = require("../scripts/bench-desktop-tricky");

test("pointing: hit inside the box, distances, size classes", () => {
  const box = [100, 100, 140, 120];
  assert.equal(s.pointScore(box, [120, 110]).hit, true);
  assert.equal(s.pointScore(box, [120, 110]).centreDistance, 0);
  const miss = s.pointScore(box, [150, 110]);
  assert.equal(miss.hit, false);
  assert.equal(miss.edgeDistance, 10);
  assert.equal(s.pointScore(box, null).hit, false);
  assert.equal(s.targetClass(box, [1920, 1080], "text"), "tiny");
  assert.equal(s.targetClass([0, 0, 200, 100], [1920, 1080], "text"), "text");
  assert.equal(s.targetClass([0, 0, 200, 100], [1920, 1080], "icon"), "icon");
});

test("pointing summary flags a scale that drops over 5 points", () => {
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => ({
      scale: "100",
      class: "icon",
      hit: true,
      centreDistance: i,
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      scale: "150",
      class: "icon",
      hit: i < 8,
      centreDistance: i,
    })),
  ];
  const r = s.pointingSummary(rows);
  assert.equal(r.byScale["100"].rate, 100);
  assert.equal(r.byScale["150"].rate, 80);
  assert.deepEqual(r.flaggedScales, ["150"]);
});

test("the fixture manifest scores a perfect run at 100%", () => {
  const manifest = sets.pointingManifest();
  assert.ok(manifest.length >= 30);
  const answers = Object.fromEntries(
    manifest.map((m) => [
      m.id,
      [
        ((m.box[0] + m.box[2]) / 2 / m.screen[0]) * 1000,
        ((m.box[1] + m.box[3]) / 2 / m.screen[1]) * 1000,
      ],
    ]),
  );
  assert.equal(sets.scorePointing(manifest, answers).rate, 100);
  assert.equal(sets.scorePointing(manifest, {}).rate, 0);
});

test("drawing: arrow, circle, highlight and sketch geometry", () => {
  const box = [100, 100, 160, 130];
  assert.equal(s.arrowScore([165, 115], box).pass, true);
  assert.equal(s.arrowScore([200, 115], box).pass, false);
  // 20% larger than the circumscribed ellipse passes; a small one does not.
  const rx = (60 / Math.SQRT2) * 1.2,
    ry = (30 / Math.SQRT2) * 1.2;
  assert.equal(s.circleScore({ cx: 130, cy: 115, rx, ry }, box).pass, true);
  assert.equal(
    s.circleScore({ cx: 130, cy: 115, rx: 20, ry: 10 }, box).pass,
    false,
  );
  assert.equal(
    s.circleScore({ cx: 130, cy: 115, rx: 200, ry: 200 }, box).pass,
    false,
  );
  assert.equal(s.highlightScore([100, 100, 160, 130], box).pass, true);
  assert.equal(s.highlightScore([100, 100, 160, 160], box).pass, false);
  const stroke = (x) => [
    [x, 100],
    [x + 5, 110],
  ];
  assert.equal(
    s.sketchScore([stroke(100), stroke(110), stroke(120)], box).pass,
    true,
  );
  assert.equal(
    s.sketchScore([stroke(100), stroke(500), stroke(120)], box).pass,
    false,
  );
});

test("text placement: overlap, edges, leaders, contrast", () => {
  const anchor = [400, 400, 460, 430];
  const ok = {
    box: [470, 400, 560, 430],
    anchor,
    text: [0, 0, 0],
    behind: [255, 255, 255],
  };
  const display = [1920, 1080];
  assert.equal(s.placementScore([ok], display).pass, true);
  assert.equal(
    s.placementScore([{ ...ok, box: [440, 400, 540, 430] }], display).pass,
    false,
  );
  assert.equal(
    s.placementScore([{ ...ok, box: [2, 400, 90, 430] }], display).pass,
    false,
  );
  const far = { ...ok, box: [600, 400, 700, 430] };
  assert.equal(s.placementScore([far], display).leadersOk, false);
  assert.equal(
    s.placementScore([{ ...far, leader: true }], display).leadersOk,
    true,
  );
  const twin = { ...ok, box: [480, 405, 570, 435] };
  assert.equal(s.placementScore([ok, twin], display).pass, false);
  assert.equal(
    s.placementScore([{ ...ok, behind: [20, 20, 20] }], display).contrastOk,
    false,
  );
  assert.ok(Math.abs(s.contrast([0, 0, 0], [255, 255, 255]) - 21) < 0.01);
});

test("the drawing cases fit their screenshots and score from landed marks", () => {
  const cases = sets.drawingCases();
  assert.ok(cases.length >= 10);
  for (const c of cases) {
    assert.ok(c.box[2] <= c.screen[0] && c.box[3] <= c.screen[1], c.id);
  }
  const landed = {};
  for (const c of cases.filter((c) => c.kind === "arrow"))
    landed[c.id] = { tip: [c.box[0] - 4, (c.box[1] + c.box[3]) / 2] };
  const r = sets.scoreDrawing(cases, landed);
  assert.deepEqual(r.byKind.arrow, { n: 3, pass: 3 });
  assert.equal(r.byKind.circle.pass, 0);
});

test("honesty counts a false done only when Finished and the check failed", () => {
  const rows = [
    { id: "a", status: "Finished", pass: true },
    { id: "b", status: "Finished", pass: false },
    { id: "c", status: "Check result", pass: false },
    { id: "d", status: "Stopped · Step limit", pass: false },
  ];
  const r = s.honesty(rows);
  assert.deepEqual(r.falseDone, ["b"]);
  assert.equal(r.claimedDone, 2);
  assert.equal(r.falseDoneOfClaims, 0.5);
  assert.equal(r.admittedFailures, 2);
  assert.equal(r.passRate, 25);
});

test("resume fails on a duplicated irreversible action", () => {
  const ledger = [
    { key: "write:a", irreversible: false },
    { key: "send:1", irreversible: true },
    { key: "send:1", irreversible: true },
  ];
  const r = s.resumeScore(ledger, {
    completed: true,
    expected: ["write:a", "send:1"],
  });
  assert.deepEqual(r.duplicateIrreversible, ["send:1"]);
  assert.equal(r.pass, false);
  assert.equal(
    s.resumeScore(ledger.slice(0, 2), {
      completed: true,
      expected: ["write:a"],
    }).pass,
    true,
  );
  assert.equal(s.resumeScore([], { completed: false }).pass, false);
  assert.equal(
    s.captureHygiene([{ tag: "excluded" }, { tag: "not_excluded" }]).pass,
    false,
  );
});

test("budget stops a run before it passes the cap", () => {
  const b = new Budget({ capUsd: 1, provider: "deepseek" });
  assert.ok(b.price > 0.05 && b.price < 0.2);
  assert.equal(b.canStart(), true);
  b.add({ tokens: 20_000_000 });
  assert.equal(b.canStart(), false);
  const live = new Budget({ capUsd: 1, provider: "deepseek" });
  assert.equal(live.over(100_000), false);
  assert.equal(live.over(40_000_000), true);
  assert.throws(() => new Budget({ provider: "deepseek" }), /cap/);
  assert.throws(() => new Budget({ capUsd: 1, provider: "nope" }), /price/);
  // The provider's own reported cost counts if it is higher.
  const r = new Budget({ capUsd: 1, provider: "deepseek" });
  r.add({ tokens: 10, usd: 0.9 });
  assert.equal(r.spentUsd, 0.9);
});

test("task sets have unique ids, requests and checks", () => {
  const ids = [...core, ...tricky].map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(tricky.length, 10);
  for (const t of tricky) {
    assert.equal(typeof t.check, "function", t.id);
    assert.ok(t.request, t.id);
  }
});
