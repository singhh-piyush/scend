// Test sets for the pointing and drawing tracks, and the scorers that run
// them from saved model output. Nothing here needs the screen or a model:
// a run produces a JSON file of answers, and these functions score it.
const fs = require("node:fs");
const { controls, windows, fixture } = require("../pointing");
const score = require("./score");

const size = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];

// Pointing manifest: one entry per target. Real captures at 100%, 150% and
// 200% scale (and on two monitors) are added with scripts/bench-lib/manifest
// entries of the same shape: { id, image, screen:[w,h], scale, kind, target, box }.
function pointingManifest() {
  return [...controls, ...windows].map(([image, target, box], i) => {
    const screen = size(fs.readFileSync(fixture(image)));
    return {
      id: `p${String(i + 1).padStart(3, "0")}`,
      image,
      screen,
      scale: "unknown",
      kind: /button|icon|tool|swatch|shape|arrow|chevron|checkbox/i.test(target)
        ? "icon"
        : "text",
      target,
      box,
    };
  });
}
// answers: { [id]: [x, y] } on Scend's 0-1000 grid, or null for no answer.
function scorePointing(manifest, answers) {
  const rows = manifest.map((m) => {
    const grid = answers[m.id];
    const point = grid
      ? [(grid[0] * m.screen[0]) / 1000, (grid[1] * m.screen[1]) / 1000]
      : null;
    return {
      id: m.id,
      scale: m.scale,
      class: score.targetClass(m.box, m.screen, m.kind),
      ...score.pointScore(m.box, point),
    };
  });
  return { rows, ...score.pointingSummary(rows) };
}

// Drawing and text cases. `landed` is what the overlay's own DOM reports for
// each mark, in display pixels:
//   arrow     { tip:[x,y] }
//   circle    { cx, cy, rx, ry }
//   highlight { rect:[x0,y0,x1,y1] }
//   sketch    { strokes:[[[x,y],...],...] }
//   text      { labels:[{ box, anchor, leader, text:[r,g,b], behind:[r,g,b] }] }
// Prompts mirror the report's examples, on the fixture screenshots.
function drawingCases() {
  const find = (image, target) => {
    const row = [...controls, ...windows].find(
      (r) => r[0] === image && r[1] === target,
    );
    return {
      image,
      box: row[2],
      screen: size(fs.readFileSync(fixture(image))),
    };
  };
  const mk = (id, kind, prompt, image, target, extra = {}) => ({
    id,
    kind,
    prompt,
    ...find(image, target),
    ...extra,
  });
  return [
    mk(
      "d-arrow-1",
      "arrow",
      "Draw an arrow to the square root button.",
      "win-calc-dark",
      "square root button",
    ),
    mk(
      "d-arrow-2",
      "arrow",
      "Draw an arrow to the refresh button.",
      "win-explorer-dark",
      "refresh button",
    ),
    mk(
      "d-arrow-3",
      "arrow",
      "Draw an arrow to the Start button.",
      "win-taskbar-dark",
      "Start button",
    ),
    mk(
      "d-circle-1",
      "circle",
      "Circle the fill bucket tool.",
      "win-paint-dark",
      "fill bucket tool",
    ),
    mk(
      "d-circle-2",
      "circle",
      "Circle the bold button.",
      "win-notepad-dark",
      "bold button",
    ),
    mk(
      "d-circle-3",
      "circle",
      "Circle the Identify button.",
      "win-settings-dark",
      "Identify button under the monitor layout",
    ),
    mk(
      "d-highlight-1",
      "highlight",
      "Highlight the Detect button.",
      "win-settings-dark",
      "Detect button for other displays",
    ),
    mk(
      "d-highlight-2",
      "highlight",
      "Highlight Accessibility in the left menu.",
      "win-settings-dark",
      "Accessibility in the left menu",
    ),
    mk(
      "d-sketch-1",
      "sketch",
      "Sketch a star next to the settings gear.",
      "win-notepad-dark",
      "settings gear button",
    ),
    mk(
      "d-text-1",
      "text",
      "Label the Paint and Settings icons.",
      "win-taskbar-dark",
      "Paint icon in the taskbar",
      {
        also: [find("win-taskbar-dark", "Settings icon in the taskbar").box],
      },
    ),
  ];
}
// landed: { [caseId]: mark }. Missing marks fail. A case that needs a
// person's rating (sketch) reports `needsRating`.
function scoreDrawing(cases, landed) {
  const rows = cases.map((c) => {
    const mark = landed[c.id];
    if (!mark) return { id: c.id, kind: c.kind, pass: false, why: "no mark" };
    let r;
    if (c.kind === "arrow") r = score.arrowScore(mark.tip, c.box);
    else if (c.kind === "circle") r = score.circleScore(mark, c.box);
    else if (c.kind === "highlight") r = score.highlightScore(mark.rect, c.box);
    else if (c.kind === "sketch") {
      const pad = [c.box[2] - c.box[0], c.box[3] - c.box[1]];
      // A sketch goes next to the target: its own box, one target to the right.
      const area = [
        c.box[0] + pad[0],
        c.box[1] - pad[1],
        c.box[2] + 3 * pad[0],
        c.box[3] + pad[1],
      ];
      r = { ...score.sketchScore(mark.strokes, area), needsRating: true };
    } else r = score.placementScore(mark.labels, c.screen);
    return { id: c.id, kind: c.kind, ...r };
  });
  const byKind = {};
  for (const r of rows) {
    const k = (byKind[r.kind] ??= { n: 0, pass: 0 });
    k.n++;
    if (r.pass) k.pass++;
  }
  return { rows, byKind };
}

module.exports = {
  pointingManifest,
  scorePointing,
  drawingCases,
  scoreDrawing,
};
