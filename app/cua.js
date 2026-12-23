const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");
const {
  cursorAccent,
  cursorLottie,
  defaultAccent,
  themeId,
} = require("./cursor-theme");
const label = "Scend";
// How long the agent cursor stays after its last move: through a task (0:
// never hides; the driver caps other values at 60 s), and after the task
// ends or pauses.
const holdMs = 0;
const endMs = 900;
// How long the arrow travels before it lands, in ms: in proportion to the
// distance in pixels, with a limit so that a move across the screen stays
// short. These numbers and the ripple (click-ripple.js) are all there is to
// tune.
const travel = { start: 60, perPixel: 0.18, longest: 300 };
const landsAfter = (distance, slow) => {
  const ms = Math.min(
    travel.longest,
    travel.start + travel.perPixel * distance,
  );
  return Math.round(slow ? Math.max(300, 2.5 * ms) : ms);
};
// Without a known distance: the driver's own series of clicks (run_steps).
const usualDistance = 330;
// The driver wants the time of the whole glide. The arrow lands about here
// in it; the rest is the soft settle.
const landsAt = 0.6;
// Keep the legacy "sunset" value for profiles saved before the Scend theme.
const cursorTheme = (value) => (value === "default" ? "default" : "scend");
const env = { DO_NOT_TRACK: "1" };
for (const k of [
  "DISPLAY",
  "XAUTHORITY",
  "XDG_RUNTIME_DIR",
  "XDG_SESSION_TYPE",
  "XDG_CURRENT_DESKTOP",
  "DBUS_SESSION_BUS_ADDRESS",
  "WAYLAND_DISPLAY",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_DATA_DIRS",
  "LOCALAPPDATA",
  "APPDATA",
  "PROGRAMDATA",
  "ProgramFiles",
  "ProgramFiles(x86)",
  "ProgramW6432",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LC_ALL",
])
  if (process.env[k]) env[k] = process.env[k];
if (process.platform === "linux" && env.WAYLAND_DISPLAY)
  env.CUA_DRIVER_RS_ENABLE_WAYLAND = "1";
const launchNames = {
  __proto__: null,
  chrome: ["Google Chrome"],
  edge: ["Microsoft Edge"],
  vscode: ["Visual Studio Code"],
  word: ["Microsoft Word"],
  teams: ["Microsoft Teams"],
  notepad: ["Bloc-notes Windows", "Bloc-notes", "Notepad"],
  notes:
    process.platform === "win32"
      ? ["Bloc-notes Windows", "Bloc-notes", "Notepad"]
      : ["Notes"],
  calculator: ["Calculatrice Windows", "Calculatrice", "Calculator"],
  files: ["File Explorer", "Explorateur de fichiers", "Finder"],
  settings: ["Settings", "Paramètres", "System Settings"],
  textedit: ["TextEdit", "Notepad", "Bloc-notes"],
};
const normalize = (s) =>
  s.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");
function appsFrom(data) {
  return (
    Array.isArray(data) ? data : data.apps || data.applications || []
  ).filter(
    (a) =>
      typeof a.name === "string" &&
      a.name.trim() &&
      (a.launch_path || a.bundle_id || a.path || a.desktop_id || a.aumid),
  );
}
function resolveApp(apps, query) {
  for (const possible of [query, ...(launchNames[normalize(query)] || [])]) {
    const matches = apps.filter(
      (a) => normalize(a.name) === normalize(possible),
    );
    if (matches.length > 1)
      throw Error("Multiple matches. Choose the app under Apps & tools.");
    if (matches.length) return matches[0];
  }
}
// Exact names win. Only consider whole names with an optional publisher
// and version. Do not rank arbitrary substrings or discard + and #.
function suggestApp(apps, query) {
  function key(s) {
    return normalize(s)
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[\s.-]/gu, "");
  }
  const q = key(query);
  if (!/^[\p{L}\d+#]{3,}$/u.test(q)) return;
  const matches = apps.filter(({ name }) => {
    if (/\b(uninstall|désinstaller|remove|setup|installer)\b/iu.test(name))
      return false;
    const product = normalize(name).replace(
      /^(microsoft|adobe|google|apple|mozilla|windows) /u,
      "",
    );
    return (
      [name, product, product.replace(/\s+v?\d+(\.\d+)*$/u, "")].some(
        (n) => key(n) === q,
      ) ||
      (q === "code" && normalize(name) === "visual studio code")
    );
  });
  if (matches.length > 1)
    throw Error("Multiple matches. Use the full app name.");
  return matches[0];
}
function appArgs(app, properties) {
  for (const key of [
    "aumid",
    "launch_path",
    "bundle_id",
    "desktop_id",
    "path",
    "name",
  ])
    if (properties[key] && app[key]) return { [key]: app[key] };
  throw Error("No native launch target for this app.");
}
function unpack(result, name) {
  // A failed postcondition can follow a delivered click. Keep the driver's
  // per-step record so the agent can inspect the result without retrying.
  if (
    name === "run_steps" &&
    result.isError &&
    Array.isArray(result.structuredContent?.steps)
  )
    return { ...result.structuredContent, ok: false };
  if (result.isError) {
    const text =
      result.content.find((b) => b.type === "text")?.text || "Request refused";
    // The pinned Windows driver rejects this revision *before* dispatch.
    // Never infer that from an arbitrary error mentioning a stale target.
    if (
      name === "click" &&
      /^click refused: the window's tree changed since ui_tree_revision \d+ \(now \d+\)\. Read it again with get_window_state \(since: <snapshot_id>\) and plan the action from that read\.$/.test(
        text.trim(),
      )
    ) {
      throw Object.assign(Error("Paused · The target changed. Ask again."), {
        code: "CUA_NO_MOUSE_INPUT",
      });
    }
    if (/^foreground_unavailable:/.test(text)) {
      // 0.76.3 Windows SendInput checks foreground both BEFORE and AFTER
      // injection. Only the exact postcondition proves dispatch, not effect.
      if (
        ["click", "right_click", "double_click"].includes(name) &&
        /^foreground_unavailable: exact target HWND 0x[\da-f]+ or a verified same-process post-action window was not foreground after the click \(actual foreground HWND 0x[\da-f]+\)$/i.test(
          text.trim(),
        )
      ) {
        const error = Error(
          "Click sent. Another window took focus. Check the result before continuing.",
        );
        error.code = "CUA_CLICK_SENT_FOCUS_CHANGED";
        throw error;
      }
      // "desktop target not active": the driver asks Windows for the window
      // under the click before it sends anything, and gives up if another one
      // stays in front (0.82.1, mouse.rs). Task View and other parts of
      // Windows do that while they open or close.
      if (
        /no mouse input was sent|disappeared before mouse input could be sent/.test(
          text,
        ) ||
        (name === "click" &&
          text.trim() === "foreground_unavailable: desktop target not active")
      )
        throw Object.assign(
          Error(
            "Paused · Windows could not activate the target. No click was sent.",
          ),
          { code: "CUA_NO_MOUSE_INPUT", refused: true },
        );
      throw Object.assign(
        Error(
          "Paused · Windows could not confirm focus. Check the result before continuing.",
        ),
        { code: "CUA_FOCUS_UNCONFIRMED" },
      );
    }
    // Input stopped partway: the first part may have arrived (typing.js).
    throw Object.assign(
      Error("Cua Driver · " + text.slice(0, 600)),
      /^input interrupted: /.test(text) && { code: "CUA_INPUT_INTERRUPTED" },
    );
  }
  if (result.structuredContent) return result.structuredContent;
  const text = result.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}
class Cua {
  constructor(root, themeFile, prefs = () => ({})) {
    this.exe = path.join(
      root,
      process.platform === "win32" ? "cua-driver.exe" : "cua-driver",
    );
    this.themeFile = themeFile;
    this.prefs = prefs;
    this.available = fs.existsSync(this.exe);
  }
  async connect() {
    if (!this.available)
      throw Error("Cua Driver missing. Run npm run driver or reinstall Scend.");
    if (!this.ready) {
      // Declarations can be sent as soon as listTools completes. Calls
      // still wait for the session and cursor, even when discovery is fast.
      const discovery = (this.discovery = this.start());
      this.ready = discovery
        .then(async (tools) => {
          if (this.discovery !== discovery) throw Error("Session ended");
          // The driver would show the session name under the cursor.
          await this.request("start_session", {
            session: label,
            cursor_badge: { show_session_label: false },
          });
          if (this.discovery !== discovery) throw Error("Session ended");
          await this.cursor();
          if (this.discovery !== discovery) throw Error("Session ended");
          return tools;
        })
        .catch((e) => {
          if (this.discovery === discovery) this.close();
          throw e;
        });
    }
    return this.ready;
  }
  async start() {
    const client = (this.client = new Client({
      name: "Scend",
      version: require("../package.json").version,
    }));
    const config = {
      command: this.exe,
      args: ["mcp", "--direct", "--legacy-mcp"],
      env,
    };
    const transport = new StdioClientTransport({
      ...config,
      stderr: "ignore",
    });
    client.onclose = () => {
      if (client === this.client) {
        this.close();
      }
    };
    await client.connect(transport, { timeout: 15000 });
    const tools = new Map();
    let cursor;
    do {
      const page = await client.listTools({ cursor });
      for (const t of page.tools) tools.set(t.name, t);
      cursor = page.nextCursor;
    } while (cursor);
    if (this.client !== client) throw Error("Session ended");
    this.tools = tools;
    this.version = client.getServerVersion()?.version;
    return tools;
  }
  async cursor() {
    const prefs = this.prefs();
    const { showCursor = true, slow = false } = prefs;
    const cuaTheme = cursorTheme(prefs.cuaTheme);
    const accent = cursorAccent(prefs.cursorAccent);
    const scendTheme = themeId(accent);
    const style = JSON.stringify([showCursor, slow, cuaTheme, accent]);
    if (style === this.style) return;
    try {
      await this.request("set_agent_cursor_enabled", {
        session: label,
        enabled: showCursor,
      });
      if (showCursor) {
        this.themeError = false;
        if (cuaTheme === "scend") {
          try {
            const cli = (...args) =>
              promisify(execFile)(this.exe, ["cursor-theme", ...args], {
                windowsHide: true,
                timeout: 8000,
                env: {
                  ...require("@modelcontextprotocol/sdk/client/stdio.js").getDefaultEnvironment(),
                  ...env,
                },
              });
            if (!(await cli("list")).stdout.split(/\s+/).includes(scendTheme))
              await this.installTheme(accent, cli);
          } catch {
            this.themeError = true;
          }
        }
        const theme =
          cuaTheme === "scend" && !this.themeError ? scendTheme : "cua.default";
        await this.request("set_agent_cursor_theme", {
          session: label,
          theme_id: theme,
        });
        await this.motion();
        await this.look(cuaTheme === "scend");
      }
    } catch (e) {
      // A host without a graphical session can still inspect the catalog.
      if (!/agent cursor overlay is unavailable/i.test(e.message)) throw e;
      this.themeError = true;
      this.overlayError = e.message;
    }
    this.style = style;
  }
  // The default accent ships compiled; another one is compiled once here.
  async installTheme(accent, cli) {
    if (accent === defaultAccent) return cli("install", this.themeFile);
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "scend-"));
    try {
      const source = path.join(dir, "cursor.lottie");
      const theme = path.join(dir, "cursor.cua-theme");
      await fs.promises.writeFile(source, cursorLottie(accent));
      await cli("build", source, "--output", theme);
      await cli("install", theme);
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  }
  // Lean slightly while moving instead of turning to face the way it goes,
  // and leave out the soft light the driver paints behind every arrow. The
  // driver has no per-session option for these: it saves them for every
  // cursor of this user. So only its defaults are replaced, and choosing
  // Cua's own style puts the defaults back.
  async look(own) {
    if (!this.tools.has("set_config") || !this.tools.has("get_config")) return;
    try {
      const { cursor } = await this.request("get_config", {});
      const change = {};
      if (cursor?.rotate === (own ? "heading" : "lean"))
        change["cursor.rotate"] = own ? "lean" : "default";
      if (cursor?.halo === own) change["cursor.halo"] = own ? "off" : "default";
      if (Object.keys(change).length) await this.request("set_config", change);
    } catch {
      // Only looks: the cursor works the same without it.
    }
  }
  // The cursor stays on screen for the whole task and glides between
  // actions. When the task ends or pauses it fades out shortly after.
  // Input never waits for the glide.
  motion(lands = landsAfter(usualDistance, this.prefs().slow), ripple = "on") {
    this.paced = false;
    return this.request("set_agent_cursor_motion", {
      session: label,
      style: "spring_settle",
      timing: "fixed",
      glide_duration_ms: Math.round(lands / landsAt),
      idle_hide_ms: this.holding ? holdMs : endMs,
      // The style's own glow while it moves would blur the arrow.
      effects: { ripple, glow: "off" },
    });
  }
  // Where the arrow is now, in screen pixels, or null.
  async arrowAt(signal) {
    if (!this.style || this.overlayError || this.prefs().showCursor === false)
      return null;
    try {
      const { position } = await this.request(
        "get_agent_cursor_state",
        {},
        signal,
      );
      return Number.isFinite(position?.x) && Number.isFinite(position?.y)
        ? position
        : null;
    } catch {
      return null;
    }
  }
  // Set the travel time for the next mouse input. Resolves to how long after
  // it the arrow lands, or null without an arrow. The driver draws its ripple
  // when it clicks, however far away the arrow still is, so for a click it
  // stays off where Scend draws its own (this.ripple).
  async pace(from, to, click) {
    from = await from;
    if (!from || this.prefs().showCursor === false) return null;
    const lands = landsAfter(
      Math.hypot(to.x - from.x, to.y - from.y),
      this.prefs().slow,
    );
    try {
      await this.motion(lands, click && this.ripple ? "off" : "on");
      this.paced = true;
      return lands;
    } catch {
      return null; // Only looks: the input works the same.
    }
  }
  // Back to the usual pace before the driver moves the arrow by itself.
  async unpace() {
    if (this.paced) await this.motion().catch(() => {});
  }
  // The agent cursor is up exactly while Scend works, so it is always clear
  // who has the pointer: shown when a task starts, hidden the moment it
  // ends or pauses (the idle fade alone can leave it on screen).
  async hold(on) {
    on = Boolean(on);
    if (this.holding === on) return;
    this.holding = on;
    if (!this.client || !this.style || this.overlayError) return;
    if (this.prefs().showCursor === false) return;
    const show = (enabled) =>
      this.request("set_agent_cursor_enabled", { enabled }).catch(() => {});
    if (on) await show(true);
    await this.motion().catch(() => {});
    if (!on && !this.holding) await show(false);
  }
  async request(name, args, signal, raw = false) {
    signal?.throwIfAborted();
    if (!this.client || !this.tools.has(name))
      throw Error("Cua tool unavailable on this system: " + name);
    const params = { ...args };
    if (
      this.tools.get(name).inputSchema.properties?.session &&
      !Object.hasOwn(params, "session")
    )
      params.session = label;
    try {
      const result = await this.client.callTool(
        { name, arguments: params },
        undefined,
        { signal, timeout: name === "check_permissions" ? 90000 : 30000 },
      );
      signal?.throwIfAborted();
      return raw ? result : unpack(result, name);
    } catch (e) {
      if (signal?.aborted || e.code === -32001) this.close();
      throw e;
    }
  }
  async call(name, args = {}, signal, raw = false) {
    await this.connect();
    signal?.throwIfAborted();
    return this.request(name, args, signal, raw);
  }
  async apps(signal) {
    return appsFrom(await this.call("list_apps", {}, signal));
  }
  async launch(app, signal) {
    await this.connect();
    return this.request(
      "launch_app",
      appArgs(app, this.tools.get("launch_app").inputSchema.properties),
      signal,
    );
  }
  close() {
    const c = this.client;
    this.ready = this.discovery = null;
    this.client = null;
    this.style = null;
    if (!c) return this.closing;
    this.closing = (async () => {
      await c.close();
    })().catch(() => {});
    return this.closing;
  }
}
module.exports = {
  landsAfter,
  cursorTheme,
  Cua,
  resolveApp,
  suggestApp,
  appArgs,
  appsFrom,
  normalize,
};
