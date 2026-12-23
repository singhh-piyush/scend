// Which window a call of the driver's own tools goes to. The question before a
// terminal command, the task's scope and Autopilot's countdown all judge that
// window, so the call is bound to its exact ids before any of them looks. A
// call that doesn't say clearly which window it means is sent back.
const { names, mentions, key } = require("./scope");
const rejected = (why) =>
  Object.assign(
    Error("Cua Driver · Rejected before running anything: " + why),
    { code: "CALL_REJECTED" },
  );
const valid = (n) => Number.isSafeInteger(n) && n > 0;
const word = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

// Snapshot ids of window reads, and the window each one shows. An element
// token is a snapshot id and a row, and the driver follows the token. A short
// reply has no list of elements: the model puts the token together from
// snapshot_id and the row it reads.
const seen = new WeakMap();
const snapshotOf = (token) => String(token).split(":")[0];
function learn(cua, data, args = {}) {
  const known = seen.get(cua) || new Map();
  seen.set(cua, known);
  const visit = (part, at, depth) => {
    if (!part || typeof part !== "object" || depth > 3) return;
    // The reply says which window it is about. Its ids belong together.
    if (valid(part.pid) && valid(part.window_id))
      at = { pid: part.pid, window_id: part.window_id };
    const ids = [
      part.snapshot_id,
      ...(Array.isArray(part.elements) ? part.elements : [])
        .map((e) => e?.element_token)
        .filter((t) => typeof t === "string")
        .map(snapshotOf),
    ];
    if (valid(at.pid) && valid(at.window_id))
      for (const id of new Set(ids)) {
        if (typeof id !== "string" || !id) continue;
        known.delete(id);
        known.set(id, { pid: at.pid, window_id: at.window_id });
      }
    for (const [name, value] of Object.entries(part))
      if (name !== "elements") visit(value, at, depth + 1);
  };
  visit(data, { pid: args.pid, window_id: args.window_id }, 0);
  while (known.size > 300) known.delete(known.keys().next().value);
}

// The one open window a batch names by its app, its title or both. `order`:
// window handles from front to back, where known.
function named(args, windows, order = []) {
  const open = windows.filter((w) => valid(w?.pid) && valid(w.window_id));
  let found = open;
  if (args.app) {
    const wanted = key(args.app);
    const exact = open.filter((w) => key(w.app_name) === wanted);
    found = exact.length
      ? exact
      : open.filter((w) => {
          const own = names({ id: w.app_name, name: w.app_name });
          return own.some((n) => n === wanted || mentions(wanted, n));
        });
  }
  if (args.window) {
    const wanted = word(args.window);
    const exact = found.filter((w) => word(w.title) === wanted);
    found = exact.length
      ? exact
      : found.filter((w) => word(w.title).includes(wanted));
  }
  if (!found.length) throw rejected("no open window matches. " + how);
  // An app alone means its window in front.
  if (!args.window && new Set(found.map((w) => key(w.app_name))).size === 1) {
    const at = (w) => {
      const i = order.indexOf(w.window_id);
      return i < 0 ? order.length : i;
    };
    return found.reduce((a, b) => (at(b) < at(a) ? b : a));
  }
  if (found.length > 1)
    throw rejected(found.length + " open windows match. " + how);
  return found[0];
}
const how =
  "Call list_windows and send the pid and window_id of the one you mean, without app and window.";

// Changes `args` so that it names its window by pid and window_id. Returns the
// title of a window that was named in words, for the approval card.
async function pin(cua, tool, args, { signal, order } = {}) {
  let title = "";
  const { target } = args;
  if (target !== undefined) {
    if (target?.kind === "window") {
      if (
        !valid(target.pid) ||
        !valid(target.window_id) ||
        ["pid", "window_id"].some((k) => k in args && args[k] !== target[k])
      )
        throw rejected("target needs one window's pid and window_id.");
      args.pid = target.pid;
      args.window_id = target.window_id;
      delete args.target;
    } else if (args.pid || args.window_id)
      throw rejected("target names the desktop and a window. Send one.");
  }
  // A point on the whole screen lands in whatever window is there.
  const desktop = args.scope === "desktop" || args.target;
  if (desktop && !args.window_id && ["x", "from_x"].some((k) => k in args))
    throw rejected("use desktop for a position on the screen.");
  if (tool === "run_steps" && (args.app || args.window)) {
    const listed = await cua.call(
      "list_windows",
      { on_screen_only: true },
      signal,
    );
    signal?.throwIfAborted();
    const win = named(args, listed?.windows || [], order?.());
    delete args.app;
    delete args.window;
    args.pid = win.pid;
    args.window_id = win.window_id;
    title = String(win.title || win.app_name || "")
      .replace(/\s+/g, " ")
      .slice(0, 100);
  }
  const steps = Array.isArray(args.steps) ? args.steps : [];
  for (const token of [args, ...steps.map((s) => s?.args)]
    .map((a) => a?.element_token)
    .filter((t) => t !== undefined)) {
    const at = seen.get(cua)?.get(snapshotOf(token));
    if (!at) {
      // The ids are what every check looks at, so without them it stays unsent.
      if (valid(args.pid) && valid(args.window_id)) continue;
      throw rejected(
        "this element_token is from no window read so far. Call get_window_state first.",
      );
    }
    if (["pid", "window_id"].some((k) => k in args && args[k] !== at[k]))
      throw rejected("element_token belongs to another window than the call.");
    Object.assign(args, at);
  }
  return title;
}

// The window a bound call acts in: { hwnd, app, title }. One without a window
// goes to the app in front.
function toolWindow(front, args = {}) {
  // The window first: a Store app's pid is the frame's, not the app's.
  if (Number.isSafeInteger(args.window_id)) {
    const win = front.windowInfo(args.window_id);
    if (win !== undefined) return win ?? { app: null };
    const app = front.appOfWindow(args.window_id);
    if (app !== undefined) return { app };
  }
  // By process: its front window, as the driver picks it.
  if (Number.isSafeInteger(args.pid)) {
    const id = front.windowsOf(args.pid)[0];
    if (id) return front.windowInfo(id) ?? { app: null };
    const app = front.appOf(args.pid);
    if (app !== undefined) return { app };
  }
  return front.frontWindow() ?? { app: front.frontApp() };
}
module.exports = { learn, named, pin, toolWindow };
