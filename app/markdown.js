// Simple Markdown for short text the model writes: narration blocks and the
// answer under the bar (narrate-view.js), follow-up questions (review card)
// and the bar's tooltip. Parsing only: the result is plain strings with
// style flags, which the views set with textContent. No HTML is ever made
// from model text, and links show only their words.
//
// Supported: **bold**, __bold__, *italic*, _italic_, `code`, # headings,
// - * + bullets and 1. numbered items, | tables |, [links](url),
// <https://autolinks> and backslash escapes. Anything else stays as written.
//
// The text is finished: a marker nothing closes stays as written, as in
// CommonMark, so "Delete all *.tmp files" and "C:\" keep every character.
// Only the answer on Home streams, and settle() handles it while it does.
(() => {
  const BOLD = 1,
    ITALIC = 2,
    CODE = 4;

  const SPACE = /\s/u;
  const PUNCT = /[\p{P}\p{S}]/u;
  const ESCAPABLE = /[!-/:-@[-`{-~]/;

  // A line's inline text as runs, [{ text, style }]. Adjacent runs never share
  // a style.
  function inline(source) {
    return runs(pair(tokens(String(source ?? ""))));
  }

  // Code spans, links and escapes first, then emphasis delimiters.
  function tokens(src) {
    const out = [];
    let text = "";
    const flush = () => {
      if (text) out.push({ text, style: 0 });
      text = "";
    };
    const at = (i) => (i < 0 || i >= src.length ? " " : src[i]);
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === "\\" && ESCAPABLE.test(at(i + 1))) {
        text += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === "`") {
        let n = 1;
        while (src[i + n] === "`") n++;
        const fence = "`".repeat(n);
        let end = i + n;
        for (;;) {
          end = src.indexOf(fence, end);
          if (end < 0 || src[end + n] !== "`") break;
          while (src[end] === "`") end++;
        }
        // Unclosed: the backticks are text.
        if (end < 0) {
          text += fence;
          i += n;
          continue;
        }
        flush();
        let code = src.slice(i + n, end);
        if (/^ .*[^ ].* $/su.test(code)) code = code.slice(1, -1);
        if (code) out.push({ text: code, style: CODE });
        i = end + n;
        continue;
      }
      if (ch === "<") {
        const auto = /^<((?:https?|mailto):[^\s<>]+)>/i.exec(src.slice(i));
        if (auto) {
          text += auto[1];
          i += auto[0].length;
          continue;
        }
      }
      if (ch === "[" || (ch === "!" && src[i + 1] === "[")) {
        const link = linkAt(src, ch === "!" ? i + 1 : i);
        if (link) {
          flush();
          out.push(...tokens(link.label));
          i = link.end;
          continue;
        }
      }
      if (ch === "*" || ch === "_") {
        let n = 1;
        while (src[i + n] === ch) n++;
        const before = at(i - 1),
          after = at(i + n);
        const left =
          !SPACE.test(after) &&
          (!PUNCT.test(after) || SPACE.test(before) || PUNCT.test(before));
        const right =
          !SPACE.test(before) &&
          (!PUNCT.test(before) || SPACE.test(after) || PUNCT.test(after));
        flush();
        out.push({
          delim: ch,
          length: n,
          size: n,
          open: ch === "*" ? left : left && (!right || PUNCT.test(before)),
          close: ch === "*" ? right : right && (!left || PUNCT.test(after)),
          style: 0,
        });
        i += n;
        continue;
      }
      text += ch;
      i++;
    }
    flush();
    return out;
  }

  // [label](url) shows only its words. Anything less, such as [1] or
  // arr[i, stays as written.
  function linkAt(src, start) {
    let depth = 0,
      i = start;
    for (; i < src.length; i++) {
      if (src[i] === "\\") i++;
      else if (src[i] === "[") depth++;
      else if (src[i] === "]" && --depth === 0) break;
    }
    if (i >= src.length || src[i + 1] !== "(") return null;
    const label = src.slice(start + 1, i);
    let parens = 0,
      j = i + 1;
    for (; j < src.length; j++) {
      if (src[j] === "\\") j++;
      else if (src[j] === "(") parens++;
      else if (src[j] === ")" && --parens === 0) break;
    }
    return j < src.length ? { label, end: j + 1 } : null;
  }

  // Pair delimiters the CommonMark way (closest opener, ** before *).
  function pair(list) {
    for (let c = 0; c < list.length; c++) {
      const closer = list[c];
      while (closer.delim && closer.close && closer.length) {
        let o = c - 1;
        for (; o >= 0; o--) {
          const opener = list[o];
          if (
            opener.delim !== closer.delim ||
            !opener.open ||
            !opener.length ||
            // The rule of three, so ***a** and *a**b* pair as expected.
            ((opener.close || closer.open) &&
              (opener.size + closer.size) % 3 === 0 &&
              (opener.size % 3 || closer.size % 3))
          )
            continue;
          break;
        }
        if (o < 0) break;
        const opener = list[o];
        const use = opener.length >= 2 && closer.length >= 2 ? 2 : 1;
        opener.length -= use;
        closer.length -= use;
        for (let k = o + 1; k < c; k++) {
          list[k].style |= use === 2 ? BOLD : ITALIC;
          // Markers between a pair can no longer pair with anything outside.
          if (list[k].delim) list[k].open = list[k].close = false;
        }
      }
    }
    return list;
  }

  function runs(list) {
    const out = [];
    for (const t of list) {
      const text = t.delim ? t.delim.repeat(t.length) : t.text;
      if (!text) continue;
      const last = out[out.length - 1];
      if (last && last.style === t.style) last.text += text;
      else out.push({ text, style: t.style });
    }
    return out;
  }

  // A table row's cells. A bar in code or after a backslash is text.
  function cellsOf(line) {
    const cells = [""];
    const bare = line.trim().replace(/^\|/, "");
    for (const part of bare.match(/\\[^]|(`+)[^]*?\1|[^]/g) || [])
      if (part === "|") cells.push("");
      else cells[cells.length - 1] += part === "\\|" ? "|" : part;
    if (cells.length > 1 && !cells.at(-1).trim()) cells.pop();
    return cells.map((cell) => cell.trim());
  }
  const RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
  // The table that starts at a line, as its rows, or null. As in GitHub's
  // Markdown, the line of dashes has a cell for each heading. Each row is a
  // paragraph too, "a · b · c", for where the columns don't fit.
  function tableAt(lines, i) {
    if (!lines[i].includes("|") || !lines[i + 1]?.includes("|")) return null;
    if (!RULE.test(lines[i + 1])) return null;
    const head = cellsOf(lines[i]),
      rule = cellsOf(lines[i + 1]);
    if (head.length !== rule.length) return null;
    let end = i + 2;
    while (end < lines.length && lines[end].includes("|")) end++;
    const table = {
      right: rule.map((cell) => /[^:]:$/.test(cell)),
      rows: [head, ...lines.slice(i + 2, end).map(cellsOf)].map((row, n) =>
        head.map((_, c) =>
          inline(row[c] || "").map((r) =>
            n ? r : { ...r, style: r.style | BOLD },
          ),
        ),
      ),
    };
    const paras = table.rows.map((cells) => ({
      runs: cells
        .filter((cell) => cell.length)
        .flatMap((cell, c) =>
          c ? [{ text: " · ", style: 0 }, ...cell] : cell,
        ),
      marker: "",
      depth: 0,
      cells,
      table,
    }));
    return { paras, end };
  }

  // Each line as a paragraph: { runs, marker, depth, heading }. `marker` is
  // "•" for a bullet, the number as written ("3.") for a numbered item, and
  // "" otherwise. A heading's words are bold. A lone "-" or "##" is an
  // empty item or heading, as in CommonMark. A table's row also has its
  // `cells` and its `table`.
  function parse(text) {
    const out = [];
    const lines = String(text ?? "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const table = tableAt(lines, i);
      if (table) {
        out.push(...table.paras);
        i = table.end - 1;
        continue;
      }
      const raw = lines[i];
      const indent = /^[ \t]*/.exec(raw)[0].length;
      const line = raw.slice(indent);
      const depth = indent ? 1 : 0;
      let m;
      if ((m = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line))) {
        const words = inline(m[2] || "").map((r) => ({
          ...r,
          style: r.style | BOLD,
        }));
        out.push({ runs: words, marker: "", depth: 0, heading: true });
      } else if (/^([-*_])[ \t]*(?:\1[ \t]*){2,}$/.test(line)) {
        // A rule: a line of its own, with nothing to show.
        continue;
      } else if ((m = /^[-*+](?:[ \t]+(.*))?$/.exec(line)))
        out.push({ runs: inline(m[1] || ""), marker: "•", depth });
      else if ((m = /^(\d{1,9})([.)])(?:[ \t]+(.*))?$/.exec(line)))
        out.push({ runs: inline(m[3] || ""), marker: m[1] + m[2], depth });
      else out.push({ runs: inline(line), marker: "", depth });
    }
    return out;
  }

  // The words alone, one line per paragraph, bullets as "•".
  function plain(text) {
    return parse(text)
      .map(
        (p) =>
          (p.depth ? "  " : "") +
          (p.marker ? p.marker + " " : "") +
          p.runs.map((r) => r.text).join(""),
      )
      .join("\n");
  }

  // While a reply streams into the app window (reply.js uses a full Markdown
  // parser), close what the last line opened, so markers that aren't finished
  // yet never show and then vanish. Markers with nothing after them yet go.
  function settle(text) {
    const src = String(text ?? "");
    // Inside a code block only its closing fence may be half there.
    if ((src.match(/^ {0,3}(?:```|~~~)/gm) || []).length % 2)
      return src.replace(/\n {0,3}(?:`{1,2}|~{1,2})$/, "\n");
    const cut = src.lastIndexOf("\n") + 1;
    let line = src.slice(cut);
    if (/^ {0,3}(?:```|~~~)/.test(line)) return src;
    // A backslash may still escape what comes next.
    line = line.replace(/(?<!\\)\\$/, "");
    line = line.replace(/(?<![\\*_~`])[*_~`]+$/, (marks, at) =>
      // A bullet ("* ") stays; it isn't a marker yet.
      /^\s*$/.test(line.slice(0, at)) && marks === "*" ? marks : "",
    );
    // A link whose address hasn't finished: show its words, not the address.
    const link = /\[([^\]]*)\]\(([^)\s]*)$/.exec(line);
    const label = /\[([^\]]*)\]$/.exec(line);
    if (link) line = line.slice(0, link.index) + "[" + link[1] + "]()";
    else if (label && !/^\s*[xX]?\s*$/.test(label[1]))
      // "[words]" may be a link whose address comes next.
      line += "()";
    else line = line.replace(/!?\[([^\]]*)$/, "$1");
    // Backticks: an odd run count leaves code open.
    const [, body, space] = /^(.*?)(\s*)$/su.exec(line);
    let close = "";
    const open = [];
    for (const run of body.replace(/\\`/g, "").match(/`+/g) || []) {
      const i = open.indexOf(run.length);
      if (i >= 0) open.splice(i);
      else open.push(run.length);
    }
    if (open.length) close = "`".repeat(open[0]);
    const list = pair(tokens(body + close));
    const left = list.filter((t) => t.delim && t.length && t.open && !t.close);
    for (const t of left.reverse()) close += t.delim.repeat(t.length);
    // Closers go before a trailing space, where they still close.
    return src.slice(0, cut) + body + close + space;
  }

  const markdown = {
    BOLD,
    ITALIC,
    CODE,
    inline,
    parse,
    plain,
    settle,
  };
  if (typeof module !== "undefined") module.exports = markdown;
  else globalThis.markdown = markdown;
})();
