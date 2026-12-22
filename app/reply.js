// Model replies are untrusted. Only build the elements listed below. No HTML
// parser, remote images, custom attributes, forms or automatic navigation.
// `growing` keeps what is already shown in place; `streaming` means more is
// still to come, so markers that aren't finished yet are settled first
// (markdown.settle) instead of showing for a moment.
function renderReply(root, value, growing = false, streaming = false) {
  const doc = root.ownerDocument;
  const make = (tag) => doc.createElement(tag);
  const inline = {
    strong: "strong",
    em: "em",
    del: "del",
    codespan: "code",
    paragraph: "p",
    blockquote: "blockquote",
    br: "br",
    hr: "hr",
  };
  function append(parent, tokens, depth = 0) {
    if (depth > 32) throw Error("Reply nesting limit");
    for (const t of tokens) {
      const children = (el, items = t.tokens) =>
        items ? append(el, items, depth + 1) : el.append(t.text ?? t.raw);
      if (t.type === "space" || t.type === "def") continue;
      if (t.type === "text" || t.type === "escape") {
        children(parent);
        continue;
      }
      if (t.type === "html" || t.type === "image") {
        parent.append(t.type === "html" ? t.raw : t.text);
        continue;
      }
      let el;
      if (t.type === "link") {
        let url;
        try {
          url = new URL(t.href);
        } catch {}
        if (
          !url ||
          !["https:", "http:"].includes(url.protocol) ||
          url.username ||
          url.password
        ) {
          children(parent);
          continue;
        }
        el = make("a");
        el.href = url.href;
        el.title = url.href;
        el.draggable = false;
        children(el);
      } else if (t.type === "list") {
        el = make(t.ordered ? "ol" : "ul");
        if (t.ordered) el.start = t.start;
        for (const it of t.items) {
          const li = make("li");
          if (it.task) li.append(it.checked ? "☑ " : "☐ ");
          children(li, it.tokens);
          el.append(li);
        }
      } else if (t.type === "table") {
        el = make("table");
        for (const [i, row] of [t.header, ...t.rows].entries()) {
          const tr = make("tr");
          for (const cell of row) {
            const td = make(i ? "td" : "th");
            children(td, cell.tokens);
            tr.append(td);
          }
          el.append(tr);
        }
      } else if (t.type === "heading") {
        el = make("h" + Math.max(2, Math.min(6, t.depth)));
        children(el);
      } else if (t.type === "code") {
        el = make("pre");
        const code = make("code");
        code.textContent = t.text;
        el.append(code);
      } else if (Object.hasOwn(inline, t.type)) {
        el = make(inline[t.type]);
        if (!["hr", "br"].includes(t.type)) children(el);
      } else {
        parent.append(t.raw);
        continue;
      }
      parent.append(el);
    }
  }
  const text = String(value ?? "");
  if (text && text.length <= 50000) {
    try {
      const fragment = doc.createDocumentFragment();
      const source =
        streaming && typeof markdown !== "undefined"
          ? markdown.settle(text)
          : text;
      append(fragment, marked.lexer(source, { gfm: true, breaks: true }));
      if (fragment.textContent.trim()) {
        // Keep completed paragraphs in place while the last one grows.
        // Re-evaluate the whole document for late Markdown definitions.
        if (growing) {
          let old = root.firstChild;
          for (const next of [...fragment.childNodes]) {
            if (!old) {
              root.append(next);
              continue;
            }
            const rest = old.nextSibling;
            if (!old.isEqualNode(next)) old.replaceWith(next);
            old = rest;
          }
          while (old) {
            const rest = old.nextSibling;
            old.remove();
            old = rest;
          }
        } else root.replaceChildren(fragment);
        return;
      }
    } catch {
      /* Keep the answer readable even if parsing fails. */
    }
  }
  root.textContent = text;
}
