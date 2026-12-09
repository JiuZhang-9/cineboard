const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('cineboardApi', {
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  getPlatform: () => ipcRenderer.invoke('app:get-platform'),
  chooseVideo: () => ipcRenderer.invoke('dialog:choose-video'),
  chooseProjectFolder: () => ipcRenderer.invoke('dialog:choose-project-folder'),
  showItemInFolder: (targetPath) => ipcRenderer.invoke('shell:show-item', targetPath),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('update:status', handler)
    return () => ipcRenderer.removeListener('update:status', handler)
  },
})
