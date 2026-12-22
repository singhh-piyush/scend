// Names the app that will receive a key or click. Scend uses this to tell a
// search field from a terminal or a chat. It stays on this computer.
let read;
function windows() {
  const ffi = require("koffi");
  const user = ffi.load("user32.dll");
  const kernel = ffi.load("kernel32.dll");
  const active = user.func("void *GetForegroundWindow()");
  const owner = user.func(
    "uint32_t GetWindowThreadProcessId(void *, _Out_ uint32_t *)",
  );
  const open = kernel.func("void *OpenProcess(uint32_t, int, uint32_t)");
  const close = kernel.func("int CloseHandle(void *)");
  const image = kernel.func(
    "int QueryFullProcessImageNameW(void *, uint32_t, void *, _Inout_ uint32_t *)",
  );
  const POINT = ffi.struct("FRONT_POINT", { x: "long", y: "long" });
  const at = user.func("void *WindowFromPoint(FRONT_POINT)");
  const root = user.func("void *GetAncestor(void *, uint32_t)");
  // The executable's name only. Titles: see read.info below.
  const named = (pid) => {
    if (!pid) return null;
    const process = open(0x1000, 0, pid);
    if (!process) return null;
    try {
      const path = Buffer.alloc(2048);
      const size = [1024];
      if (!image(process, 0, path, size)) return null;
      const id = path
        .toString("utf16le", 0, size[0] * 2)
        .split("\\")
        .at(-1);
      return id ? { id, name: id.replace(/\.exe$/i, ""), pid } : null;
    } finally {
      close(process);
    }
  };
  const child = user.func("void *FindWindowExW(void *, void *, str16, str16)");
  const pidOf = (window) => {
    const pid = [0];
    return window && owner(window, pid) && pid[0] ? pid[0] : 0;
  };
  const ownerOf = (window) => {
    const app = named(pidOf(window));
    if (!frameHost(app)) return app;
    // Store apps (Calculator, Clock, Settings) all sit in a frame owned by
    // ApplicationFrameHost. The app itself owns the frame's CoreWindow.
    // Without one (say the app is suspended) the app is unknown.
    const pid = pidOf(child(window, null, "Windows.UI.Core.CoreWindow", null));
    return pid && pid !== app.pid ? named(pid) : null;
  };
  const read = () => {
    const window = active();
    const name = classOf(window);
    return shellPart(name) || withBox(ownerOf(window), name);
  };
  // Physical screen pixels. GA_ROOT (2): the top-level window, not a child.
  const className = user.func(
    "int GetClassNameW(void *, _Out_ uint16_t *, int)",
  );
  // Explorer also draws the taskbar and the desktop. Name them, so a click
  // there is not taken for a File Explorer window.
  const classOf = (window) => {
    const name = new Uint16Array(64);
    const n = window ? className(window, name, 64) : 0;
    return String.fromCharCode(...name.subarray(0, n));
  };
  read.at = (x, y) => {
    const window = root(at({ x, y }), 2);
    const name = classOf(window);
    return shellPart(name) || withBox(ownerOf(window), name);
  };
  read.pid = named;
  // A window by its handle as a number (Cua's window_id on Windows).
  const valid = user.func("int IsWindow(uintptr_t)");
  const ownerById = user.func(
    "uint32_t GetWindowThreadProcessId(uintptr_t, _Out_ uint32_t *)",
  );
  const childById = user.func(
    "uintptr_t FindWindowExW(uintptr_t, uintptr_t, str16, str16)",
  );
  const pidById = (id) => {
    const pid = [0];
    return id && ownerById(id, pid) && pid[0] ? pid[0] : 0;
  };
  read.window = (id) => {
    if (!valid(id)) return null;
    const app = named(pidById(id));
    if (!frameHost(app)) return app;
    const pid = pidById(childById(id, 0, "Windows.UI.Core.CoreWindow", null));
    return pid && pid !== app.pid ? named(pid) : null;
  };
  // Window handles as numbers, the way Cua names them (window_id). The
  // task scope (scope.js) uses them to tell windows that were open before a
  // task from the ones it opened. A title is read only to match it against
  // the request, on this computer. It is never stored or sent.
  const foregroundId = user.func("uintptr_t GetForegroundWindow()");
  const atId = user.func("uintptr_t WindowFromPoint(FRONT_POINT)");
  const rootId = user.func("uintptr_t GetAncestor(uintptr_t, uint32_t)");
  const visible = user.func("int IsWindowVisible(uintptr_t)");
  const classById = user.func(
    "int GetClassNameW(uintptr_t, _Out_ uint16_t *, int)",
  );
  const textById = user.func(
    "int GetWindowTextW(uintptr_t, _Out_ uint16_t *, int)",
  );
  const RECT = ffi.struct("FRONT_RECT", {
    left: "long",
    top: "long",
    right: "long",
    bottom: "long",
  });
  const rectById = user.func(
    "int GetWindowRect(uintptr_t, _Out_ FRONT_RECT *)",
  );
  const dpiById = user.func("uint32_t GetDpiForWindow(uintptr_t)");
  const text = (fn, id, size) => {
    const buffer = new Uint16Array(size);
    const n = fn(id, buffer, size);
    return n > 0 ? String.fromCharCode(...buffer.subarray(0, n)) : "";
  };
  read.info = (id) => {
    if (!id || !valid(id)) return null;
    const name = text(classById, id, 64);
    const app = shellPart(name) || withBox(read.window(id), name);
    return { hwnd: Number(id), app, title: text(textById, id, 256) };
  };
  read.frontId = () => Number(foregroundId()) || 0;
  read.atId = (x, y) => Number(rootId(atId({ x, y }), 2)) || 0;
  // Visible top-level windows, front to back.
  read.top = () => {
    const out = [];
    let id = 0;
    for (let i = 0; i < 8192; i++) {
      id = childById(0, id, null, null);
      if (!id) break;
      if (visible(id)) out.push(Number(id));
    }
    return out;
  };
  // Physical screen pixels of a window's frame.
  read.rect = (id) => {
    const rect = {};
    if (!id || !rectById(id, rect)) return null;
    return {
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
    };
  };
  const minimized = user.func("int IsIconic(uintptr_t)");
  read.shown = (id) => !!id && !!visible(id) && !minimized(id);
  // The caption's Close button: the top-right corner of the window frame.
  read.closeBox = (id, x, y) => {
    const rect = {};
    if (!id || !rectById(id, rect)) return false;
    const scale = (dpiById(id) || 96) / 96;
    return (
      x >= rect.right - 54 * scale &&
      x < rect.right &&
      y >= rect.top &&
      y < rect.top + 44 * scale
    );
  };
  return read;
}
// The taskbar and desktop by window class.
function shellPart(className) {
  if (/^Shell_(?:Secondary)?TrayWnd$/.test(className))
    return { id: "taskbar", name: "Taskbar" };
  if (/^(?:Progman|WorkerW)$/.test(className))
    return { id: "desktop", name: "Desktop" };
  return null;
}
// Explorer's dialog boxes. The Run box is one, and its title depends on the
// language of Windows, so all of them count as a place that runs a program.
// Windows names the class of its standard dialog box by this number.
const DIALOG = "#" + 32770;
function withBox(app, className) {
  return app && className === DIALOG && /^explorer(?:\.exe)?$/i.test(app.id)
    ? { ...app, box: true }
    : app;
}
const boxed = (app) => (app?.box ? { box: true } : {});
// The frame Windows draws around Store apps. It is not the app.
function frameHost(app) {
  return /^applicationframehost(?:\.exe)?$/i.test(app?.id || "");
}
// Null means unknown. The caller asks first in that case.
function readFront(platform = process.platform) {
  try {
    read ??= platform === "win32" ? windows() : () => null;
    return read();
  } catch {
    return null;
  }
}
function frontApp(platform = process.platform) {
  const app = readFront(platform);
  return app?.id ? { id: app.id, name: app.name, ...boxed(app) } : null;
}
// The app that owns the top-level window at a physical screen point, and the
// app a process id belongs to. Windows only; elsewhere undefined (unknown).
function reader() {
  if (process.platform !== "win32") return null;
  try {
    read ??= windows();
    return read;
  } catch {
    return null;
  }
}
function appAt(x, y) {
  const r = reader();
  if (!r?.at || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  try {
    const app = r.at(Math.round(x), Math.round(y));
    return app?.id ? { id: app.id, name: app.name, pid: app.pid } : null;
  } catch {
    return null;
  }
}
function appOf(pid) {
  const r = reader();
  if (!r?.pid || !Number.isSafeInteger(pid) || pid <= 0) return undefined;
  try {
    const app = r.pid(pid);
    return app?.id ? { id: app.id, name: app.name, pid } : null;
  } catch {
    return null;
  }
}
function appOfWindow(id) {
  const r = reader();
  if (!r?.window || !Number.isSafeInteger(id) || id <= 0) return undefined;
  try {
    const app = r.window(id);
    return app?.id ? { id: app.id, name: app.name, pid: app.pid } : null;
  } catch {
    return null;
  }
}
// Windows by handle (Windows only; elsewhere undefined, which means
// unknown). { hwnd, app, title }: app as frontApp names it, or a shell part.
function windowInfo(id) {
  const r = reader();
  if (!r?.info || !Number.isSafeInteger(id) || id <= 0) return undefined;
  try {
    const info = r.info(id);
    if (!info) return null;
    const app = info.app?.id
      ? {
          id: info.app.id,
          name: info.app.name,
          pid: info.app.pid,
          ...boxed(info.app),
        }
      : null;
    return { hwnd: info.hwnd, app, title: info.title };
  } catch {
    return null;
  }
}
function frontWindow() {
  const r = reader();
  if (!r?.frontId) return undefined;
  try {
    return windowInfo(r.frontId()) ?? null;
  } catch {
    return null;
  }
}
function windowAt(x, y) {
  const r = reader();
  if (!r?.atId || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  try {
    return windowInfo(r.atId(Math.round(x), Math.round(y))) ?? null;
  } catch {
    return null;
  }
}
// Handles of the visible top-level windows, or undefined where unknown.
function topWindows() {
  const r = reader();
  if (!r?.top) return undefined;
  try {
    return r.top();
  } catch {
    return undefined;
  }
}
// Handles of the windows an app shows, front to back (Store apps included).
function windowsOf(pid) {
  const all = topWindows();
  if (!all || !Number.isSafeInteger(pid) || pid <= 0) return [];
  return all.filter((id) => windowInfo(id)?.app?.pid === pid);
}
// The window in front, in physical screen pixels, or null.
function frontRect() {
  const r = reader();
  if (!r?.rect) return null;
  try {
    return r.rect(r.frontId());
  } catch {
    return null;
  }
}
// A window's frame in physical screen pixels, or null once it is closed,
// hidden or minimized. Only reads.
function windowRect(id) {
  const r = reader();
  if (!r?.shown || !Number.isSafeInteger(id)) return null;
  try {
    return r.shown(id) ? r.rect(id) : null;
  } catch {
    return null;
  }
}
function closeBox(id, x, y) {
  const r = reader();
  if (!r?.closeBox || !Number.isSafeInteger(id)) return false;
  try {
    return r.closeBox(id, Math.round(x), Math.round(y));
  } catch {
    return false;
  }
}
// The name of the taskbar button at a point in physical pixels, read
// locally through UI Automation (Windows only). The control map doesn't
// cover the taskbar, and on Windows 11 a hit test at a point stops at the
// taskbar's frame, so this lists its buttons. Resolves "" on failure.
function taskbarNameAt(x, y, timeout = 3000) {
  if (
    process.platform !== "win32" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  )
    return Promise.resolve("");
  const script =
    "Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase;" +
    "Add-Type -Name D -Namespace W -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetProcessDpiAwarenessContext(System.IntPtr v);';" +
    "[void][W.D]::SetProcessDpiAwarenessContext([IntPtr](-4));" +
    "$A=[System.Windows.Automation.AutomationElement];" +
    "$c=New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty,'Shell_TrayWnd');" +
    "$t=$A::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children,$c);" +
    "$b=New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button);" +
    "$p=New-Object System.Windows.Point " +
    Math.round(x) +
    "," +
    Math.round(y) +
    ";" +
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" +
    "if($t){foreach($e in $t.FindAll([System.Windows.Automation.TreeScope]::Descendants,$b)){if($e.Current.BoundingRectangle.Contains($p)){$e.Current.Name;break}}}";
  return new Promise((resolve) => {
    require("node:child_process").execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { timeout, windowsHide: true, encoding: "utf8" },
      (error, out) => resolve(error ? "" : String(out).trim().slice(0, 200)),
    );
  });
}
module.exports = {
  shellPart,
  taskbarNameAt,
  frontApp,
  appAt,
  appOf,
  frameHost,
  appOfWindow,
  windowInfo,
  withBox,
  frontWindow,
  windowAt,
  topWindows,
  windowsOf,
  closeBox,
  frontRect,
  windowRect,
};
