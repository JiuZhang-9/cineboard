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
  relinkProject: (dir, videoPath, allowRescale = false) =>
    ipcRenderer.invoke(
      'project:relink',
      dir,
      videoPath,
      Boolean(allowRescale),
    ),
  openProject: (dir) => ipcRenderer.invoke('project:open', dir),
  saveProject: (project) => ipcRenderer.invoke('project:save', project),
  flushProject: (dir) => ipcRenderer.invoke('project:flush', dir),
  analyzeShots: (dir, threshold) =>
    ipcRenderer.invoke('analyze:shots', dir, threshold),
  captureFrame: (dir, timeSeconds) =>
    ipcRenderer.invoke('media:capture-frame', dir, timeSeconds),
  setRepresentativeFrame: (dir, shotId, frame) =>
    ipcRenderer.invoke('media:set-representative-frame', dir, shotId, frame),
  exportProject: (dir, formats) =>
    ipcRenderer.invoke('export:project', dir, formats ?? null),
  exportAnimatic: (dir, options) =>
    ipcRenderer.invoke('animatic:export', dir, options),
  cancelAnimaticExport: () => ipcRenderer.send('animatic:cancel', null),
  onAnimaticProgress: (callback) => {
    const handler = (_event, progress) => callback(progress)
    ipcRenderer.on('animatic:progress', handler)
    return () => ipcRenderer.removeListener('animatic:progress', handler)
  },
  listLocalAiModels: (endpoint, options) =>
    ipcRenderer.invoke('ai:list-models', endpoint, options ?? null),
  analyzeShotWithLocalAi: (input) =>
    ipcRenderer.invoke('ai:analyze-shot', input),
  confirmClose: () => ipcRenderer.send('app:confirm-close', null),
  onPrepareClose: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('app:prepare-close', handler)
    return () => ipcRenderer.removeListener('app:prepare-close', handler)
  },
  showItemInFolder: (targetPath) =>
    ipcRenderer.invoke('shell:show-item', targetPath),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  getAutoCheckUpdates: () => ipcRenderer.invoke('update:get-auto-check'),
  setAutoCheckUpdates: (enabled) =>
    ipcRenderer.invoke('update:set-auto-check', enabled !== false),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('update:status', handler)
    return () => ipcRenderer.removeListener('update:status', handler)
  },
})
