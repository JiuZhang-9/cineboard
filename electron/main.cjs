const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron')
const path = require('node:path')
const { checkForUpdates, installUpdate } = require('./update.cjs')
const projectService = require('./project.cjs')
const exportService = require('./export.cjs')
const { registerMediaScheme, handleMediaProtocol } = require('./protocol.cjs')

registerMediaScheme()


const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
const APP_ID = 'com.cineboard.app'

let mainWindow = null

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
}

app.setAppUserModelId(APP_ID)
app.setName('CineBoard')

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:status', payload)
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    title: 'CineBoard',
    backgroundColor: '#0e0e10',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'))
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isDev && url.startsWith(process.env.VITE_DEV_SERVER_URL || '')) return
    event.preventDefault()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function registerIpc() {
  ipcMain.handle('app:get-version', () => app.getVersion())
  ipcMain.handle('app:get-platform', () => process.platform)
  ipcMain.handle('app:get-launch-project', async () => {
    const dir = process.env.CINEBOARD_OPEN_PROJECT
    if (!dir) return null
    try {
      return await projectService.openProject(dir)
    } catch {
      return null
    }
  })

  ipcMain.handle('dialog:choose-video', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择影片',
      properties: ['openFile'],
      filters: [
        {
          name: '视频',
          extensions: [
            'mp4', 'mov', 'm4v', 'mkv', 'avi', 'webm',
            'mts', 'm2ts', 'mpg', 'mpeg', 'mxf', 'ts', 'vob',
          ],
        },
        { name: '所有文件', extensions: ['*'] },
      ],
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('dialog:choose-project-folder', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择项目文件夹',
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('dialog:choose-project-parent', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择工程保存位置',
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('shell:show-item', (_event, targetPath) => {
    if (typeof targetPath === 'string' && targetPath.length > 0) {
      shell.showItemInFolder(targetPath)
    }
    return true
  })

  ipcMain.handle('project:create', async (_event, videoPath, parentDir) => {
    return projectService.createProjectFromVideo(videoPath, parentDir)
  })

  ipcMain.handle('project:create-sample', async () => {
    return projectService.createSampleProject()
  })

  ipcMain.handle('project:relink', async (_event, dir, videoPath) => {
    return projectService.relinkProject(dir, videoPath)
  })

  ipcMain.handle('project:open', async (_event, dir) => {
    return projectService.openProject(dir)
  })

  ipcMain.handle('project:save', async (_event, project) => {
    return projectService.saveProject(project)
  })

  ipcMain.handle('analyze:shots', async (_event, dir, threshold) => {
    return projectService.analyzeShots(dir, threshold)
  })

  ipcMain.handle('media:capture-frame', async (_event, dir, timeSeconds) => {
    return projectService.captureFrame(dir, timeSeconds)
  })

  ipcMain.handle(
    'media:set-representative-frame',
    async (_event, dir, shotId, frame) => {
      return projectService.setRepresentativeFrame(dir, shotId, frame)
    },
  )

  ipcMain.handle('export:project', async (_event, dir) => {
    const result = await exportService.exportProject(dir)
    const missingNote =
      result.missingFrames > 0
        ? `\n\n有 ${result.missingFrames} 个镜头没有代表帧，PDF 中显示为占位。`
        : ''
    const box = {
      type: 'info',
      title: '导出完成',
      message: `已导出 ${result.shots} 个镜头`,
      detail: `镜头表：${result.csvPath}\n分镜 PDF：${result.pdfPath}${missingNote}`,
      buttons: ['打开导出文件夹', '关闭'],
      defaultId: 0,
      cancelId: 1,
    }
    const pendingBox =
      mainWindow && !mainWindow.isDestroyed()
        ? dialog.showMessageBox(mainWindow, box)
        : dialog.showMessageBox(box)
    void pendingBox.then((response) => {
      if (response.response === 0) {
        shell.showItemInFolder(result.pdfPath)
      }
    })
    return result
  })

  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged) {
      sendUpdateStatus({ state: 'dev', message: '开发模式不检查更新。' })
      return { ok: false, message: '开发模式不检查更新。' }
    }
    try {
      const result = await checkForUpdates(sendUpdateStatus)
      return {
        ok: true,
        version: result?.version ?? null,
        updated: result?.updated ?? false,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      sendUpdateStatus({ state: 'error', message })
      return { ok: false, message }
    }
  })

  ipcMain.handle('update:install', () => {
    if (!app.isPackaged) return false
    return installUpdate()
  })
}

function registerUpdater() {
  if (!app.isPackaged) return

  setTimeout(() => {
    checkForUpdates(sendUpdateStatus).catch((error) => {
      sendUpdateStatus({
        state: 'error',
        message: error instanceof Error ? error.message : String(error),
      })
    })
  }, 3000)
}

app.whenReady().then(() => {
  handleMediaProtocol()
  registerIpc()
  registerUpdater()
  if (!isDev) Menu.setApplicationMenu(null)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
