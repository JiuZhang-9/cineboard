const fs = require('node:fs/promises')
const path = require('node:path')
const { readProjectFile } = require('./project.cjs')
const media = require('./media.cjs')
const { renderAnimatic } = require('./animatic.cjs')

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath)
    return true
  } catch {
    return false
  }
}

function exportStamp() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('')
}

function frameToken(shot) {
  return String(shot.id).replace(/[^A-Za-z0-9_-]/g, '') || 'shot'
}

async function ensureFramePath(project, shot, cacheDir) {
  if (shot.representativeFramePath && await pathExists(shot.representativeFramePath)) {
    return shot.representativeFramePath
  }
  const sourcePath = (await pathExists(project.media.originalPath))
    ? project.media.originalPath
    : project.media.playbackPath
  if (!sourcePath || !(await pathExists(sourcePath))) {
    throw new Error('Animatic 导出需要可访问的原片或代理。')
  }
  const rate = project.media.fpsNum / project.media.fpsDen
  const safeFrame = Math.min(
    Math.max(0, Math.round(Number(shot.representativeFrame) || 0)),
    Math.max(0, shot.endFrame - 1),
  )
  const seconds = ((safeFrame + 0.5) * project.media.fpsDen) / project.media.fpsNum
  const outputPath = path.join(
    cacheDir,
    `${frameToken(shot)}-${safeFrame}.jpg`,
  )
  if (!(await pathExists(outputPath))) {
    await media.captureFrame(sourcePath, seconds, outputPath)
  }
  return outputPath
}

async function exportAnimatic(dir, options, { onProgress } = {}) {
  const project = await readProjectFile(dir)
  if (!project.shots.length) throw new Error('工程还没有镜头，无法导出 Animatic。')

  const exportDir = path.join(dir, 'exports', exportStamp())
  const cacheDir = path.join(dir, '.animatic-frames')
  await fs.mkdir(exportDir, { recursive: true })
  await fs.mkdir(cacheDir, { recursive: true })

  const framePaths = {}
  for (const shot of project.shots) {
    framePaths[shot.id] = await ensureFramePath(project, shot, cacheDir)
  }

  const mediaPath = (await pathExists(project.media.originalPath))
    ? project.media.originalPath
    : project.media.playbackPath
  if (!mediaPath || !(await pathExists(mediaPath))) {
    throw new Error('找不到用于音频合成的影片。')
  }

  const outputPath = path.join(exportDir, 'animatic.mp4')
  const result = await renderAnimatic({
    project,
    framePaths,
    mediaPath,
    ffmpegPath: media.ffmpegPath(),
    ffprobePath: media.ffprobePath(),
    outputPath,
    width: options.width,
    height: options.height,
    fps: options.fps,
    includeAudio: options.includeAudio,
    signal: options.signal,
    onProgress: (value, seconds) => onProgress?.({ value, seconds }),
  })

  return {
    dir: exportDir,
    animaticPath: result.outputPath,
    shots: project.shots.length,
    missingFrames: 0,
  }
}

module.exports = {
  exportAnimatic,
}
