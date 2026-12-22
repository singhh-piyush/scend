const test = require("node:test");
const assert = require("node:assert/strict");
const { balance, timing, reaches, heights, pieces } = require("../app/drop");
const { wrap } = require("../app/narrate-view");
const measure = (t) => t.length * 10;

test("the background is only as wide as the words need", () => {
  const text = "Pick PDF, then save it to Downloads. I'll wait here.";
  const greedy = wrap(text, 420, measure);
  const lines = balance(text, 420, measure, wrap);
  const widest = (list) => Math.max(...list.map(measure));
  assert.equal(lines.length, greedy.length);
  assert(widest(lines) < widest(greedy));
  assert.equal(lines.join(" "), text);
  // One line stays one line, and the person's own line breaks stay.
  assert.deepEqual(balance("Click Export", 420, measure, wrap), [
    "Click Export",
  ]);
  assert.deepEqual(balance("To do:\nSave\nSend", 420, measure, wrap), [
    "To do:",
    "Save",
    "Send",
  ]);
});

test("evening out the lines never breaks a word that fits", () => {
  for (const text of [
    "a internationalisation b",
    "it is an extraordinarily long word",
    "one two three four five six seven eight nine ten",
  ])
    for (let max = 200; max <= 420; max += 10)
      assert.equal(balance(text, max, measure, wrap).join(" "), text);
});

test("lines follow each other, and long text still ends in good time", () => {
  const short = timing([100, 200]);
  assert.deepEqual(short[0], { at: 130, ms: 300 });
  assert(short[1].at > short[0].at && short[1].at < 130 + 300);
  const long = timing(Array(12).fill(400));
  assert(Math.abs(long.at(-1).at + long.at(-1).ms - 2330) < 1);
  const { frames, total } = heights(long, 24, 9);
  assert(total > 2000);
  assert.equal(frames[0].height, "42px");
  assert.equal(frames.at(-1).height, 24 * 12 + 18 + "px");
  for (let i = 1; i < frames.length; i++)
    assert(frames[i].offset >= frames[i - 1].offset && frames[i].offset <= 1);
});

test("a word rises when the box reaches it", () => {
  assert(reaches(0) < 0.01);
  assert(Math.abs(reaches(0.5) - 0.5) < 0.001);
  assert(reaches(1) > 0.99);
  for (let i = 1; i <= 20; i++) assert(reaches(i / 20) > reaches((i - 1) / 20));
});

test("pieces join back into the line, also without spaces", () => {
  for (const line of [
    "Click  Export now",
    "点击导出按钮 PDF 文件",
    "내보내기 클릭",
    " ",
  ])
    assert.equal(pieces(line).join(""), line);
  assert.deepEqual(pieces("Save it"), ["Save ", "it"]);
  assert(pieces("点击导出按钮").length === 3);
});
