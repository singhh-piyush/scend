const { contextBridge, ipcRenderer: ipc } = require("electron");
const allowed = [
  "save",
  "saveOptions",
  "settings",
  "activity",
  "taskLogs",
  "windows",
  "checkUpdates",
  "automaticUpdates",
  "startAtLogin",
  "windowsBar",
  "pointerMode",
  "showCursor",
  "driverSetting",
  "studio",
  "account",
  "routerModels",
  "gatewayModels",
  "localModels",
  "localSetup",
  "localGuide",
  "whisperInstall",
  "phononInstall",
  "setupProgress",
  "permissions",
  "testScreen",

  "replyLink",
  "getKey",
  "launch",
];
contextBridge.exposeInMainWorld("scend", {
  on(fn) {
    ipc.on("desktop", (_, name, value) => fn(name, value));
  },
  send(name) {
    if (["desktopReady", "quit", "revise"].includes(name)) ipc.send(name);
  },
  invoke(name, ...args) {
    if (allowed.includes(name)) return ipc.invoke(name, ...args);
  },
});
