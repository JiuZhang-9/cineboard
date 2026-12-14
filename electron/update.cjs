const { app, net } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { downloadFile, normalizeDigest } = require('./update-download.cjs')

const OWNER = 'JiuZhang-9'
const REPO = 'cineboard'
const LATEST_RELEASE_API = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`
const USER_AGENT = 'CineBoard-Updater'

let pendingInstallerPath = null

function normalizeVersion(value) {
  return String(value || '').trim().replace(/^v/i, '')
}

function compareVersions(first, second) {
  const left = normalizeVersion(first).split('.').map((part) => Number.parseInt(part, 10) || 0)
  const right = normalizeVersion(second).split('.').map((part) => Number.parseInt(part, 10) || 0)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const a = left[index] || 0
    const b = right[index] || 0
    if (a > b) return 1
    if (a < b) return -1
  }
  return 0
}

function getFetch() {
  if (net && typeof net.fetch === 'function') {
    return net.fetch.bind(net)
  }
  return fetch
}

async function githubFetch(url, headers) {
  return getFetch()(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'X-GitHub-Api-Version': '2022-11-28',
      ...headers,
    },
    redirect: 'follow',
  })
}

async function checkForUpdates(onStatus) {
  onStatus({ state: 'checking' })

  const response = await githubFetch(LATEST_RELEASE_API, {
    Accept: 'application/vnd.github+json',
  })
  if (!response.ok) {
    throw new Error(`GitHub API 请求失败（HTTP ${response.status}）。`)
  }

  const release = await response.json()
  const latestVersion = normalizeVersion(release.tag_name)
  const currentVersion = normalizeVersion(app.getVersion())

  if (compareVersions(latestVersion, currentVersion) <= 0) {
    onStatus({ state: 'not-available', version: latestVersion })
    return { ok: true, updated: false, version: latestVersion }
  }

  const asset = (release.assets || []).find((item) =>
    /^CineBoard-Setup-.*\.exe$/i.test(item.name || ''),
  )
  if (!asset) {
    throw new Error('最新版本没有找到 Windows 安装包。')
  }

  onStatus({ state: 'available', version: latestVersion, size: asset.size })

  const destination = path.join(
    app.getPath('temp'),
    `CineBoard-Setup-${latestVersion}.exe`,
  )
  const expectedDigest = normalizeDigest(asset.digest)

  await downloadFile({
    url: asset.url,
    destination,
    totalSize: Number(asset.size),
    expectedSha256: expectedDigest,
    fetchImpl: getFetch(),
    headers: { 'X-GitHub-Api-Version': '2022-11-28' },
    onProgress: (progress) => {
      onStatus({
        state: 'downloading',
        version: latestVersion,
        percent: progress.percent ?? 0,
        transferred: progress.transferred,
        total: progress.total,
        speed: progress.speed,
        etaSeconds: progress.etaSeconds,
      })
    },
  })

  const stats = await fs.promises.stat(destination)
  if (asset.size && stats.size !== asset.size) {
    await fs.promises.rm(destination, { force: true })
    throw new Error('更新包大小校验失败。')
  }

  pendingInstallerPath = destination
  onStatus({ state: 'downloaded', version: latestVersion, size: stats.size })
  return {
    ok: true,
    updated: true,
    version: latestVersion,
    path: destination,
  }
}

function installUpdate() {
  if (!pendingInstallerPath) return false

  const installerPath = pendingInstallerPath
  pendingInstallerPath = null

  const child = spawn(
    installerPath,
    ['--updated', '/S', '--force-run'],
    {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    },
  )
  child.unref()

  setTimeout(() => app.quit(), 600)
  return true
}

module.exports = {
  checkForUpdates,
  installUpdate,
}
