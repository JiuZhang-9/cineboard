const { test } = require('node:test')
const assert = require('node:assert/strict')
const { CineBoardGitHubProvider } = require('../electron/update-provider.cjs')

const API = 'https://api.github.com/repos/JiuZhang-9/cineboard'
const DOWNLOAD = 'https://github.com/JiuZhang-9/cineboard/releases/download'

const LATEST_RELEASE = {
  tag_name: 'v1.2.0',
  name: 'CineBoard 1.2.0',
  body: 'release notes',
  published_at: '2026-12-15T00:00:00Z',
  assets: [
    {
      name: 'latest.yml',
      browser_download_url: `${DOWNLOAD}/v1.2.0/latest.yml`,
    },
    {
      name: 'CineBoard-Setup-1.2.0.exe',
      browser_download_url: `${DOWNLOAD}/v1.2.0/CineBoard-Setup-1.2.0.exe`,
    },
    {
      name: 'CineBoard-Setup-1.2.0.exe.blockmap',
      browser_download_url: `${DOWNLOAD}/v1.2.0/CineBoard-Setup-1.2.0.exe.blockmap`,
    },
  ],
}

const OLD_RELEASE = {
  tag_name: 'v1.1.0',
  assets: [
    {
      name: 'CineBoard-Setup-1.1.0.exe.blockmap',
      browser_download_url: `${DOWNLOAD}/v1.1.0/CineBoard-Setup-1.1.0.exe.blockmap`,
    },
  ],
}

const LATEST_YML = [
  'version: 1.2.0',
  'files:',
  '  - url: CineBoard-Setup-1.2.0.exe',
  '    sha512: abc123',
  '    size: 165125666',
  'path: CineBoard-Setup-1.2.0.exe',
  'sha512: abc123',
  'releaseDate: "2026-12-15T00:00:00.000Z"',
].join('\n')

function createFetch(requests = []) {
  return async (url) => {
    requests.push(String(url))
    if (url === `${API}/releases/latest`) {
      return new Response(JSON.stringify(LATEST_RELEASE), { status: 200 })
    }
    if (url === `${API}/releases/tags/v1.1.0`) {
      return new Response(JSON.stringify(OLD_RELEASE), { status: 200 })
    }
    if (url === `${DOWNLOAD}/v1.2.0/latest.yml`) {
      return new Response(LATEST_YML, { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }
}

test('provider reads latest release and latest.yml from api.github.com', async () => {
  const requests = []
  const provider = new CineBoardGitHubProvider(
    { fetchImpl: createFetch(requests) },
    null,
    {},
  )
  const info = await provider.getLatestVersion()

  assert.equal(info.version, '1.2.0')
  assert.equal(info.releaseName, 'CineBoard 1.2.0')
  assert.equal(info.files[0].sha512, 'abc123')
  assert.ok(requests.includes(`${API}/releases/latest`))
  assert.ok(requests.includes(`${DOWNLOAD}/v1.2.0/latest.yml`))
})

test('provider resolves installer to the release asset URL', async () => {
  const provider = new CineBoardGitHubProvider(
    { fetchImpl: createFetch() },
    null,
    {},
  )
  const info = await provider.getLatestVersion()
  const files = provider.resolveFiles(info)

  assert.equal(files.length, 1)
  assert.equal(
    files[0].url.href,
    `${DOWNLOAD}/v1.2.0/CineBoard-Setup-1.2.0.exe`,
  )
  assert.equal(files[0].info.sha512, 'abc123')
})

test('provider finds new and old blockmap URLs for differential download', async () => {
  const provider = new CineBoardGitHubProvider(
    { fetchImpl: createFetch() },
    null,
    {},
  )
  await provider.getLatestVersion()
  const [oldUrl, newUrl] = await provider.getBlockMapFiles(
    null,
    '1.1.0',
    '1.2.0',
  )

  assert.equal(
    newUrl.href,
    `${DOWNLOAD}/v1.2.0/CineBoard-Setup-1.2.0.exe.blockmap`,
  )
  assert.equal(
    oldUrl.href,
    `${DOWNLOAD}/v1.1.0/CineBoard-Setup-1.1.0.exe.blockmap`,
  )
})

test('provider falls back to a placeholder old blockmap when release is missing', async () => {
  const provider = new CineBoardGitHubProvider(
    { fetchImpl: createFetch() },
    null,
    {},
  )
  await provider.getLatestVersion()
  const [oldUrl] = await provider.getBlockMapFiles(null, '1.0.0', '1.2.0')

  assert.equal(oldUrl.hostname, 'invalid.local')
})

test('provider rejects when latest release has no latest.yml', async () => {
  const fetchWithoutYml = async (url) => {
    if (url === `${API}/releases/latest`) {
      return new Response(
        JSON.stringify({
          ...LATEST_RELEASE,
          assets: LATEST_RELEASE.assets.filter(
            (asset) => asset.name !== 'latest.yml',
          ),
        }),
        { status: 200 },
      )
    }
    return new Response('not found', { status: 404 })
  }
  const provider = new CineBoardGitHubProvider(
    { fetchImpl: fetchWithoutYml },
    null,
    {},
  )

  await assert.rejects(provider.getLatestVersion(), /latest\.yml/)
})
