const { contextBridge, ipcRenderer: ipc, webFrame } = require("electron");
contextBridge.exposeInMainWorld("scend", {
  zoom: () => webFrame.getZoomFactor(),
  on: (name, fn) => {
    if (["ui", "mark", "clear", "narrate", "annotate"].includes(name))
      ipc.on(name, (_, ...args) => fn(...args));
  },
  send: (name, ...args) => {
    if (
      [
        "resize",
        "stop",
        "hide",
        "quit",
        "result",
        "audio",
        "talked",
        "silenceReader",
        "command",
        "rest",
        "warm",
        "pillMenu",
        "openDesktop",
        "narrate:hover",
        "narrate:close",
        "annotate:hover",
        "annotate:close",
        "layer:placed",
        "question",
      ].includes(name)
    )
      ipc.send(name, ...args);
  },
  invoke: (name, ...args) => {
    if (
      [
        "voice",
        "settings",
        "windows",
        "activity",
        "checkWhisper",
        "localGuide",
      ].includes(name)
    )
      return ipc.invoke(name, ...args);
  },
});
