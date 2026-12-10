const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const media = require('./media.cjs')

const fsp = fs.promises
const PROJECT_VERSION = 1

function projectsRoot() {
  return path.join(app.getPath('userData'), 'projects')
}

function projectFilePath(dir) {
  return path.join(dir, 'project.json')
}

function safeSlug(value) {
  const slug = String(value || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  return slug || 'project'
}

async function pathExists(targetPath) {
  try {
    await fsp.access(targetPath)
    return true
  } catch {
    return false
  }
}

async function saveProject(project) {
  if (!project || typeof project.dir !== 'string' || !project.dir) {
    throw new Error('工程目录无效。')
  }
  const next = {
    version: PROJECT_VERSION,
    id: project.id,
    name: project.name,
    dir: project.dir,
    createdAt: Number(project.createdAt) || Date.now(),
    updatedAt: Date.now(),
    media: project.media,
    shots: Array.isArray(project.shots) ? project.shots : [],
  }
  await fsp.mkdir(project.dir, { recursive: true })
  const targetPath = projectFilePath(project.dir)
  const temporaryPath = `${targetPath}.tmp`
  await fsp.writeFile(temporaryPath, JSON.stringify(next, null, 2), 'utf8')
  await fsp.rename(temporaryPath, targetPath)
  return next
}

async function openProject(dir) {
  if (typeof dir !== 'string' || !dir) throw new Error('工程目录无效。')
  const targetPath = projectFilePath(dir)
  const raw = await fsp.readFile(targetPath, 'utf8')
  const project = JSON.parse(raw)
  if (!project || typeof project !== 'object') throw new Error('工程文件格式不正确。')
  if (!project.media || typeof project.media !== 'object') throw new Error('工程缺少媒体信息。')

  const playbackPath = project.media.playbackPath
  const originalPath = project.media.originalPath
  if (playbackPath && !(await pathExists(playbackPath))) {
    if (originalPath && (await pathExists(originalPath))) {
      project.media.playbackPath = originalPath
    } else {
      throw new Error('工程引用的影片不存在，请重新定位原片。')
    }
  }

  project.dir = dir
  project.shots = Array.isArray(project.shots) ? project.shots : []
  return project
}

async function createProjectFromVideo(videoPath) {
  if (typeof videoPath !== 'string' || !videoPath) throw new Error('没有收到影片路径。')
  const resolvedVideoPath = path.resolve(videoPath)
  const stats = await fsp.stat(resolvedVideoPath)
  if (!stats.isFile()) throw new Error('选择的不是文件。')

  const info = await media.probeVideo(resolvedVideoPath)
  if (!info.duration) throw new Error('无法读取影片时长。')

  const id = crypto.randomUUID()
  const name = path.basename(resolvedVideoPath, path.extname(resolvedVideoPath)) || '未命名项目'
  const dir = path.join(projectsRoot(), `${safeSlug(name)}-${id.slice(0, 8)}`)
  await fsp.mkdir(dir, { recursive: true })
  await fsp.mkdir(path.join(dir, 'captures'), { recursive: true })

  const extension = path.extname(resolvedVideoPath).toLowerCase()
  const directPlayback =
    ['.mp4', '.m4v', '.mov', '.webm'].includes(extension) &&
    ['h264', 'vp9', 'av1'].includes(info.videoCodec.toLowerCase())

  let playbackPath = resolvedVideoPath
  let proxyGenerated = false
  if (!directPlayback) {
    const proxyPath = path.join(dir, 'proxy.mp4')
    await media.createProxy(resolvedVideoPath, proxyPath)
    playbackPath = proxyPath
    proxyGenerated = true
  }

  const thumbnailPath = path.join(dir, 'thumbnail.jpg')
  try {
    await media.extractFrame(
      playbackPath,
      Math.min(1, Math.max(0, info.duration * 0.1)),
      thumbnailPath,
      480,
    )
  } catch {
    // 缩略图失败不影响工程创建
  }

  let filmstripPaths = []
  try {
    filmstripPaths = await media.extractFilmstrip(playbackPath, info.duration, dir, 10)
  } catch {
    filmstripPaths = []
  }

  let waveformPath = null
  if (info.hasAudio) {
    const candidate = path.join(dir, 'waveform.png')
    try {
      await media.createWaveform(playbackPath, candidate)
      waveformPath = candidate
    } catch {
      waveformPath = null
    }
  }

  const now = Date.now()
  const project = {
    version: PROJECT_VERSION,
    id,
    name,
    dir,
    createdAt: now,
    updatedAt: now,
    media: {
      originalPath: resolvedVideoPath,
      playbackPath,
      duration: info.duration,
      width: info.width,
      height: info.height,
      fps: info.fps,
      hasAudio: info.hasAudio,
      videoCodec: info.videoCodec,
      container: info.container,
      thumbnailPath: (await pathExists(thumbnailPath)) ? thumbnailPath : null,
      waveformPath,
      filmstripPaths,
      proxyGenerated,
    },
    shots: [],
  }

  return saveProject(project)
}

function parseCutTimes(stderr) {
  const times = []
  const pattern = /pts_time:([0-9]+(?:\.[0-9]+)?)/g
  let match
  while ((match = pattern.exec(stderr)) !== null) {
    const value = Number(match[1])
    if (Number.isFinite(value) && value > 0) times.push(value)
  }
  return times
}

async function analyzeShots(dir, threshold = 0.3) {
  const project = await openProject(dir)
  const duration = Number(project.media.duration) || 0
  if (duration <= 0) throw new Error('工程缺少有效的影片时长。')

  const playbackPath = project.media.playbackPath
  if (!(await pathExists(playbackPath))) throw new Error('找不到用于分析的影片。')

  const safeThreshold = Math.min(0.9, Math.max(0.05, Number(threshold) || 0.3))
  const filter = `select='gt(scene,${safeThreshold})',showinfo`
  const { stderr } = await media.run(media.ffmpegPath(), [
    '-hide_banner',
    '-nostdin',
    '-i', playbackPath,
    '-filter:v', filter,
    '-an',
    '-f', 'null',
    '-',
  ], { timeout: 15 * 60 * 1000 })

  const detected = parseCutTimes(stderr)
    .filter((time) => time > 0.25 && time < duration - 0.2)
    .sort((a, b) => a - b)

  const cuts = []
  for (const time of detected) {
    if (cuts.length === 0 || time - cuts[cuts.length - 1] >= 0.4) {
      cuts.push(time)
    }
  }

  const boundaries = [0, ...cuts, duration]
  const previousShots = Array.isArray(project.shots) ? project.shots : []
  const noteFor = (start) => {
    let best = null
    for (const shot of previousShots) {
      const distance = Math.abs(Number(shot.start) - start)
      if (distance <= 0.75 && (best === null || distance < best.distance)) {
        best = { distance, note: shot.note || '' }
      }
    }
    return best?.note || ''
  }

  const shots = []
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index]
    const end = boundaries[index + 1]
    if (end - start < 0.05) continue
    shots.push({
      id: crypto.randomUUID(),
      start,
      end,
      representativeTime: start + (end - start) / 2,
      note: noteFor(start),
    })
  }

  const next = {
    ...project,
    shots,
  }
  return saveProject(next)
}

async function captureFrame(dir, timeSeconds) {
  const project = await openProject(dir)
  const duration = Number(project.media.duration) || 0
  const time = Math.min(Math.max(0, Number(timeSeconds) || 0), Math.max(0, duration - 0.05))
  const capturesDir = path.join(dir, 'captures')
  await fsp.mkdir(capturesDir, { recursive: true })

  const sourcePath = (await pathExists(project.media.originalPath))
    ? project.media.originalPath
    : project.media.playbackPath
  const outputPath = path.join(capturesDir, `frame-${Date.now()}.png`)
  await media.captureFrame(sourcePath, time, outputPath)
  return { path: outputPath }
}

module.exports = {
  projectsRoot,
  createProjectFromVideo,
  openProject,
  saveProject,
  analyzeShots,
  captureFrame,
}
