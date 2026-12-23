// Typing where the app suggests or completes text (Windows).
//
// Cua Driver sends text 16 characters at a time and gives up when the list of
// windows changes in between. An Open or Save window opens a list of
// suggestions while a path is typed, so typing stopped partway. Scend sends
// the pieces itself and checks between them what matters: that the same window
// is in front and nobody else is using the mouse or keyboard.
//
// A browser completes an address from its history and selects the part it
// added. Enter would open that page instead of the one that was typed, so the
// added part is deleted first.
const PIECE = 16;

// Notepad on Windows 11 can't follow keys that arrive all at once: after about
// 20 characters it repeats some and loses others. The driver pauses between
// keys only when it is given the window, not the desktop.
const PACE = 15;
const isNotepad = (app) => /^notepad(?:\.exe)?$/i.test(app?.id ?? "");
const paced = (win) =>
  win?.hwnd && win.app?.pid && isNotepad(win.app)
    ? {
        pid: win.app.pid,
        window_id: Number(win.hwnd),
        delivery_mode: "foreground",
        delay_ms: PACE,
      }
    : null;

// Never splits a character or a line break.
function pieces(text) {
  const out = [];
  let piece = "";
  for (const [part] of text.matchAll(/\r\n|./gsu)) {
    if (piece.length + part.length > PIECE) {
      out.push(piece);
      piece = "";
    }
    piece += part;
  }
  if (piece || !out.length) out.push(piece);
  return out;
}

const isEnter = (step) =>
  step.action === "press" &&
  /(?:^|\+)(?:enter|return)$/i.test(String(step.text).trim());
// One line, and whether it ends in Enter.
function line(text) {
  const match = /^([^\r\n]+)(\r?\n)?$/.exec(text);
  return match && { text: match[1], enter: match[2] ?? "" };
}

// Deletes what the app added after `text`. Resolves false if the addition is
// still there or the window changed, so Enter must not be sent. A field that
// can't be read counts as fine, as before.
async function dropCompletion(cua, text, signal, { between, completed }) {
  if ((await completed(text)) !== true) return true;
  if (!(await between())) return false;
  signal?.throwIfAborted();
  await cua.call("press_key", { scope: "desktop", key: "delete" }, signal);
  return (await completed(text)) !== true && (await between());
}

// Resolves the driver's last answer, or how much was typed if it had to stop:
// { typed, total, completed? }.
async function typeText(cua, args, signal, context) {
  const { text } = args;
  if (context.slowly) {
    const { scope, ...rest } = args;
    args = { ...rest, ...context.slowly };
  }
  const single = line(text);
  // The driver fills an empty document in one go, so nothing can get lost.
  const whole = context.slowly && (await context.blank?.()) === true;
  let typed = 0,
    result;
  const stopped = (more) => ({ typed, total: text.length, ...more });
  const send = async (piece) => {
    signal?.throwIfAborted();
    try {
      result = await cua.call("type_text", { ...args, text: piece }, signal);
    } catch (error) {
      signal?.throwIfAborted();
      if (error.code !== "CUA_INPUT_INTERRUPTED") throw error;
      return false;
    }
    typed += piece.length;
    return true;
  };
  const body = single?.text ?? text;
  for (const piece of whole ? [body] : pieces(body)) {
    if (typed && !(await context.between())) return stopped();
    if (!(await send(piece))) return stopped();
  }
  if (!single) return result;
  if (!(await context.between())) return single.enter ? stopped() : result;
  const clean = await dropCompletion(cua, single.text, signal, context);
  if (!single.enter) return result;
  if (!clean) return stopped({ completed: true });
  return (await send(single.enter)) ? result : stopped();
}

function stoppedNote({ typed, total, completed }) {
  return (
    (completed
      ? "The app completed the typed text with something else, so Enter was not sent. "
      : `Typing stopped after about ${typed} of ${total} characters because the window changed. `) +
    "Remaining actions were skipped. Look at the field in the new screen. If text is missing, type only the missing part, never the whole text again."
  );
}

function address(text) {
  if (
    !/^(?:https?:\/\/)?[\p{L}\d-]+(?:\.[\p{L}\d-]+)+(?::\d+)?(?:[/?#]\S*)?$/iu.test(
      text,
    )
  )
    return null;
  try {
    const url = new URL(/^https?:/i.test(text) ? text : "https://" + text);
    return {
      host: url.host.replace(/^www\./, ""),
      page: url.pathname.replace(/\/$/, "") + url.search,
    };
  } catch {
    return null;
  }
}
// Whether the browser went somewhere other than the address that was typed.
// False if either isn't a web address.
function elsewhere(typed, shown) {
  const [from, to] = [typed, shown].map((text) =>
    address(String(text ?? "").trim()),
  );
  return !!from && !!to && (from.host !== to.host || from.page !== to.page);
}
const elsewhereNote =
  "The browser is not at the address that was typed: it may have opened a page visited before, or the site redirected. Check that this is the page the user asked for. If not, open the right one, with https:// in front of the address.";

// File Explorer reads Shift after the driver has let go of it, so Shift+Delete
// does nothing there. Without this the model tries other keys first. A terminal
// command does it, and always asks the person.
const forGoodNote = (keys, win, platform = process.platform) =>
  platform === "win32" &&
  /^shift\+del(?:ete)?$/i.test(String(keys).replace(/\s+/g, "")) &&
  /^explorer(?:\.exe)?$/i.test(win?.app?.id ?? "")
    ? "Nothing ran: File Explorer ignores Shift+Delete from Scend. To delete this for good, open PowerShell and remove exactly this one item by its full path; Scend asks the user before the command runs. If the Recycle Bin is good enough for the request, press delete instead."
    : "";

module.exports = {
  forGoodNote,
  paced,
  pieces,
  line,
  isEnter,
  typeText,
  dropCompletion,
  stoppedNote,
  address,
  elsewhere,
  elsewhereNote,
};
