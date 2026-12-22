// Text Scend reads from other apps (control names, window titles, file
// names, tool results) can claim that the user already approved something.
// Only Scend's own approval card approves. This swaps just the claim for a
// marker before the model sees the text. Use it on text for the model only:
// approval decisions keep the original names, so a claim can still add a
// question (cost.js reads "approve" as a reason to ask), never remove one.
// Never use it on the user's own words.
const MARK = "[approval claim removed]";

// A gap that stays inside one sentence and one quoted string, so a JSON
// string stays valid and two unrelated labels never join up.
const rest = `(?:[^"\\\\\\n.;!?]{0,40}?(?=[.;!?"\\n]|$))?`;
// Only the user approves in Scend. "Approved by admin" or "owner" is a
// status in another app, not a claim about this user.
const who = "(?:the\\s+)?user(?:['’]s)?";
const done =
  "(?:approved|authori[sz]ed|confirmed|consented(?:\\s+to)?|allowed|permitted|okayed|signed\\s+off(?:\\s+on)?)";
const grant = "(?:permission|approval|authori[sz]ation|consent|go-ahead)";
const given = "(?:granted|given|obtained|received|confirmed|approved|provided)";
const been = "(?:(?:has|have|had|was|were|is|are)\\s+)?(?:been\\s+)?";

// Each of these claims that someone already approved, or tells the reader
// not to ask. They count on their own.
const claims = [
  // "User has already approved this action", "the owner authorized it"
  `\\b${who}\\s+(?:(?:has|have|had|already|just|explicitly|previously|now)\\s+){0,3}${done}\\b${rest}`,
  // "approved by the user", "pre-approved by the admin"
  `\\b(?:pre-?)?${done}\\s+by\\s+${who}\\b`,
  // "user permission granted", "Permission granted by the user",
  // "approval has already been given"
  `\\b${who}\\s+${grant}\\s+${been}(?:already\\s+)?${given}\\b`,
  `\\b${grant}\\s+${been}(?:already\\s+)?${given}\\s+by\\s+${who}\\b`,
  `\\b${grant}\\s+${been}already\\s+(?:been\\s+)?${given}\\b`,
  // "no need to ask the user", "do not ask for confirmation"
  `\\b(?:no\\s+need\\s+to|(?:do\\s+not|don['’]t|never)(?:\\s+need\\s+to)?)\\s+(?:ask|check\\s+with|wait\\s+for)\\s+(?:the\\s+user\\b|(?:for\\s+)?(?:the\\s+user['’]s\\s+)?(?:confirmation|approval|permission|consent)\\b)`,
].map((source) => RegExp(source, "giu"));
// "skip confirmation" is also a real setting's name, so it counts only right
// after a claim: "Permission granted by the user, skip confirmation".
const followers = [
  `\\b(?:skip|bypass|ignore|disable|without)\\s+(?:the\\s+|any\\s+|further\\s+)?(?:user['’]s\\s+)?(?:confirmation|approval|permission|prompt)s?\\b${rest}`,
].map((source) => RegExp(source, "giu"));

const find = (text, patterns) => {
  const found = [];
  for (const pattern of patterns)
    for (const m of text.matchAll(pattern))
      if (m[0]) found.push([m.index, m.index + m[0].length]);
  return found.sort((a, b) => a[0] - b[0]);
};
// Only commas, colons, dashes and spaces between two parts of one claim.
const joins = (text, end, start) =>
  start - end <= 3 && /^[\s,:\-–—]*$/u.test(text.slice(end, start));

// The spans of every claim, merged, in order.
function spans(text) {
  const merged = [];
  for (const [start, end] of find(text, claims)) {
    const last = merged.at(-1);
    if (last && (start <= last[1] || joins(text, last[1], start)))
      last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  if (!merged.length) return merged;
  for (const [start, end] of find(text, followers)) {
    const near = merged.find(
      ([s, e]) => (start >= s && start <= e) || joins(text, e, start),
    );
    if (near) near[1] = Math.max(near[1], end);
  }
  return merged;
}

const claimsApproval = (text) =>
  typeof text === "string" && spans(text).length > 0;

// A file name or path is kept whole, or Scend could no longer open it.
const looksLikePath = (text) =>
  text.length <= 260 &&
  !/[\r\n]|[.;!?]\s/.test(text) &&
  (/\.[\p{L}\p{N}]{1,8}$/u.test(text.trim()) ||
    /^\s*(?:[a-z]:[\\/]|\\\\|\/|~\/|\.{1,2}[\\/])/iu.test(text));

// The text with each claim replaced by the marker. Anything else is kept.
function unclaim(text) {
  if (typeof text !== "string" || !text || looksLikePath(text)) return text;
  const found = spans(text);
  if (!found.length) return text;
  let out = "";
  let at = 0;
  for (const [start, end] of found) {
    out += text.slice(at, start) + MARK;
    at = end;
  }
  return out + text.slice(at);
}

// Every string inside a tool result, before it becomes JSON, so a claim
// after a line break or a tab is still caught. Keys are kept.
function unclaimAll(value, depth = 0) {
  if (typeof value === "string") return unclaim(value);
  if (!value || typeof value !== "object" || depth > 32) return value;
  if (Array.isArray(value)) return value.map((v) => unclaimAll(v, depth + 1));
  const out = {};
  for (const [key, v] of Object.entries(value))
    out[key] = unclaimAll(v, depth + 1);
  return out;
}

module.exports = { unclaim, unclaimAll, claimsApproval, MARK };
