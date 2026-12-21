// Handwritten rules that answer a done-condition on this computer, so the
// reviewer (a model request) is only asked about the rest. Each rule says true,
// false or null. Null means unsure, and the reviewer decides. What a rule
// reads (a file's text, a window title) never leaves this file.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MAX_READ = 1024 * 1024;

// Absolute paths on this computer only. Even looking at a network path can
// contact another machine.
function localPath(file) {
  const text = String(file || "").replace(/^~(?=$|[\\/])/, os.homedir());
  return path.isAbsolute(text) &&
    !text.includes("\0") &&
    !/^[\\/]{2}/.test(text)
    ? text
    : null;
}
function stat(file) {
  try {
    return fs.statSync(file);
  } catch (e) {
    return ["ENOENT", "ENOTDIR"].includes(e.code) ? null : undefined;
  }
}
// true, false, or null when it can't be known.
function exists(file) {
  const target = localPath(file);
  if (!target) return null;
  const info = stat(target);
  return info === undefined ? null : !!info;
}
const flat = (text) => text.replace(/\s+/g, " ").trim();
function contains(file, text) {
  const target = localPath(file);
  const info = target && stat(target);
  if (!info?.isFile() || info.size > MAX_READ) return null;
  try {
    const bytes = fs.readFileSync(target);
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
    return flat(bytes.toString(wide ? "utf16le" : "utf8")).includes(flat(text));
  } catch {
    return null;
  }
}

// "Untitled - Paint" and "Calculator" name their app last. The program file
// can have another name (mspaint).
function names(window, app) {
  const wanted = app.trim().toLowerCase();
  const title = String(window?.title || "")
    .split(/ [-–—] /)
    .at(-1)
    .trim()
    .toLowerCase();
  return !!wanted && [title, window?.app?.name?.toLowerCase()].includes(wanted);
}
const desktop = {
  front: () => require("./controls/front").frontWindow(),
  windows() {
    const front = require("./controls/front");
    return front.topWindows()?.map((id) => front.windowInfo(id));
  },
};
// null when a window's app can't be read, say a suspended Store app.
function anyWindow(app, windows) {
  const all = windows();
  if (!all) return null;
  if (all.some((w) => names(w, app))) return true;
  return all.some((w) => w && !w.app && w.title) ? null : false;
}

function look(c, { front, windows }) {
  if (c.gone) return exists(c.gone);
  if (c.file) return c.contains ? contains(c.file, c.contains) : exists(c.file);
  if (c.open) return names(front(), c.open);
  if (c.closed) return anyWindow(c.closed, windows);
  return null;
}
function safely(c, env) {
  try {
    return look(c, { ...desktop, ...env });
  } catch {
    return null;
  }
}
// How it was before the first action. A fact that was already true then
// proves nothing about the work.
const before = (c, env) => safely(c, env);

// { met, evidence }, where met is null when the reviewer has to look.
function check(c, env) {
  const now = safely(c, env);
  const unsure = { met: null, evidence: "" };
  const yes = (evidence) => ({ met: true, evidence });
  if (c.gone) {
    if (now === true) return { met: false, evidence: "still there" };
    return now === false && c.before === true ? yes("no longer there") : unsure;
  }
  if (c.closed)
    return now === false && c.before === true ? yes("window closed") : unsure;
  if (c.file && exists(c.file) === false)
    return { met: false, evidence: "file not found" };
  // Text the model quoted loosely isn't proof of a mistake.
  if (now !== true || c.before === true) return unsure;
  return yes(
    c.contains
      ? "file holds the text"
      : c.file
        ? "file exists"
        : "window is in front",
  );
}
module.exports = { before, check };
