// Read colours from tokens.css for main-process window options, such as a
// window's background before its page paints. tokens.css stays the only
// place where colours are defined.
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "tokens.css"), "utf8");

function token(name, scheme = "dark") {
  const match = source.match(
    new RegExp("^\\s*--" + name + ":\\s*([^;]+);", "m"),
  );
  if (!match) throw Error("Unknown design token: " + name);
  const value = match[1].trim();
  const alias = value.match(/^var\(--([\w-]+)\)$/);
  if (alias) return token(alias[1], scheme);
  const pair = value.match(/^light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)$/);
  return pair ? pair[scheme === "light" ? 1 : 2] : value;
}

module.exports = { token };
