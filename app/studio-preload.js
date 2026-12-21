const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("studioPlatform", process.platform);
contextBridge.exposeInMainWorld("studio", (name, value) =>
  ipcRenderer.invoke("studio:request", name, value),
);
