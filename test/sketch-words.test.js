const test = require("node:test");
const assert = require("node:assert/strict");
const { fitWords, arrange } = require("../app/sketch-words");

const measure = (text, size) => text.length * size * 0.55;
const frame = { x: 0, y: 0, width: 500, height: 500 };
const cells = [0, 1, 2, 3].map((i) => ({
  x: 20 + i * 95,
  y: 200,
  width: 75,
  height: 95,
}));
const hit = (a, b) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
const at = (text, i, y, size) => ({ text, x: 57 + i * 95, y, size });

test("names of columns shrink together and stay over their column", () => {
  // Terra's second mitosis: large names, two lines under each cell, letters
  // for the chromosomes that are wider than the cell.
  const names = ["Prophase", "Metaphase", "Anaphase", "Two cells"];
  const first = ["Chromosomes", "Line up in", "Copies pull", "New nuclei"];
  const second = ["condense", "the middle", "apart", "and cells form"];
  const texts = [
    ...names.map((t, i) => at(t, i, 170, 32)),
    ...first.map((t, i) => at(t, i, 325, 32)),
    ...second.map((t, i) => at(t, i, 360, 32)),
  ];
  const signs = ["X X", "X X", "< >", "I I"].map((t, i) => at(t, i, 245, 73));
  const boxes = arrange([...texts, ...signs], cells, frame, measure);
  const words = boxes.slice(0, 12);
  words.forEach((b, i) => {
    assert.ok(b.size >= 12);
    assert.equal(b.size, words[0].size);
    assert.ok(Math.abs(b.x + b.width / 2 - texts[i].x) < 12, texts[i].text);
    for (const o of [...boxes.slice(i + 1), ...cells])
      assert.ok(!hit(b, o), texts[i].text);
  });
  boxes.slice(12).forEach((b, i) => {
    assert.ok(b.x >= cells[i].x && b.x + b.width <= cells[i].x + 75);
    assert.ok(b.y >= 200 && b.y + b.height <= 295);
  });
});

test("words with room keep their size, and their x can be their start", () => {
  const cell = { x: 25, y: 50, width: 180, height: 85 };
  const text = { text: "Prophase: DNA condenses", y: 90, size: 20 };
  // Read as a middle it would lie across the cell.
  const [start] = arrange([{ ...text, x: 225 }], [cell], frame, measure);
  assert.deepEqual([start.x, start.size], [225, 20]);
  const [mid] = arrange([{ ...text, x: 350 }], [cell], frame, measure);
  assert.equal(mid.x + mid.width / 2, 350);
  // The model's own word is not second-guessed.
  const [said] = arrange(
    [{ ...text, y: 300, x: 250, align: "left" }],
    [cell],
    frame,
    measure,
  );
  assert.equal(said.x, 250);
});

test("words on a button go on more lines instead of getting tiny", () => {
  const long = "Chromosomes line up at the equator";
  const fit = fitWords(long, 20, 130, 100, measure);
  assert.equal(fit.lines.join(" "), long);
  assert.ok(fit.lines.length > 1 && fit.size >= 12 && fit.width <= 130);
  assert.deepEqual(fitWords("Cell", 20, 120, 40, measure).lines, ["Cell"]);
  assert.ok(fitWords("染色体排列在细胞中央", 20, 60, 90, measure).width <= 60);
});

test("letters alone in a shape about their size go in its middle", () => {
  const cell = { x: 100, y: 100, width: 120, height: 60 };
  const mark = { text: "XX", x: 120, y: 120, size: 24 };
  const [b] = arrange([mark], [cell], frame, measure);
  assert.equal(b.x + b.width / 2, 160);
  assert.equal(b.y + b.height / 2, 130);
});
