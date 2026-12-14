const { app, net } = require('electron')
const { autoUpdater } = require('electron-updater')
const { CineBoardGitHubProvider } = require('./update-provider.cjs')

let initialized = false
let downloadedVersion = null
let lastVersion = null
let emitStatus = () => {}

function emit(status) {
  try {
    emitStatus(status)
  } catch {
    // 渲染层尚未就绪时忽略状态推送。
  }
}

function initUpdater(onStatus) {
  emitStatus = onStatus
  if (initialized) return
  initialized = true

  // electron-updater 官方 GitHubProvider 会请求 github.com 的 releases.atom，
  // 在本网络下会被重置；用自定义 provider 只走 api.github.com + Release CDN。
  autoUpdater.setFeedURL({
    provider: 'custom',
    updateProvider: CineBoardGitHubProvider,
    owner: 'JiuZhang-9',
    repo: 'cineboard',
    fetchImpl: (url, init) => net.fetch(url, init),
  })

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowDowngrade = false
  autoUpdater.allowPrerelease = false
  autoUpdater.disableWebInstaller = true

  autoUpdater.on('checking-for-update', () => {
    emit({ state: 'checking' })
  })

  autoUpdater.on('update-available', (info) => {
    lastVersion = info?.version || null
    emit({ state: 'available', version: lastVersion || undefined })
  })

  autoUpdater.on('update-not-available', (info) => {
    emit({ state: 'not-available', version: info?.version || undefined })
  })

  autoUpdater.on('download-progress', (progress) => {
    const total = Number(progress.total) || 0
    const transferred = Number(progress.transferred) || 0
    const speed = Number(progress.bytesPerSecond) || 0
    emit({
      state: 'downloading',
      version: lastVersion || undefined,
      percent: Math.round(Number(progress.percent) || 0),
      transferred,
      total,
      speed,
      etaSeconds:
        speed > 0
          ? Math.max(0, Math.ceil((total - transferred) / speed))
          : undefined,
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    downloadedVersion = info?.version || lastVersion
    lastVersion = downloadedVersion
    emit({ state: 'downloaded', version: downloadedVersion || undefined })
  })

  autoUpdater.on('error', (error) => {
    emit({
      state: 'error',
      version: lastVersion || undefined,
      message:
        error instanceof Error ? error.message : String(error || '更新失败'),
    })
  })
}

async function checkForUpdates(onStatus) {
  initUpdater(onStatus)
  if (!app.isPackaged) {
    emit({ state: 'dev', message: '开发模式不检查更新。' })
    return { ok: false, updated: false, version: null }
  }

  const result = await autoUpdater.checkForUpdates()
  const info = result?.updateInfo
  const currentVersion = app.getVersion()
  return {
    ok: true,
    updated: Boolean(info?.version && info.version !== currentVersion),
    version: info?.version || null,
  }
}

function installUpdate() {
  if (!downloadedVersion) return false

  const version = downloadedVersion
  downloadedVersion = null
  setImmediate(() => {
    try {
      // 静默安装并在完成后启动新版本；工程已在调用前 flush。
      autoUpdater.quitAndInstall(true, true)
    } catch (error) {
      downloadedVersion = version
      emit({
        state: 'error',
        version,
        message:
          error instanceof Error ? error.message : '启动更新安装失败。',
      })
    }
  })
  return true
}

module.exports = {
  checkForUpdates,
  installUpdate,
}
