const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('cineboardApi', {
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  getPlatform: () => ipcRenderer.invoke('app:get-platform'),
  getLaunchProject: () => ipcRenderer.invoke('app:get-launch-project'),
  chooseVideo: () => ipcRenderer.invoke('dialog:choose-video'),
  chooseProjectFolder: () => ipcRenderer.invoke('dialog:choose-project-folder'),
  chooseProjectParent: () =>
    ipcRenderer.invoke('dialog:choose-project-parent'),
  createProject: (videoPath, parentDir) =>
    ipcRenderer.invoke('project:create', videoPath, parentDir ?? null),
  createSampleProject: () => ipcRenderer.invoke('project:create-sample'),
  relinkProject: (dir, videoPath) =>
    ipcRenderer.invoke('project:relink', dir, videoPath),
  openProject: (dir) => ipcRenderer.invoke('project:open', dir),
  saveProject: (project) => ipcRenderer.invoke('project:save', project),
  analyzeShots: (dir, threshold) =>
    ipcRenderer.invoke('analyze:shots', dir, threshold),
  captureFrame: (dir, timeSeconds) =>
    ipcRenderer.invoke('media:capture-frame', dir, timeSeconds),
  setRepresentativeFrame: (dir, shotId, frame) =>
    ipcRenderer.invoke('media:set-representative-frame', dir, shotId, frame),
  exportProject: (dir) => ipcRenderer.invoke('export:project', dir),
  showItemInFolder: (targetPath) =>
    ipcRenderer.invoke('shell:show-item', targetPath),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('update:status', handler)
    return () => ipcRenderer.removeListener('update:status', handler)
  },
})
