const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const media = require('./media.cjs')
const {
  SCHEMA_VERSION,
  migrateProject,
  normalizeBoard,
  normalizeShots,
  rateForMedia,
  mapShotIdsByOverlap,
  remapBoardShotIds,
  buildShotsFromCuts,
} = require('./shot-model.cjs')
const { durationToFrames } = require('./timecode.cjs')

const fsp = fs.promises

const saveQueues = new Map()

/**
 * Every write for one project directory is serialized. This prevents an older
 * full-project snapshot from landing after a newer one when several debounce
 * timers, exports and background services race.
 */
function enqueueSave(dir, task) {
  const previous = saveQueues.get(dir) || Promise.resolve()
  const next = previous.then(task, task)
  saveQueues.set(dir, next.catch(() => {}))
  return next
}

async function flushSaveQueue(dir) {
  await (saveQueues.get(dir) || Promise.resolve())
}

const SUPPORTED_VIDEO_CODECS = ['h264', 'vp9', 'av1']
const SUPPORTED_AUDIO_CODECS = ['aac', 'mp3', 'opus', 'vorbis', 'flac']
const MEDIA_MISSING_MESSAGE = '工程引用的影片不存在，请重新定位原片。'

function projectsRoot() {
  return path.join(app.getPath('documents'), 'CineBoard')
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

function canPlayDirectly(videoPath, info) {
  const extension = path.extname(videoPath).toLowerCase()
  const videoCodec = String(info.videoCodec || '').toLowerCase()
  const audioCodec = String(info.audioCodec || '').toLowerCase()
  return (
    !info.variableFrameRate &&
    ['.mp4', '.m4v', '.mov', '.webm'].includes(extension) &&
    SUPPORTED_VIDEO_CODECS.includes(videoCodec) &&
    (!info.hasAudio || SUPPORTED_AUDIO_CODECS.includes(audioCodec))
  )
}

async function preparePlayback(videoPath, dir, info) {
  if (canPlayDirectly(videoPath, info)) {
    return { playbackPath: videoPath, proxyGenerated: false }
  }
  const proxyPath = path.join(dir, 'proxy.mp4')
  await media.createProxy(videoPath, proxyPath, {
    num: info.fpsNum,
    den: info.fpsDen,
  })
  return { playbackPath: proxyPath, proxyGenerated: true }
}

async function generateArtifacts(playbackPath, duration, dir, hasAudio) {
  const thumbnailPath = path.join(dir, 'thumbnail.jpg')
  try {
    await media.extractFrame(
      playbackPath,
      Math.min(1, Math.max(0, duration * 0.1)),
      thumbnailPath,
      480,
    )
  } catch {
    // 缩略图失败不影响工程创建
  }

  let filmstripPaths = []
  try {
    filmstripPaths = await media.extractFilmstrip(
      playbackPath,
      duration,
      dir,
      10,
    )
  } catch {
    filmstripPaths = []
  }

  let waveformPath = null
  if (hasAudio) {
    const candidate = path.join(dir, 'waveform.png')
    try {
      await media.createWaveform(playbackPath, candidate)
      waveformPath = candidate
    } catch {
      waveformPath = null
    }
  }

  return {
    thumbnailPath: (await pathExists(thumbnailPath))
      ? thumbnailPath
      : null,
    filmstripPaths,
    waveformPath,
  }
}

/**
 * Files inside the project directory are stored relative to project.json so
 * the whole folder can be moved or copied. Media outside the project (for
 * example a linked original film) keeps its absolute path.
 */
function toPortablePath(dir, targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return targetPath
  if (!path.isAbsolute(targetPath)) return targetPath

  const relative = path.relative(dir, targetPath)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return targetPath
  }
  return relative.split(path.sep).join('/')
}

function toAbsolutePath(dir, targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return targetPath
  return path.isAbsolute(targetPath) ? targetPath : path.join(dir, targetPath)
}

function mediaToDisk(dir, mediaInfo) {
  return {
    ...mediaInfo,
    originalPath: toPortablePath(dir, mediaInfo.originalPath),
    playbackPath: toPortablePath(dir, mediaInfo.playbackPath),
    thumbnailPath: toPortablePath(dir, mediaInfo.thumbnailPath),
    waveformPath: toPortablePath(dir, mediaInfo.waveformPath),
    filmstripPaths: (mediaInfo.filmstripPaths || []).map((item) =>
      toPortablePath(dir, item),
    ),
  }
}

function shotsToDisk(dir, shots) {
  return shots.map((shot) => ({
    ...shot,
    representativeFramePath: toPortablePath(
      dir,
      shot.representativeFramePath,
    ),
  }))
}

function mediaToMemory(dir, mediaInfo) {
  return {
    ...mediaInfo,
    originalPath: toAbsolutePath(dir, mediaInfo.originalPath),
    playbackPath: toAbsolutePath(dir, mediaInfo.playbackPath),
    thumbnailPath: toAbsolutePath(dir, mediaInfo.thumbnailPath),
    waveformPath: toAbsolutePath(dir, mediaInfo.waveformPath),
    filmstripPaths: (mediaInfo.filmstripPaths || []).map((item) =>
      toAbsolutePath(dir, item),
    ),
  }
}

function shotsToMemory(dir, shots) {
  return shots.map((shot) => ({
    ...shot,
    representativeFramePath: toAbsolutePath(
      dir,
      shot.representativeFramePath,
    ),
  }))
}

async function saveProject(project) {
  if (!project || typeof project.dir !== 'string' || !project.dir) {
    throw new Error('工程目录无效。')
  }
  if (!project.media || typeof project.media !== 'object') {
    throw new Error('工程缺少媒体信息。')
  }

  const dir = project.dir
  const rate = rateForMedia(project.media)
  const duration = Math.max(0, Number(project.media.duration) || 0)
  const durationFrames = durationToFrames(duration, rate)
  const shots = normalizeShots(project.shots, { durationFrames })
  const board = normalizeBoard(project.board, shots)

  const next = {
    schemaVersion: SCHEMA_VERSION,
    id: project.id,
    name: project.name,
    dir,
    createdAt: Number(project.createdAt) || Date.now(),
    updatedAt: Date.now(),
    media: {
      ...project.media,
      duration,
      fps: rate.fps,
      fpsNum: rate.num,
      fpsDen: rate.den,
      hasAudio: Boolean(project.media.hasAudio),
      audioCodec: String(project.media.audioCodec || ''),
      videoCodec: String(project.media.videoCodec || ''),
      container: String(project.media.container || ''),
      thumbnailPath: project.media.thumbnailPath || null,
      waveformPath: project.media.waveformPath || null,
      filmstripPaths: Array.isArray(project.media.filmstripPaths)
        ? project.media.filmstripPaths
        : [],
      proxyGenerated: Boolean(project.media.proxyGenerated),
    },
    shots,
    board,
  }

  const diskProject = {
    schemaVersion: next.schemaVersion,
    id: next.id,
    name: next.name,
    createdAt: next.createdAt,
    updatedAt: next.updatedAt,
    media: mediaToDisk(dir, next.media),
    shots: shotsToDisk(dir, next.shots),
    board: next.board,
  }

  return enqueueSave(dir, async () => {
    await fsp.mkdir(dir, { recursive: true })
    const targetPath = projectFilePath(dir)
    const token = crypto.randomBytes(6).toString('hex')
    const temporaryPath = `${targetPath}.${process.pid}.${token}.tmp`
    try {
      await fsp.writeFile(
        temporaryPath,
        JSON.stringify(diskProject, null, 2),
        'utf8',
      )
      await fsp.rename(temporaryPath, targetPath)
    } catch (error) {
      await fsp.rm(temporaryPath, { force: true }).catch(() => {})
      throw error
    }
    return next
  })
}

async function flushProject(dir) {
  if (typeof dir !== 'string' || !dir) throw new Error('工程目录无效。')
  await flushSaveQueue(dir)
}

async function readProjectFile(dir) {
  if (typeof dir !== 'string' || !dir) throw new Error('工程目录无效。')
  const targetPath = projectFilePath(dir)
  const raw = await fsp.readFile(targetPath, 'utf8')
  const parsed = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('工程文件格式不正确。')
  }
  if (!parsed.media || typeof parsed.media !== 'object') {
    throw new Error('工程缺少媒体信息。')
  }

  const migrated = migrateProject(parsed)
  return {
    ...migrated,
    dir,
    media: mediaToMemory(dir, migrated.media),
    shots: shotsToMemory(dir, migrated.shots),
  }
}

async function openProject(dir) {
  const project = await readProjectFile(dir)
  const playbackPath = project.media.playbackPath
  if (!playbackPath || !(await pathExists(playbackPath))) {
    const originalPath = project.media.originalPath
    if (originalPath && (await pathExists(originalPath))) {
      project.media.playbackPath = originalPath
      project.originalMissing = false
    } else {
      throw new Error(MEDIA_MISSING_MESSAGE)
    }
  } else {
    const originalPath = project.media.originalPath
    project.originalMissing = !originalPath || !(await pathExists(originalPath))
  }
  return project
}

async function createProjectFromVideo(videoPath, parentDir) {
  if (typeof videoPath !== 'string' || !videoPath) {
    throw new Error('没有收到影片路径。')
  }
  const resolvedVideoPath = path.resolve(videoPath)
  const stats = await fsp.stat(resolvedVideoPath)
  if (!stats.isFile()) throw new Error('选择的不是文件。')

  const info = await media.probeVideo(resolvedVideoPath)
  if (!info.duration) throw new Error('无法读取影片时长。')

  const id = crypto.randomUUID()
  const name =
    path.basename(resolvedVideoPath, path.extname(resolvedVideoPath)) ||
    '未命名项目'

  let root = projectsRoot()
  if (parentDir && typeof parentDir === 'string') {
    root = path.resolve(parentDir)
    try {
      const rootStats = await fsp.stat(root)
      if (!rootStats.isDirectory()) {
        throw new Error('选择的保存位置不是文件夹。')
      }
    } catch {
      throw new Error('保存位置不可用。')
    }
  }

  const dir = path.join(root, `${safeSlug(name)}-${id.slice(0, 8)}`)
  await fsp.mkdir(dir, { recursive: true })
  await fsp.mkdir(path.join(dir, 'captures'), { recursive: true })

  const playback = await preparePlayback(resolvedVideoPath, dir, info)
  const playbackPath = playback.playbackPath
  const proxyGenerated = playback.proxyGenerated
  const artifacts = await generateArtifacts(
    playbackPath,
    info.duration,
    dir,
    info.hasAudio,
  )

  const now = Date.now()
  const project = {
    schemaVersion: SCHEMA_VERSION,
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
      fpsNum: info.fpsNum,
      fpsDen: info.fpsDen,
      hasAudio: info.hasAudio,
      audioCodec: info.audioCodec,
      videoCodec: info.videoCodec,
      container: info.container,
      thumbnailPath: artifacts.thumbnailPath,
      waveformPath: artifacts.waveformPath,
      filmstripPaths: artifacts.filmstripPaths,
      proxyGenerated,
    },
    shots: [],
  }

  return saveProject(project)
}

const RELINK_MISMATCH_MESSAGE =
  '所选影片与工程的时长或帧率不一致。继续会按新影片比例重排现有帧号，切点、标注和分镜墙卡片会尽量保留，但需要人工复核。'

function remapShotsForRelink(shots, ratio) {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1
  return shots.map((shot) => ({
    ...shot,
    startFrame: Math.max(0, Math.round(shot.startFrame * safeRatio)),
    endFrame: Math.max(1, Math.round(shot.endFrame * safeRatio)),
    representativeFrame: Math.max(
      0,
      Math.round(shot.representativeFrame * safeRatio),
    ),
  }))
}

async function relinkProject(dir, videoPath, options = {}) {
  if (typeof videoPath !== 'string' || !videoPath) {
    throw new Error('没有收到影片路径。')
  }
  const project = await readProjectFile(dir)
  const resolvedVideoPath = path.resolve(videoPath)
  const stats = await fsp.stat(resolvedVideoPath)
  if (!stats.isFile()) throw new Error('选择的不是文件。')

  const info = await media.probeVideo(resolvedVideoPath)
  if (!info.duration) throw new Error('无法读取影片时长。')

  const oldRate = rateForMedia(project.media)
  const newRate = rateForMedia(info)
  const oldDurationFrames = durationToFrames(project.media.duration, oldRate)
  const newDurationFrames = durationToFrames(info.duration, newRate)
  const durationTolerance = Math.max(0.1, 2 / newRate.fps)
  const matches =
    oldRate.num === newRate.num &&
    oldRate.den === newRate.den &&
    Math.abs(info.duration - Number(project.media.duration) || 0) <=
      durationTolerance

  if (!matches && !options.allowRescale) {
    throw new Error(RELINK_MISMATCH_MESSAGE)
  }

  const playback = await preparePlayback(resolvedVideoPath, dir, info)
  const artifacts = await generateArtifacts(
    playback.playbackPath,
    info.duration,
    dir,
    info.hasAudio,
  )

  const next = {
    ...project,
    originalMissing: false,
    updatedAt: Date.now(),
    media: {
      ...project.media,
      originalPath: resolvedVideoPath,
      playbackPath: playback.playbackPath,
      duration: info.duration,
      width: info.width,
      height: info.height,
      fps: info.fps,
      fpsNum: info.fpsNum,
      fpsDen: info.fpsDen,
      hasAudio: info.hasAudio,
      audioCodec: info.audioCodec,
      videoCodec: info.videoCodec,
      container: info.container,
      thumbnailPath: artifacts.thumbnailPath,
      waveformPath: artifacts.waveformPath,
      filmstripPaths: artifacts.filmstripPaths,
      proxyGenerated: playback.proxyGenerated,
    },
  }

  if (!matches && oldDurationFrames > 0) {
    next.shots = remapShotsForRelink(
      project.shots,
      newDurationFrames / oldDurationFrames,
    )
  }

  if (matches || options.allowRescale) {
    const backupPath = path.join(
      dir,
      `project.before-relink-${new Date()
        .toISOString()
        .replace(/[:.]/g, '-')}.json`,
    )
    if (await pathExists(projectFilePath(dir))) {
      await fsp.copyFile(projectFilePath(dir), backupPath)
    }
  }

  return saveProject(next)
}

const SAMPLE_META = [
  {
    note: '建立镜头：交代空间、时间与人物位置。',
    shotSize: '远景',
    movement: '固定',
    dialogue: '',
    tags: '建立镜头,空镜',
  },
  {
    note: '人物入画，视线引导到画面右侧。',
    shotSize: '全景',
    movement: '摇镜',
    dialogue: '',
    tags: '人物入画',
  },
  {
    note: '切入细节，强调手中物件。',
    shotSize: '特写',
    movement: '推镜',
    dialogue: '台词示例：我们得在天亮前出发。',
    tags: '细节,台词',
  },
  {
    note: '测试图卡，用于检查切点与逐帧。',
    shotSize: '中景',
    movement: '固定',
    dialogue: '',
    tags: '测试图',
  },
  {
    note: '彩条画面，适合检查导出色彩。',
    shotSize: '全景',
    movement: '移镜',
    dialogue: '',
    tags: '彩条,色彩',
  },
  {
    note: '收尾镜头，渐隐到结束。',
    shotSize: '中景',
    movement: '拉镜',
    dialogue: '台词示例：下次见。',
    tags: '收尾',
  },
]

async function createSampleProject() {
  const id = crypto.randomUUID()
  const dir = path.join(projectsRoot(), `示例工程-${id.slice(0, 8)}`)
  await fsp.mkdir(dir, { recursive: true })
  await fsp.mkdir(path.join(dir, 'captures'), { recursive: true })

  const videoPath = path.join(dir, 'sample.mp4')
  await media.run(
    media.ffmpegPath(),
    [
      '-y',
      '-hide_banner',
      '-nostdin',
      '-f', 'lavfi', '-i', 'color=c=0x1e3a8a:s=1280x720:d=5:r=24',
      '-f', 'lavfi', '-i', 'color=c=0xb91c1c:s=1280x720:d=5:r=24',
      '-f', 'lavfi', '-i', 'color=c=0x15803d:s=1280x720:d=5:r=24',
      '-t', '5', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=24',
      '-t', '5', '-f', 'lavfi', '-i', 'smptebars=s=1280x720:r=24',
      '-f', 'lavfi', '-i', 'color=c=0x7c3aed:s=1280x720:d=5:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=30:sample_rate=48000',
      '-filter_complex',
      [
        '[0:v]format=yuv420p,setsar=1[v0]',
        '[1:v]format=yuv420p,setsar=1[v1]',
        '[2:v]format=yuv420p,setsar=1[v2]',
        '[3:v]format=yuv420p,setsar=1[v3]',
        '[4:v]format=yuv420p,setsar=1[v4]',
        '[5:v]format=yuv420p,setsar=1[v5]',
        '[v0][v1][v2][v3][v4][v5]concat=n=6:v=1:a=0[v]',
      ].join(';'),
      '-map', '[v]',
      '-map', '6:a',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-shortest',
      videoPath,
    ],
    { timeout: 5 * 60 * 1000 },
  )

  const info = await media.probeVideo(videoPath)
  if (!info.duration) throw new Error('示例影片生成失败。')

  const playback = await preparePlayback(videoPath, dir, info)
  const artifacts = await generateArtifacts(
    playback.playbackPath,
    info.duration,
    dir,
    info.hasAudio,
  )
  const now = Date.now()
  const project = {
    schemaVersion: SCHEMA_VERSION,
    id,
    name: '示例工程 · 六镜头',
    dir,
    createdAt: now,
    updatedAt: now,
    media: {
      originalPath: videoPath,
      playbackPath: playback.playbackPath,
      duration: info.duration,
      width: info.width,
      height: info.height,
      fps: info.fps,
      fpsNum: info.fpsNum,
      fpsDen: info.fpsDen,
      hasAudio: info.hasAudio,
      audioCodec: info.audioCodec,
      videoCodec: info.videoCodec,
      container: info.container,
      thumbnailPath: artifacts.thumbnailPath,
      waveformPath: artifacts.waveformPath,
      filmstripPaths: artifacts.filmstripPaths,
      proxyGenerated: playback.proxyGenerated,
    },
    shots: [],
  }

  await saveProject(project)
  let current = await analyzeShots(dir, 0.3)

  if (current.shots.length === 0) {
    const rate = rateForMedia(current.media)
    const durationFrames = durationToFrames(current.media.duration, rate)
    const count = 6
    const fallback = Array.from({ length: count }, (_, index) => {
      const startFrame = Math.floor((durationFrames * index) / count)
      const endFrame = Math.floor((durationFrames * (index + 1)) / count)
      return {
        id: crypto.randomUUID(),
        startFrame,
        endFrame,
        representativeFrame: Math.floor((startFrame + endFrame) / 2),
        representativeFramePath: null,
        ...SAMPLE_META[index],
      }
    })
    current = await saveProject({ ...current, shots: fallback })
  }

  const withMeta = current.shots.map((shot, index) => {
    const meta = SAMPLE_META[index % SAMPLE_META.length]
    return {
      ...shot,
      shotSize: shot.shotSize || meta.shotSize,
      movement: shot.movement || meta.movement,
      dialogue: shot.dialogue || meta.dialogue,
      tags: shot.tags || meta.tags,
      note: shot.note || meta.note,
    }
  })
  current = await saveProject({ ...current, shots: withMeta })

  for (const shot of current.shots.slice(0, 12)) {
    const frame = Math.floor((shot.startFrame + shot.endFrame) / 2)
    current = await setRepresentativeFrame(dir, shot.id, frame)
  }

  return current
}

async function setRepresentativeFrame(dir, shotId, frame) {
  const project = await openProject(dir)
  const shot = project.shots.find((item) => item.id === shotId)
  if (!shot) throw new Error('镜头不存在。')

  const rate = rateForMedia(project.media)
  const safeFrame = Math.min(
    Math.max(Math.round(Number(frame) || 0), shot.startFrame),
    shot.endFrame - 1,
  )

  const shotsDir = path.join(dir, 'shots')
  await fsp.mkdir(shotsDir, { recursive: true })
  const token =
    String(shot.id).replace(/[^A-Za-z0-9_-]/g, '') || 'shot'
  const version = Date.now().toString(36)
  const outputPath = path.join(shotsDir, `${token}-${safeFrame}-${version}.jpg`)

  const sourcePath = (await pathExists(project.media.originalPath))
    ? project.media.originalPath
    : project.media.playbackPath
  if (!sourcePath || !(await pathExists(sourcePath))) {
    throw new Error('找不到可截取的影片。')
  }

  const duration = Number(project.media.duration) || 0
  const seconds = Math.min(
    ((safeFrame + 0.5) * rate.den) / rate.num,
    Math.max(0, duration - 0.001),
  )
  await media.captureFrame(sourcePath, seconds, outputPath)

  const shots = project.shots.map((item) =>
    item.id === shot.id
      ? {
          ...item,
          representativeFrame: safeFrame,
          representativeFramePath: outputPath,
        }
      : item,
  )

  return saveProject({ ...project, shots })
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
  if (!playbackPath || !(await pathExists(playbackPath))) {
    throw new Error('找不到用于分析的影片。')
  }

  const safeThreshold = Math.min(
    0.9,
    Math.max(0.05, Number(threshold) || 0.3),
  )
  const filter = `select='gt(scene,${safeThreshold})',showinfo`
  const { stderr } = await media.run(
    media.ffmpegPath(),
    [
      '-hide_banner',
      '-nostdin',
      '-i',
      playbackPath,
      '-filter:v',
      filter,
      '-an',
      '-f',
      'null',
      '-',
    ],
    { timeout: 15 * 60 * 1000 },
  )

  const rate = rateForMedia(project.media)
  const durationFrames = durationToFrames(duration, rate)
  const cutFrames = parseCutTimes(stderr)
    .filter((time) => time > 0.25 && time < duration - 0.2)
    .map((time) => Math.round((time * rate.num) / rate.den))

  const shots = buildShotsFromCuts({
    cutFrames,
    durationFrames,
    rate,
    previousShots: project.shots,
  })
  const shotIdMap = mapShotIdsByOverlap(project.shots, shots)
  const board = remapBoardShotIds(project.board, shotIdMap)

  return saveProject({ ...project, shots, board })
}

async function captureFrame(dir, timeSeconds) {
  const project = await openProject(dir)
  const duration = Number(project.media.duration) || 0
  const time = Math.min(
    Math.max(0, Number(timeSeconds) || 0),
    Math.max(0, duration - 0.05),
  )
  const capturesDir = path.join(dir, 'captures')
  await fsp.mkdir(capturesDir, { recursive: true })

  const sourcePath = (await pathExists(project.media.originalPath))
    ? project.media.originalPath
    : project.media.playbackPath
  if (!sourcePath || !(await pathExists(sourcePath))) {
    throw new Error('找不到可截取的影片。')
  }

  const outputPath = path.join(capturesDir, `frame-${Date.now()}.png`)
  await media.captureFrame(sourcePath, time, outputPath)
  return { path: outputPath }
}

module.exports = {
  projectsRoot,
  createProjectFromVideo,
  createSampleProject,
  relinkProject,
  setRepresentativeFrame,
  readProjectFile,
  openProject,
  saveProject,
  flushProject,
  analyzeShots,
  captureFrame,
  MEDIA_MISSING_MESSAGE,
  RELINK_MISMATCH_MESSAGE,
}
