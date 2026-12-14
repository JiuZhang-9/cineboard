const path = require('node:path')
const yaml = require('js-yaml')
// 深引用 Provider 基类，避免 provider 模块在单元测试里加载 Electron 主进程代码。
const { Provider } = require('electron-updater/out/providers/Provider')

const OWNER = 'JiuZhang-9'
const REPO = 'cineboard'
const API_BASE = `https://api.github.com/repos/${OWNER}/${REPO}`
const USER_AGENT = 'CineBoard-Updater'

function normalizeVersion(value) {
  return String(value || '')
    .trim()
    .replace(/^v/i, '')
}

/**
 * 只走 api.github.com 的 electron-updater provider。
 *
 * 官方 GitHubProvider 会先请求 github.com 的 releases.atom，在本网络下会被
 * 重置连接；这里改成：
 * - releases/latest + latest.yml 走 api.github.com / Release 资产地址
 * - 安装包与 blockmap 使用 browser_download_url（GitHub Release CDN）
 *
 * 差分下载、缓存和校验仍由 electron-updater 负责。
 */
class CineBoardGitHubProvider extends Provider {
  constructor(options, updater, runtimeOptions) {
    super(runtimeOptions)
    this.options = options || {}
    this.updater = updater
    this.fetchImpl =
      typeof this.options.fetchImpl === 'function'
        ? this.options.fetchImpl
        : fetch
    this.latestAssets = new Map()
    this.latestVersion = null
    this.releaseAssets = new Map()
  }

  get isUseMultipleRangeRequest() {
    // Release 资产最终落在 S3，和官方 GitHubProvider 保持一致。
    return false
  }

  installerNameFor(version) {
    return `CineBoard-Setup-${normalizeVersion(version)}.exe`
  }

  request(url, headers) {
    return this.fetchImpl(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'X-GitHub-Api-Version': '2022-11-28',
        ...headers,
      },
      redirect: 'follow',
    })
  }

  async requestJson(url) {
    const response = await this.request(url, {
      Accept: 'application/vnd.github+json',
    })
    if (!response.ok) {
      throw new Error(`GitHub API 请求失败（HTTP ${response.status}）。`)
    }
    return response.json()
  }

  rememberRelease(release) {
    const assets = new Map()
    for (const asset of release.assets || []) {
      if (asset?.name && asset.browser_download_url) {
        assets.set(asset.name, asset.browser_download_url)
      }
    }
    this.latestAssets = assets
    return assets
  }

  async getLatestVersion() {
    const release = await this.requestJson(`${API_BASE}/releases/latest`)
    const assets = this.rememberRelease(release)
    const channelFileUrl = assets.get('latest.yml')
    if (!channelFileUrl) {
      throw new Error('最新版本缺少 latest.yml。')
    }

    const response = await this.request(channelFileUrl, {
      Accept: 'application/octet-stream',
    })
    if (!response.ok) {
      throw new Error(`更新清单下载失败（HTTP ${response.status}）。`)
    }
    const info = yaml.load(await response.text())
    if (!info || !info.version) {
      throw new Error('更新清单内容无效。')
    }

    info.version = normalizeVersion(info.version)
    info.releaseName = release.name
    info.releaseNotes = release.body
    info.releaseDate = release.published_at
    this.latestVersion = info.version
    return info
  }

  resolveFiles(updateInfo) {
    const files =
      updateInfo.files && updateInfo.files.length > 0
        ? updateInfo.files
        : [
            {
              url: updateInfo.path,
              sha512: updateInfo.sha512,
              size: updateInfo.size,
            },
          ]

    return files.map((fileInfo) => {
      const name = path.basename(String(fileInfo.url || ''))
      const downloadUrl = this.latestAssets.get(name)
      if (!downloadUrl) {
        throw new Error(`最新版本缺少文件：${name}`)
      }
      return { url: new URL(downloadUrl), info: fileInfo }
    })
  }

  async releaseAssetsFor(version) {
    const safeVersion = normalizeVersion(version)
    if (this.releaseAssets.has(safeVersion)) {
      return this.releaseAssets.get(safeVersion)
    }

    let release = null
    for (const tag of [`v${safeVersion}`, safeVersion]) {
      try {
        release = await this.requestJson(
          `${API_BASE}/releases/tags/${encodeURIComponent(tag)}`,
        )
        break
      } catch {
        // 尝试下一个 tag 形式
      }
    }
    if (!release) throw new Error('找不到旧版本 Release。')

    const assets = new Map()
    for (const asset of release.assets || []) {
      if (asset?.name && asset.browser_download_url) {
        assets.set(asset.name, asset.browser_download_url)
      }
    }
    this.releaseAssets.set(safeVersion, assets)
    return assets
  }

  async getBlockMapFiles(baseUrl, oldVersion, newVersion) {
    const newBlockMapUrl = this.latestAssets.get(
      `${this.installerNameFor(newVersion)}.blockmap`,
    )
    if (!newBlockMapUrl) {
      throw new Error('最新版本缺少 blockmap 文件。')
    }

    // 旧 blockmap 优先使用 electron-updater 的本地缓存；这里的 URL 只
    // 在缓存缺失时才会被下载。找不到旧 Release 时给一个占位地址，让
    // electron-updater 自动回退到完整下载。
    let oldBlockMapUrl = null
    try {
      const assets = await this.releaseAssetsFor(oldVersion)
      oldBlockMapUrl =
        assets.get(`${this.installerNameFor(oldVersion)}.blockmap`) || null
    } catch {
      oldBlockMapUrl = null
    }

    return [
      new URL(oldBlockMapUrl || 'https://invalid.local/old.blockmap'),
      new URL(newBlockMapUrl),
    ]
  }
}

module.exports = {
  CineBoardGitHubProvider,
}
