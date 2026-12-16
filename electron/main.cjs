const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron')
const path = require('node:path')
const fsp = require('node:fs/promises')
const { checkForUpdates, installUpdate } = require('./update.cjs')
const projectService = require('./project.cjs')
const exportService = require('./export.cjs')
const animaticService = require('./animatic-export.cjs')
const localAi = require('./local-ai.cjs')
const { registerMediaScheme, handleMediaProtocol } = require('./protocol.cjs')

registerMediaScheme()


const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
const APP_ID = 'com.cineboard.app'

let mainWindow = null
let closing = false
let closeFallbackTimer = null
let animaticController = null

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

function updateSettingsFile() {
  return path.join(app.getPath('userData'), 'update-settings.json')
}

async function readUpdateSettings() {
  try {
    const raw = await fsp.readFile(updateSettingsFile(), 'utf8')
    const parsed = JSON.parse(raw)
    return { autoCheck: parsed?.autoCheck !== false }
  } catch {
    return { autoCheck: true }
  }
}

async function writeUpdateSettings(patch) {
  const current = await readUpdateSettings()
  const next = { ...current, ...patch }
  try {
    await fsp.writeFile(updateSettingsFile(), JSON.stringify(next, null, 2), 'utf8')
  } catch {
    // 写入失败时设置只在本次会话生效。
  }
  return next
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

  mainWindow.on('close', (event) => {
    if (closing || !mainWindow || mainWindow.webContents.isDestroyed()) {
      return
    }
    event.preventDefault()
    mainWindow.webContents.send('app:prepare-close')
    if (closeFallbackTimer) clearTimeout(closeFallbackTimer)
    closeFallbackTimer = setTimeout(() => {
      closeFallbackTimer = null
      if (!mainWindow || mainWindow.isDestroyed()) return
      closing = true
      mainWindow.close()
    }, 4000)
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

  ipcMain.handle('project:relink', async (_event, dir, videoPath, allowRescale) => {
    return projectService.relinkProject(dir, videoPath, {
      allowRescale: Boolean(allowRescale),
    })
  })

  ipcMain.handle('project:open', async (_event, dir) => {
    return projectService.openProject(dir)
  })

  ipcMain.handle('project:save', async (_event, project) => {
    return projectService.saveProject(project)
  })

  ipcMain.handle('project:flush', async (_event, dir) => {
    await projectService.flushProject(dir)
    return true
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

  ipcMain.handle('export:project', async (_event, dir, formats) => {
    const result = await exportService.exportProject(dir, formats)
    const files = [
      result.csvPath,
      result.pdfPath,
      result.pptxPath,
      result.xlsxPath,
      result.fcp7Path,
      result.fcpxmlPath,
    ].filter(Boolean)
    const missingNote =
      result.missingFrames > 0
        ? `\n\n有 ${result.missingFrames} 个镜头没有代表帧，对应位置显示占位。`
        : ''
    const box = {
      type: 'info',
      title: '导出完成',
      message: `已导出 ${result.shots} 个镜头`,
      detail: `${files.map((filePath) => path.basename(filePath)).join('\n')}${missingNote}`,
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
        shell.showItemInFolder(files.at(-1) || result.dir)
      }
    })
    return result
  })

  ipcMain.handle('animatic:export', async (_event, dir, options) => {
    animaticController = new AbortController()
    try {
      return await animaticService.exportAnimatic(dir, {
        ...options,
        signal: animaticController.signal,
      }, {
        onProgress: (progress) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('animatic:progress', progress)
          }
        },
      })
    } finally {
      animaticController = null
    }
  })

  ipcMain.on('animatic:cancel', () => {
    animaticController?.abort()
  })

  ipcMain.handle('ai:list-models', async (_event, endpoint, options) => {
    return localAi.listLocalModels(endpoint, options || {})
  })

  ipcMain.handle('ai:analyze-shot', async (_event, input) => {
    const project = await projectService.readProjectFile(input.dir)
    const shot = project.shots.find((item) => item.id === input.shotId)
    if (!shot || !shot.representativeFramePath) {
      throw new Error('所选镜头缺少可用代表帧。')
    }
    return localAi.analyzeShot({
      endpoint: input.endpoint,
      model: input.model,
      apiKey: input.apiKey,
      allowRemote: input.allowRemote === true,
      imagePath: shot.representativeFramePath,
      shot,
      index: Number(input.index) || 0,
    })
  })

  ipcMain.on('app:confirm-close', () => {
    if (closeFallbackTimer) {
      clearTimeout(closeFallbackTimer)
      closeFallbackTimer = null
    }
    closing = true
    mainWindow?.close()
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

  ipcMain.handle('update:get-auto-check', async () => {
    const settings = await readUpdateSettings()
    return settings.autoCheck
  })

  ipcMain.handle('update:set-auto-check', async (_event, enabled) => {
    const next = await writeUpdateSettings({ autoCheck: enabled !== false })
    return next.autoCheck
  })

  ipcMain.handle('update:install', () => {
    if (!app.isPackaged) return false
    return installUpdate()
  })
}

function registerUpdater() {
  if (!app.isPackaged) return

  // 启动后自动检查一次（可在设置中关闭）；网络抖动（如 ERR_CONNECTION_RESET）时静默重试一次。
  let retried = false
  const check = async () => {
    const settings = await readUpdateSettings()
    if (!settings.autoCheck) return
    checkForUpdates(sendUpdateStatus).catch((error) => {
      sendUpdateStatus({
        state: 'error',
        message: error instanceof Error ? error.message : String(error),
      })
      if (!retried) {
        retried = true
        setTimeout(() => {
          readUpdateSettings()
            .then((next) => {
              if (!next.autoCheck) return
              return checkForUpdates(sendUpdateStatus)
            })
            .catch(() => {})
        }, 6000)
      }
    })
  }
  setTimeout(check, 3000)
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
