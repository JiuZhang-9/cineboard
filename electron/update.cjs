const { app, net } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')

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

async function streamToFile(response, destination, onProgress) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    throw new Error('更新下载流不可用。')
  }

  const reader = response.body.getReader()
  const output = fs.createWriteStream(destination)
  let received = 0
  let lastPercent = -1

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = Buffer.from(value)
      received += chunk.length
      if (!output.write(chunk)) {
        await new Promise((resolve) => output.once('drain', resolve))
      }
      const percent = onProgress?.total
        ? Math.min(100, Math.round((received / onProgress.total) * 100))
        : 0
      if (percent !== lastPercent) {
        lastPercent = percent
        onProgress?.onPercent?.(percent, received)
      }
    }
    await new Promise((resolve, reject) => {
      output.end()
      output.on('finish', resolve)
      output.on('error', reject)
    })
  } catch (error) {
    output.destroy()
    throw error
  }

  return received
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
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
  await fs.promises.rm(destination, { force: true })

  const download = await githubFetch(asset.url, {
    Accept: 'application/octet-stream',
  })
  if (!download.ok) {
    throw new Error(`更新下载失败（HTTP ${download.status}）。`)
  }

  const total = Number(download.headers.get('content-length')) || asset.size || 0
  await streamToFile(download, destination, {
    total,
    onPercent: (percent, transferred) => {
      onStatus({
        state: 'downloading',
        version: latestVersion,
        percent,
        transferred,
        total,
      })
    },
  })

  const stats = await fs.promises.stat(destination)
  if (asset.size && stats.size !== asset.size) {
    await fs.promises.rm(destination, { force: true })
    throw new Error('更新包大小校验失败。')
  }

  const expectedDigest = String(asset.digest || '')
    .replace(/^sha256:/i, '')
    .trim()
    .toLowerCase()
  if (expectedDigest) {
    const actualDigest = await sha256File(destination)
    if (actualDigest !== expectedDigest) {
      await fs.promises.rm(destination, { force: true })
      throw new Error('更新包完整性校验失败。')
    }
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
