const { protocol } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { Readable } = require('node:stream')

const MEDIA_SCHEME = 'cineboard-media'

const MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.mts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.mxf': 'application/mxf',
  '.ts': 'video/mp2t',
  '.vob': 'video/dvd',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
}

function registerMediaScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
      },
    },
  ])
}

function contentTypeFor(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
}

function parseRangeHeader(rangeHeader, size) {
  if (!rangeHeader) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
  if (!match) return null

  let start = match[1] === '' ? null : Number(match[1])
  let end = match[2] === '' ? null : Number(match[2])

  if (start === null && end === null) return null
  if (start === null) {
    start = Math.max(0, size - end)
    end = size - 1
  } else if (end === null || end >= size) {
    end = size - 1
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    return { invalid: true }
  }
  return { start, end }
}

async function handleMediaRequest(request) {
  try {
    const url = new URL(request.url)
    const filePath = url.searchParams.get('path')
    if (!filePath || !path.isAbsolute(filePath)) {
      return new Response('无效的媒体路径。', { status: 400 })
    }

    const stats = await fs.promises.stat(filePath)
    if (!stats.isFile()) {
      return new Response('媒体不存在。', { status: 404 })
    }

    const headers = {
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Type': contentTypeFor(filePath),
    }
    const range = parseRangeHeader(request.headers.get('range'), stats.size)

    if (range?.invalid) {
      return new Response('请求范围无效。', {
        status: 416,
        headers: { 'Content-Range': `bytes */${stats.size}` },
      })
    }

    if (range) {
      const length = range.end - range.start + 1
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${stats.size}`
      headers['Content-Length'] = String(length)
      if (request.method === 'HEAD') {
        return new Response(null, { status: 206, headers })
      }
      const stream = fs.createReadStream(filePath, {
        start: range.start,
        end: range.end,
      })
      return new Response(Readable.toWeb(stream), { status: 206, headers })
    }

    headers['Content-Length'] = String(stats.size)
    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers })
    }
    const stream = fs.createReadStream(filePath)
    return new Response(Readable.toWeb(stream), { status: 200, headers })
  } catch (error) {
    return new Response(
      error instanceof Error ? error.message : '媒体读取失败。',
      { status: 404 },
    )
  }
}

function handleMediaProtocol() {
  protocol.handle(MEDIA_SCHEME, handleMediaRequest)
}

module.exports = {
  registerMediaScheme,
  handleMediaProtocol,
  MEDIA_SCHEME,
}
