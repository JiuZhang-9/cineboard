const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const {
  buildSegmentPlan,
  downloadFile,
  normalizeDigest,
} = require('../electron/update-download.cjs')

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function startServer(payload, options = {}) {
  const requests = []
  let delayedOnce = false
  const server = http.createServer((req, res) => {
    requests.push(req.headers.range || null)
    const range = req.headers.range
    const match = range ? /bytes=(\d+)-(\d+)/.exec(range) : null
    const delay =
      options.delayFirstRangeMs &&
      match &&
      Number(match[1]) === 0 &&
      !delayedOnce
    if (delay) delayedOnce = true

    const send = () => {
      if (!match) {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': payload.length,
        })
        res.end(payload)
        return
      }
      const start = Number(match[1])
      const end = Math.min(Number(match[2]), payload.length - 1)
      if (start >= payload.length) {
        res.writeHead(416, {
          'Content-Range': `bytes */${payload.length}`,
        })
        res.end()
        return
      }
      res.writeHead(206, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${payload.length}`,
        'Accept-Ranges': 'bytes',
      })
      res.end(payload.subarray(start, end + 1))
    }

    if (delay) setTimeout(send, options.delayFirstRangeMs)
    else send()
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        requests,
        url: `http://127.0.0.1:${server.address().port}/installer.exe`,
      })
    })
  })
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve))
}

async function withTempDir(run) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cineboard-update-test-'))
  try {
    await run(dir)
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
}

test('buildSegmentPlan covers the file in contiguous segments', () => {
  const plan = buildSegmentPlan(100, 4, 1)
  assert.equal(plan.length, 4)
  assert.equal(plan[0].start, 0)
  assert.equal(plan.at(-1).end, 99)
  for (let index = 1; index < plan.length; index += 1) {
    assert.equal(plan[index].start, plan[index - 1].end + 1)
  }
  assert.equal(
    plan.reduce((total, segment) => total + segment.length, 0),
    100,
  )
})

test('buildSegmentPlan keeps small files single-segment', () => {
  const plan = buildSegmentPlan(4 * 1024 * 1024, 8, 8 * 1024 * 1024)
  assert.equal(plan.length, 1)
  assert.equal(plan[0].length, 4 * 1024 * 1024)
})

test('normalizeDigest accepts the GitHub sha256 prefix', () => {
  assert.equal(normalizeDigest('sha256:ABC123'), 'abc123')
  assert.equal(normalizeDigest(''), '')
})

test('downloadFile assembles segments and verifies SHA-256', async () => {
  const payload = crypto.randomBytes(512 * 1024)
  const { server, url, requests } = await startServer(payload)
  try {
    await withTempDir(async (dir) => {
      const destination = path.join(dir, 'installer.exe')
      const progress = []
      const result = await downloadFile({
        url,
        destination,
        totalSize: payload.length,
        expectedSha256: `sha256:${sha256(payload)}`,
        fetchImpl: fetch,
        segmentCount: 4,
        minSegmentSize: 1,
        onProgress: (item) => progress.push(item),
      })

      assert.equal(result.size, payload.length)
      const actual = await fsp.readFile(destination)
      assert.ok(actual.equals(payload))
      assert.equal(
        await fsp.readFile(`${destination}.parts.json`).catch(() => null),
        null,
      )
      assert.ok(progress.some((item) => item.percent === 100))
      assert.ok(requests.filter(Boolean).length >= 4)
    })
  } finally {
    await closeServer(server)
  }
})

test('downloadFile resumes existing part files', async () => {
  const payload = crypto.randomBytes(256 * 1024)
  const { server, url, requests } = await startServer(payload)
  try {
    await withTempDir(async (dir) => {
      const destination = path.join(dir, 'installer.exe')
      const digest = sha256(payload)
      const plan = buildSegmentPlan(payload.length, 4, 1)
      const seeded = Math.floor(plan[0].length / 2)
      await fsp.writeFile(
        `${destination}.part0`,
        payload.subarray(0, seeded),
      )
      await fsp.writeFile(
        `${destination}.parts.json`,
        JSON.stringify({
          totalSize: payload.length,
          digest,
          segmentCount: plan.length,
        }),
      )

      await downloadFile({
        url,
        destination,
        totalSize: payload.length,
        expectedSha256: digest,
        fetchImpl: fetch,
        segmentCount: 4,
        minSegmentSize: 1,
      })

      const actual = await fsp.readFile(destination)
      assert.ok(actual.equals(payload))
      assert.ok(requests.includes(`bytes=${seeded}-${plan[0].end}`))
    })
  } finally {
    await closeServer(server)
  }
})

test('downloadFile rejects a corrupted package', async () => {
  const payload = crypto.randomBytes(128 * 1024)
  const { server, url } = await startServer(payload)
  try {
    await withTempDir(async (dir) => {
      const destination = path.join(dir, 'installer.exe')
      await assert.rejects(
        downloadFile({
          url,
          destination,
          totalSize: payload.length,
          expectedSha256: '0'.repeat(64),
          fetchImpl: fetch,
          segmentCount: 2,
          minSegmentSize: 1,
        }),
        /完整性校验失败/,
      )
      await assert.rejects(fsp.stat(destination))
    })
  } finally {
    await closeServer(server)
  }
})

test('downloadFile retries a stalled segment', async () => {
  const payload = crypto.randomBytes(128 * 1024)
  const { server, url } = await startServer(payload, {
    delayFirstRangeMs: 800,
  })
  try {
    await withTempDir(async (dir) => {
      const destination = path.join(dir, 'installer.exe')
      await downloadFile({
        url,
        destination,
        totalSize: payload.length,
        expectedSha256: sha256(payload),
        fetchImpl: fetch,
        segmentCount: 2,
        minSegmentSize: 1,
        stallTimeoutMs: 150,
        maxRetries: 5,
        retryDelayMs: 20,
      })
      const actual = await fsp.readFile(destination)
      assert.ok(actual.equals(payload))
    })
  } finally {
    await closeServer(server)
  }
})
