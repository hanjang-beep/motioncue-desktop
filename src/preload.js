const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("motionCue", {
  getInitialState: () => ipcRenderer.invoke("get-initial-state"),
  setConfig: (config) => ipcRenderer.invoke("set-config", config),
  calibrate: () => ipcRenderer.invoke("calibrate"),
  openSensorUrl: (url) => ipcRenderer.invoke("open-sensor-url", url),
  refreshBridge: () => ipcRenderer.invoke("refresh-bridge"),
  showOverlay: () => ipcRenderer.invoke("show-overlay"),
  hideOverlay: () => ipcRenderer.invoke("hide-overlay"),
  onConfig: (callback) => {
    ipcRenderer.on("config", (_event, value) => callback(value));
  },
  onMotion: (callback) => {
    ipcRenderer.on("motion", (_event, value) => callback(value));
  },
  onStatus: (callback) => {
    ipcRenderer.on("status", (_event, value) => callback(value));
  },
  onBridge: (callback) => {
    ipcRenderer.on("bridge", (_event, value) => callback(value));
  }
});
