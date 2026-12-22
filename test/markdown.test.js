const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { marked } = require("marked");
const markdown = require("../app/markdown");
const { BOLD, ITALIC, CODE, inline, parse, plain, settle } = markdown;
const { wrap, wrapRich, balanceRich } = require("../app/narrate-view");
const { balance } = require("../app/drop");

// A small DOM that only knows what the views use. Setting innerHTML fails
// the test: model text must only ever be set as text.
class Node {
  constructor(tag, text) {
    this.tagName = tag;
    this.nodeText = text;
    this.children = [];
    this.className = "";
    this.style = { setProperty() {} };
    this.attributes = {};
    this.dataset = {};
    const names = new Set();
    this.classList = {
      add: (n) => names.add(n),
      remove: (n) => names.delete(n),
      toggle: (n, on = !names.has(n)) => (on ? names.add(n) : names.delete(n)),
      contains: (n) => names.has(n),
    };
  }
  get childNodes() {
    return this.children;
  }
  append(...nodes) {
    for (const n of nodes)
      this.children.push(typeof n === "string" ? new Node("#text", n) : n);
  }
  before() {}
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  get textContent() {
    return this.tagName === "#text"
      ? this.nodeText
      : this.children.map((c) => c.textContent).join("");
  }
  set textContent(value) {
    this.children = value ? [new Node("#text", String(value))] : [];
  }
  set innerHTML(value) {
    throw Error("innerHTML was set: " + value);
  }
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
  addEventListener() {}
}
const fakeDocument = (ids = {}) => ({
  createElement: (tag) => new Node(tag),
  createTextNode: (text) => new Node("#text", text),
  getElementById: (id) => (ids[id] ??= new Node("div")),
  documentElement: new Node("html"),
  body: new Node("body"),
});
// Elements as [tag, class, text] trees, text nodes as their text.
const shape = (n) =>
  n.tagName === "#text"
    ? n.nodeText
    : [n.tagName, n.className, ...n.children.map(shape)];

const text = (runs) => runs.map((r) => r.text).join("");

test("bold, italic and code become styled runs without their markers", () => {
  assert.deepEqual(inline("**Prophase:** Chromosomes condense"), [
    { text: "Prophase:", style: BOLD },
    { text: " Chromosomes condense", style: 0 },
  ]);
  assert.deepEqual(inline("Some *italic*, _also_ and __bold__"), [
    { text: "Some ", style: 0 },
    { text: "italic", style: ITALIC },
    { text: ", ", style: 0 },
    { text: "also", style: ITALIC },
    { text: " and ", style: 0 },
    { text: "bold", style: BOLD },
  ]);
  assert.deepEqual(inline("***both*** then `npm run check`"), [
    { text: "both", style: BOLD | ITALIC },
    { text: " then ", style: 0 },
    { text: "npm run check", style: CODE },
  ]);
  // Code keeps what it holds as written.
  assert.deepEqual(inline("`**not bold**`"), [
    { text: "**not bold**", style: CODE },
  ]);
  assert.deepEqual(inline("``a ` b``"), [{ text: "a ` b", style: CODE }]);
});

test("text that only looks like markers stays as written", () => {
  for (const words of [
    "snake_case_name",
    "5*3 = 15",
    "2 * 3 = 6",
    "a * b * c",
    "see [1] and [2] here",
    "C:\\Users\\me",
    "50% off",
  ])
    assert.equal(text(inline(words)), words);
  assert.equal(text(inline("a \\*literal\\* star")), "a *literal* star");
});

test("links, images and autolinks show only their words", () => {
  assert.equal(
    text(inline("Read [the **docs**](https://example.com/a_(b)) first")),
    "Read the docs first",
  );
  assert.deepEqual(inline("[**bold link**](https://x.y)"), [
    { text: "bold link", style: BOLD },
  ]);
  assert.equal(text(inline("![a chart](chart.png)")), "a chart");
  assert.equal(
    text(inline("Mail <mailto:a@b.c> or <https://example.com>")),
    "Mail mailto:a@b.c or https://example.com",
  );
});

test("HTML in the model's text is only ever text", () => {
  const evil = '<img src=x onerror="alert(1)"> <b>hi</b> <script>x</script>';
  assert.equal(text(inline(evil)), evil);
  assert.equal(plain("- " + evil), "• " + evil);
});

test("headings, bullets and numbered items", () => {
  assert.deepEqual(
    parse(
      "## Mitosis\n- **Prophase:** condense\n* two\n+ three\n3. Third\n10) Tenth\n  - nested\n---\nplain",
    ),
    [
      {
        runs: [{ text: "Mitosis", style: BOLD }],
        marker: "",
        depth: 0,
        heading: true,
      },
      {
        runs: [
          { text: "Prophase:", style: BOLD },
          { text: " condense", style: 0 },
        ],
        marker: "•",
        depth: 0,
      },
      { runs: [{ text: "two", style: 0 }], marker: "•", depth: 0 },
      { runs: [{ text: "three", style: 0 }], marker: "•", depth: 0 },
      { runs: [{ text: "Third", style: 0 }], marker: "3.", depth: 0 },
      { runs: [{ text: "Tenth", style: 0 }], marker: "10)", depth: 0 },
      { runs: [{ text: "nested", style: 0 }], marker: "•", depth: 1 },
      { runs: [{ text: "plain", style: 0 }], marker: "", depth: 0 },
    ],
  );
  assert.equal(plain("# Title #\n1. One\n- **Two**"), "Title\n1. One\n• Two");
  // Not a heading or a list without the space.
  assert.equal(
    plain("#hashtag\n-5 degrees\n2026.12"),
    "#hashtag\n-5 degrees\n2026.12",
  );
});

// Every way a text can be cut while it arrives.
const prefixes = (s) => [...s].map((_, i) => s.slice(0, i + 1));
// A line's characters with their style, the marker first.
function chars(para) {
  const lead = [...(para.marker ? para.marker + " " : "")].map((ch) => [
    ch,
    "marker",
  ]);
  return lead.concat(
    para.runs.flatMap((r) => [...r.text].map((ch) => [ch, r.style])),
  );
}

test("text arriving in pieces never shows a marker it hides later", () => {
  const samples = [
    "- **Prophase:** Chromosomes condense\n- **Metaphase:** They line up",
    "## Next steps\n1. Open *Settings*\n2. Run `npm run check`, then **restart**",
    "Read [the docs](https://example.com/guide) and _then_ try ***both*** here.",
    "Use __Ctrl+S__ to save, and `a*b` stays code. 5*3 = 15, not *4*.",
  ];
  for (const final of samples) {
    const whole = parse(final);
    for (const part of prefixes(final)) {
      const shown = parse(part);
      // Finished lines never change.
      for (let i = 0; i < shown.length - 1; i++)
        assert.deepEqual(shown[i], whole[i], part);
      const last = chars(shown[shown.length - 1] || { runs: [], marker: "" });
      const goal = chars(whole[shown.length - 1]);
      const words = last.map(([ch]) => ch).join("");
      const target = goal.map(([ch]) => ch).join("");
      // What shows is the start of the finished line, so no "*" or "`"
      // appears for a moment. Numbers that become a list's marker are the
      // only exception: "1" is a number until its "." arrives.
      if (/^\d+$/.test(words)) continue;
      assert.ok(target.startsWith(words), `${JSON.stringify(part)}: ${words}`);
      // And each word already has the style it ends with.
      last.forEach(([, style], i) =>
        assert.equal(style, goal[i][1], `${JSON.stringify(part)} at ${i}`),
      );
    }
  }
});

test("an unfinished marker styles the rest of its line", () => {
  assert.deepEqual(parse("- **Pro")[0].runs, [{ text: "Pro", style: BOLD }]);
  assert.deepEqual(inline("**Prophase:*"), [
    { text: "Prophase:", style: BOLD },
  ]);
  assert.deepEqual(inline("Run `npm ru"), [
    { text: "Run ", style: 0 },
    { text: "npm ru", style: CODE },
  ]);
  assert.equal(text(inline("text **")), "text ");
  assert.equal(text(inline("See [the do")), "See the do");
  assert.equal(text(inline("See [the docs](https://exa")), "See the docs");
  assert.deepEqual(parse("##"), [
    { runs: [], marker: "", depth: 0, heading: true },
  ]);
  assert.deepEqual(parse("-"), [{ runs: [], marker: "•", depth: 0 }]);
});

// The words of a reply as the app window shows them (reply.js uses marked).
const shown = (source) =>
  marked
    .parse(source, { gfm: true, breaks: true })
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

test("a streaming reply settles its open markers instead of showing them", () => {
  const samples = [
    "Here is the plan:\n\n- **Prophase:** Chromosomes condense\n- **Metaphase:** They line up\n\nRun `npm run check` and read [the guide](https://example.com/guide).",
    "## Summary\n\nThe *quick* fix is __done__; ***both*** work.\n\n```js\nconst a = 1 * 2;\n```\n\nDone.",
  ];
  for (const final of samples) {
    const marks = (s) => (s.match(/[*`_\[\]]/g) || []).length;
    const most = marks(shown(final));
    for (const part of prefixes(final))
      assert.ok(
        marks(shown(settle(part))) <= most,
        `${JSON.stringify(part)} -> ${JSON.stringify(settle(part))}`,
      );
    // A finished reply is left as written.
    assert.equal(shown(settle(final)), shown(final));
  }
  assert.equal(settle("Hello *wor"), "Hello *wor*");
  assert.equal(settle("**two "), "**two** ");
  assert.equal(settle("- **"), "- ");
  assert.equal(settle("* "), "* ");
  assert.equal(settle("See [docs](https://ex"), "See [docs]()");
  assert.equal(settle("```js\nconst a = 1 *"), "```js\nconst a = 1 *");
});

// One unit per character, bold a little wider and code padded by 2.
const measure = (t) => [...t].length * 10;
const width = (segs) =>
  segs.reduce(
    (sum, s) =>
      sum +
      [...s.text].length * (s.style & BOLD ? 11 : 10) +
      (s.style & CODE ? 2 : 0),
    0,
  );
const lineText = (l) => l.segs.map((s) => s.text).join("");

test("plain narration breaks into the same lines as before", () => {
  const words = "a bb ccc dddd eeeee ffffff g hh iiiiiiiiiiiiiiiiiiii".split(
    " ",
  );
  let seed = 7;
  const next = () => (seed = (seed * 48271) % 2147483647);
  for (let n = 0; n < 300; n++) {
    const count = 1 + (next() % 14);
    const parts = [];
    for (let i = 0; i < count; i++)
      parts.push(words[next() % words.length] + (next() % 5 ? " " : "\n"));
    const sample = parts.join("").trim();
    const max = 30 + (next() % 200);
    const paras = sample.split("\n").map((line) => ({
      runs: line ? [{ text: line, style: 0 }] : [],
      marker: "",
      depth: 0,
    }));
    assert.deepEqual(
      wrapRich(paras, max, width).map(lineText),
      wrap(sample, max, measure),
      `${JSON.stringify(sample)} at ${max}`,
    );
    assert.deepEqual(
      balanceRich(paras, max, width).map(lineText),
      balance(sample, max, measure, wrap),
      `${JSON.stringify(sample)} at ${max}`,
    );
  }
});

test("a list item's later lines start under its words", () => {
  const lines = wrapRich(
    parse("- **Prophase:** Chromosomes condense"),
    160,
    width,
  );
  assert.deepEqual(
    lines.map((l) => [l.indent, l.segs]),
    [
      [
        0,
        [
          { text: "• ", style: 8 },
          { text: "Prophase:", style: BOLD },
        ],
      ],
      [20, [{ text: "Chromosomes", style: 0 }]],
      [20, [{ text: "condense", style: 0 }]],
    ],
  );
  // Bold words take their own width: the same words in plain fit one line.
  assert.equal(wrapRich(parse("**abcdefghij**"), 100, width).length, 2);
  assert.equal(wrapRich(parse("abcdefghij"), 100, width).length, 1);
});

test("narration lines are built from text nodes only", () => {
  const before = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const { layLines } = require("../app/drop");
    const el = new Node("div");
    const evil = "<img src=x onerror=alert(1)>";
    const { box } = layLines(el, [
      {
        indent: 20,
        segs: [
          { text: "• ", cls: "mk", whole: true },
          { text: "Bold words ", cls: "b" },
          { text: "npm run", cls: "c", whole: true },
        ],
      },
      { indent: 0, segs: [{ text: evil, cls: "" }] },
      "plain line",
    ]);
    assert.deepEqual(shape(box), [
      "div",
      "lines",
      [
        "span",
        "ln",
        ["span", "mk", "• "],
        ["span", "b", "Bold "],
        ["span", "b", "words "],
        ["span", "c", "npm run"],
      ],
      [
        "span",
        "ln",
        ["span", "", "<img "],
        ["span", "", "src=x "],
        ["span", "", "onerror=alert(1)>"],
      ],
      ["span", "ln", ["span", "", "plain "], ["span", "", "line"]],
    ]);
    assert.equal(box.children[0].style.paddingInlineStart, "20px");
  } finally {
    globalThis.document = before;
  }
});

test("a follow-up question shows its Markdown as text", async () => {
  const ids = {};
  const handlers = {};
  const sandbox = {
    require: (name) => {
      assert.equal(name, "electron");
      return {
        ipcRenderer: {
          on: (event, fn) => (handlers[event] = fn),
          once: (event, fn) => (handlers[event] = fn),
          send() {},
        },
      };
    },
    document: fakeDocument(ids),
    requestAnimationFrame: (fn) => fn(),
    addEventListener() {},
    getComputedStyle: () => ({}),
    innerWidth: 400,
    innerHeight: 300,
  };
  vm.runInNewContext(
    fs.readFileSync(
      path.join(__dirname, "..", "app", "controls", "review-preload.js"),
      "utf8",
    ),
    sandbox,
  );
  const evil = "<b onclick=x>";
  await handlers.proposal(null, {
    locale: "en",
    action: "Open **Downloads** or `Desktop`? " + evil,
    actionRuns: inline("Open **Downloads** or `Desktop`? " + evil),
    answers: {
      options: [
        {
          label: "**Downloads**",
          labelRuns: inline("**Downloads**"),
          detail: "The *usual* place",
          detailRuns: inline("The *usual* place"),
        },
        { label: "Desktop", labelRuns: inline("Desktop") },
      ],
    },
  });
  assert.deepEqual(shape(ids.action).slice(2), [
    "Open ",
    ["strong", "", "Downloads"],
    " or ",
    ["code", "", "Desktop"],
    "? " + evil,
  ]);
  assert.deepEqual(shape(ids.choices.children[0]).slice(2), [
    ["b", "", ["strong", "", "Downloads"]],
    ["small", "", "The ", ["em", "", "usual"], " place"],
  ]);
});

test("an approval card's words are never read as Markdown", async () => {
  const ids = {};
  const handlers = {};
  vm.runInNewContext(
    fs.readFileSync(
      path.join(__dirname, "..", "app", "controls", "review-preload.js"),
      "utf8",
    ),
    {
      require: () => ({
        ipcRenderer: {
          on: (e, fn) => (handlers[e] = fn),
          once: (e, fn) => (handlers[e] = fn),
          send() {},
        },
      }),
      document: fakeDocument(ids),
      requestAnimationFrame: (fn) => fn(),
      addEventListener() {},
    },
  );
  // A target's name comes from another app; no runs are sent for it.
  await handlers.proposal(null, { locale: "en", action: 'Click "**Save**"' });
  assert.equal(ids.action.textContent, 'Click "**Save**"');
  // Runs that aren't runs of text fall back to the words.
  await handlers.proposal(null, {
    locale: "en",
    action: "Pick one",
    actionRuns: [{ html: "<b>x</b>" }],
  });
  assert.deepEqual(shape(ids.action).slice(2), ["Pick one"]);
});
