const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { createReadStream, createWriteStream } = require('node:fs')
const { once } = require('node:events')

const DEFAULT_SEGMENTS = 8
const DEFAULT_MIN_SEGMENT_SIZE = 8 * 1024 * 1024
const DEFAULT_STALL_TIMEOUT = 45 * 1000
const DEFAULT_MAX_RETRIES = 8
const DEFAULT_RETRY_DELAY = 1500
const PROGRESS_INTERVAL = 250

function normalizeDigest(value) {
  return String(value || '')
    .replace(/^sha256:/i, '')
    .trim()
    .toLowerCase()
}

/**
 * 把安装包切成若干连续分段。小文件自动退化为单段。
 * 返回的每一段都是闭区间 [start, end]。
 */
function buildSegmentPlan(
  totalSize,
  segmentCount = DEFAULT_SEGMENTS,
  minSegmentSize = DEFAULT_MIN_SEGMENT_SIZE,
) {
  const size = Number(totalSize)
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error('更新包大小无效。')
  }
  const desired = Math.max(1, Math.floor(Number(segmentCount) || 1))
  const minimum = Math.max(1, Math.floor(Number(minSegmentSize) || 1))
  const count = Math.max(1, Math.min(desired, Math.ceil(size / minimum)))
  const base = Math.floor(size / count)
  const segments = []
  let start = 0
  for (let index = 0; index < count; index += 1) {
    const length = index === count - 1 ? size - start : base
    const end = start + length - 1
    segments.push({ index, start, end, length })
    start = end + 1
  }
  return segments
}

function partPath(destination, index) {
  return `${destination}.part${index}`
}

function metaPath(destination) {
  return `${destination}.parts.json`
}

async function fileSize(filePath) {
  try {
    const stats = await fsp.stat(filePath)
    return stats.isFile() ? stats.size : 0
  } catch {
    return 0
  }
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
}

async function clearParts(destination) {
  for (let index = 0; index <= DEFAULT_SEGMENTS; index += 1) {
    await fsp.rm(partPath(destination, index), { force: true })
  }
  await fsp.rm(metaPath(destination), { force: true })
  await fsp.rm(`${destination}.assembling`, { force: true })
}

async function readResumeMeta(destination, totalSize, digest, segmentCount) {
  try {
    const raw = await fsp.readFile(metaPath(destination), 'utf8')
    const meta = JSON.parse(raw)
    return (
      Number(meta.totalSize) === totalSize &&
      normalizeDigest(meta.digest) === digest &&
      Number(meta.segmentCount) === segmentCount
    )
  } catch {
    return false
  }
}

async function writeResumeMeta(destination, totalSize, digest, segmentCount) {
  await fsp.writeFile(
    metaPath(destination),
    JSON.stringify({ totalSize, digest, segmentCount }),
    'utf8',
  )
}

async function assembleParts(destination, partPaths, totalSize) {
  const assembling = `${destination}.assembling`
  await fsp.rm(assembling, { force: true })
  const output = createWriteStream(assembling)
  const failed = new Promise((_, reject) => output.once('error', reject))

  try {
    for (const filePath of partPaths) {
      const input = createReadStream(filePath)
      for await (const chunk of input) {
        if (!output.write(chunk)) {
          await once(output, 'drain')
        }
      }
    }
    output.end()
    await Promise.race([
      once(output, 'finish'),
      failed,
    ])
  } catch (error) {
    output.destroy()
    await fsp.rm(assembling, { force: true })
    throw error
  }

  const size = await fileSize(assembling)
  if (size !== totalSize) {
    await fsp.rm(assembling, { force: true })
    throw new Error('更新包大小校验失败。')
  }
  await fsp.rm(destination, { force: true })
  await fsp.rename(assembling, destination)
}

async function downloadSegment(options) {
  const {
    url,
    destination,
    segment,
    fetchImpl,
    headers,
    stallTimeoutMs,
    maxRetries,
    retryDelayMs,
    addBytes,
    onRetry,
  } = options
  const filePath = partPath(destination, segment.index)
  let attempt = 0

  while (true) {
    let local = await fileSize(filePath)
    if (local > segment.length) {
      await fsp.rm(filePath, { force: true })
      local = 0
    }
    if (local === segment.length) return

    const start = segment.start + local
    attempt += 1
    const controller = new AbortController()
    let stallTimer = null
    let handle = null
    const resetStall = () => {
      if (stallTimer) clearTimeout(stallTimer)
      stallTimer = setTimeout(
        () => controller.abort(),
        Math.max(100, stallTimeoutMs),
      )
    }

    try {
      resetStall()
      const response = await fetchImpl(url, {
        headers: {
          'User-Agent': 'CineBoard-Updater',
          Accept: 'application/octet-stream',
          ...headers,
          Range: `bytes=${start}-${segment.end}`,
        },
        redirect: 'follow',
        signal: controller.signal,
      })

      if (response.status === 416 && local === segment.length) return
      if (
        response.status !== 206 &&
        !(response.status === 200 && start === 0)
      ) {
        throw new Error(`分段下载失败（HTTP ${response.status}）。`)
      }
      if (!response.body || typeof response.body.getReader !== 'function') {
        throw new Error('更新下载流不可用。')
      }

      const reader = response.body.getReader()
      handle = await fsp.open(filePath, local > 0 ? 'r+' : 'w')
      let position = local
      while (local < segment.length) {
        const { done, value } = await reader.read()
        if (done) break
        resetStall()
        const remaining = segment.length - local
        const chunk =
          value.length > remaining ? value.subarray(0, remaining) : value
        if (chunk.length > 0) {
          await handle.write(Buffer.from(chunk), 0, chunk.length, position)
          position += chunk.length
          local += chunk.length
          addBytes(chunk.length)
        }
      }
      try {
        await reader.cancel()
      } catch {
        // 流已结束时 cancel 可能失败，忽略。
      }
      if (local >= segment.length) return
      throw new Error('下载连接提前结束。')
    } catch (error) {
      if (attempt > maxRetries) {
        throw new Error(
          `下载多次中断（${error instanceof Error ? error.message : '网络错误'}）。进度已保留，重新检查更新会从断点继续。`,
        )
      }
      onRetry?.({ index: segment.index, attempt, error })
      await sleep(Math.min(15000, retryDelayMs * attempt))
    } finally {
      if (stallTimer) clearTimeout(stallTimer)
      if (handle) await handle.close().catch(() => {})
    }
  }
}

/**
 * 多连接分段下载安装包：
 * - 8 段并发 Range 请求（小文件自动减少段数）
 * - 分段文件保留在磁盘，失败/重启后从断点续传
 * - 45s 无数据自动中断并重试
 * - 下载完成后校验大小与 SHA-256
 */
async function downloadFile(options) {
  const {
    url,
    destination,
    totalSize,
    expectedSha256 = '',
    fetchImpl = globalThis.fetch,
    headers = {},
    segmentCount = DEFAULT_SEGMENTS,
    minSegmentSize = DEFAULT_MIN_SEGMENT_SIZE,
    stallTimeoutMs = DEFAULT_STALL_TIMEOUT,
    maxRetries = DEFAULT_MAX_RETRIES,
    retryDelayMs = DEFAULT_RETRY_DELAY,
    onProgress,
    onRetry,
  } = options || {}

  if (!url) throw new Error('缺少更新包地址。')
  if (!destination) throw new Error('缺少下载目标路径。')
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持下载。')

  const size = Number(totalSize)
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error('更新包大小无效。')
  }
  const digest = normalizeDigest(expectedSha256)
  await fsp.mkdir(path.dirname(destination), { recursive: true })

  const existingSize = await fileSize(destination)
  if (existingSize > 0) {
    if (existingSize === size && digest) {
      const existingDigest = await sha256File(destination)
      if (existingDigest === digest) {
        onProgress?.({
          transferred: size,
          total: size,
          percent: 100,
          speed: 0,
          etaSeconds: 0,
        })
        return { path: destination, size }
      }
    }
    // 旧版单文件下载无法安全续传，直接清掉重新分段。
    await fsp.rm(destination, { force: true })
  }

  const segments = buildSegmentPlan(size, segmentCount, minSegmentSize)
  const segmentPaths = segments.map((segment) =>
    partPath(destination, segment.index),
  )
  const resumable = await readResumeMeta(
    destination,
    size,
    digest,
    segments.length,
  )
  if (!resumable) {
    await clearParts(destination)
    await writeResumeMeta(destination, size, digest, segments.length)
  }

  for (let index = 0; index < segments.length; index += 1) {
    const length = await fileSize(segmentPaths[index])
    if (length > segments[index].length) {
      await fsp.rm(segmentPaths[index], { force: true })
    }
  }

  let transferred = 0
  for (const filePath of segmentPaths) {
    transferred += await fileSize(filePath)
  }

  const sessionStartBytes = transferred
  const sessionStartAt = Date.now()
  let lastReportAt = 0
  const report = (force = false) => {
    const now = Date.now()
    if (!force && now - lastReportAt < PROGRESS_INTERVAL) return
    lastReportAt = now
    const elapsed = Math.max(0.001, (now - sessionStartAt) / 1000)
    const speed = Math.max(0, (transferred - sessionStartBytes) / elapsed)
    onProgress?.({
      transferred,
      total: size,
      percent: Math.min(100, Math.round((transferred / size) * 100)),
      speed,
      etaSeconds:
        speed > 0
          ? Math.max(0, Math.ceil((size - transferred) / speed))
          : undefined,
    })
  }
  report(true)

  const addBytes = (delta) => {
    transferred += delta
    report()
  }

  await Promise.all(
    segments.map((segment) =>
      downloadSegment({
        url,
        destination,
        segment,
        fetchImpl,
        headers,
        stallTimeoutMs,
        maxRetries,
        retryDelayMs,
        addBytes,
        onRetry,
      }),
    ),
  )

  let assembledBytes = 0
  for (let index = 0; index < segments.length; index += 1) {
    const length = await fileSize(segmentPaths[index])
    if (length !== segments[index].length) {
      throw new Error('更新包分段不完整，请重新检查更新。')
    }
    assembledBytes += length
  }
  if (assembledBytes !== size) {
    throw new Error('更新包大小校验失败。')
  }

  await assembleParts(destination, segmentPaths, size)

  if (digest) {
    const actualDigest = await sha256File(destination)
    if (actualDigest !== digest) {
      await fsp.rm(destination, { force: true })
      await clearParts(destination)
      throw new Error('更新包完整性校验失败，已清理损坏文件。')
    }
  }

  await clearParts(destination)
  onProgress?.({
    transferred: size,
    total: size,
    percent: 100,
    speed: 0,
    etaSeconds: 0,
  })
  return { path: destination, size }
}

module.exports = {
  DEFAULT_SEGMENTS,
  DEFAULT_MIN_SEGMENT_SIZE,
  buildSegmentPlan,
  downloadFile,
  normalizeDigest,
  sha256File,
}
