const crypto = require('node:crypto')
const { parseFrameRate, secondsToFrame, durationToFrames } = require('./timecode.cjs')

const SCHEMA_VERSION = 3
const BOARD_MIN_ZOOM = 0.3
const BOARD_MAX_ZOOM = 2.5

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function midpointFrame(startFrame, endFrame) {
  return startFrame + Math.floor(Math.max(0, endFrame - startFrame) / 2)
}

function finiteNumber(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function normalizeBoard(rawBoard, shots) {
  const board =
    rawBoard && typeof rawBoard === 'object' ? rawBoard : {}
  const shotIds = new Set(
    (Array.isArray(shots) ? shots : []).map((shot) => shot.id),
  )

  const cards = (Array.isArray(board.cards) ? board.cards : [])
    .filter(
      (card) =>
        card &&
        typeof card === 'object' &&
        typeof card.shotId === 'string' &&
        shotIds.has(card.shotId),
    )
    .map((card) => ({
      id:
        typeof card.id === 'string' && card.id
          ? card.id
          : crypto.randomUUID(),
      shotId: card.shotId,
      x: finiteNumber(card.x, 0),
      y: finiteNumber(card.y, 0),
    }))

  const cardIds = new Set(cards.map((card) => card.id))
  const connections = (
    Array.isArray(board.connections) ? board.connections : []
  )
    .filter(
      (connection) =>
        connection &&
        typeof connection === 'object' &&
        cardIds.has(connection.fromCardId) &&
        cardIds.has(connection.toCardId) &&
        connection.fromCardId !== connection.toCardId,
    )
    .map((connection) => ({
      id:
        typeof connection.id === 'string' && connection.id
          ? connection.id
          : crypto.randomUUID(),
      fromCardId: connection.fromCardId,
      toCardId: connection.toCardId,
      label:
        typeof connection.label === 'string' ? connection.label : '',
    }))

  const groups = (Array.isArray(board.groups) ? board.groups : [])
    .filter((group) => group && typeof group === 'object')
    .map((group) => ({
      id:
        typeof group.id === 'string' && group.id
          ? group.id
          : crypto.randomUUID(),
      title:
        typeof group.title === 'string' && group.title
          ? group.title
          : '场景',
      color:
        typeof group.color === 'string' && group.color
          ? group.color
          : '#8b5cf6',
      x: finiteNumber(group.x, 0),
      y: finiteNumber(group.y, 0),
      width: Math.max(160, finiteNumber(group.width, 600)),
      height: Math.max(120, finiteNumber(group.height, 400)),
    }))

  const annotations = (
    Array.isArray(board.annotations) ? board.annotations : []
  )
    .filter(
      (annotation) =>
        annotation &&
        typeof annotation === 'object' &&
        typeof annotation.text === 'string' &&
        annotation.text.trim() !== '',
    )
    .map((annotation) => ({
      id:
        typeof annotation.id === 'string' && annotation.id
          ? annotation.id
          : crypto.randomUUID(),
      x: finiteNumber(annotation.x, 0),
      y: finiteNumber(annotation.y, 0),
      text: annotation.text,
      color:
        typeof annotation.color === 'string' && annotation.color
          ? annotation.color
          : '#fbbf24',
    }))

  return {
    cards,
    groups,
    connections,
    annotations,
    zoom: clamp(
      finiteNumber(board.zoom, 1),
      BOARD_MIN_ZOOM,
      BOARD_MAX_ZOOM,
    ),
    panX: finiteNumber(board.panX, 0),
    panY: finiteNumber(board.panY, 0),
  }
}

function rateForMedia(media) {
  const num = Number(media?.fpsNum)
  const den = Number(media?.fpsDen)
  if (Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0) {
    const fps = num / den
    if (fps >= 1 && fps <= 120) return { num, den, fps }
  }
  return parseFrameRate(media?.fps)
}

function fitRepresentative(shot, startFrame, endFrame) {
  const candidate = Number(shot?.representativeFrame)
  if (Number.isFinite(candidate) && candidate >= startFrame && candidate < endFrame) {
    const frame = Math.round(candidate)
    return {
      representativeFrame: frame,
      representativeFramePath:
        typeof shot.representativeFramePath === 'string' && shot.representativeFramePath
          ? shot.representativeFramePath
          : null,
    }
  }
  return {
    representativeFrame: midpointFrame(startFrame, endFrame),
    representativeFramePath: null,
  }
}

function migrateShot(shot, { rate, durationFrames }) {
  if (!shot || typeof shot !== 'object') return null

  const startFrameValue = Number(shot.startFrame)
  const endFrameValue = Number(shot.endFrame)
  const hasFrameBounds =
    Number.isFinite(startFrameValue) && Number.isFinite(endFrameValue)

  let startFrame = hasFrameBounds
    ? Math.round(startFrameValue)
    : secondsToFrame(shot.start, rate)
  let endFrame = hasFrameBounds
    ? Math.round(endFrameValue)
    : secondsToFrame(shot.end, rate)

  if (
    endFrame <= 0 ||
    startFrame >= durationFrames ||
    endFrame <= startFrame
  ) {
    return null
  }

  startFrame = clamp(startFrame, 0, Math.max(0, durationFrames - 1))
  endFrame = clamp(endFrame, startFrame + 1, durationFrames)
  if (endFrame <= startFrame) return null

  let representativeFrame
  if (Number.isFinite(Number(shot.representativeFrame))) {
    representativeFrame = Math.round(Number(shot.representativeFrame))
  } else if (Number.isFinite(Number(shot.representativeTime))) {
    representativeFrame = secondsToFrame(shot.representativeTime, rate)
  } else {
    representativeFrame = midpointFrame(startFrame, endFrame)
  }
  representativeFrame = clamp(representativeFrame, startFrame, endFrame - 1)

  const representativeFramePath =
    typeof shot.representativeFramePath === 'string' && shot.representativeFramePath
      ? shot.representativeFramePath
      : null

  const { start, end, representativeTime, ...rest } = shot
  return {
    ...rest,
    id: typeof shot.id === 'string' && shot.id ? shot.id : crypto.randomUUID(),
    startFrame,
    endFrame,
    representativeFrame,
    representativeFramePath,
    shotSize: typeof shot.shotSize === 'string' ? shot.shotSize : '',
    movement: typeof shot.movement === 'string' ? shot.movement : '',
    dialogue: typeof shot.dialogue === 'string' ? shot.dialogue : '',
    tags: typeof shot.tags === 'string' ? shot.tags : '',
    note: typeof shot.note === 'string' ? shot.note : '',
  }
}

function normalizeShots(rawShots, { durationFrames }) {
  const maxFrame = Math.max(1, Math.trunc(Number(durationFrames)) || 1)
  const sorted = (Array.isArray(rawShots) ? rawShots : [])
    .map((shot) => {
      if (!shot || typeof shot !== 'object') return null

      const startValue = Number(shot.startFrame)
      const endValue = Number(shot.endFrame)
      if (!Number.isFinite(startValue) || !Number.isFinite(endValue)) {
        return null
      }
      if (endValue <= 0 || startValue >= maxFrame) return null

      const startFrame = clamp(Math.trunc(startValue), 0, maxFrame - 1)
      const endFrame = clamp(Math.trunc(endValue), startFrame + 1, maxFrame)
      if (endFrame <= startFrame) return null

      const repValue = Number(shot.representativeFrame)
      const representativeFrame = Number.isFinite(repValue)
        ? clamp(Math.round(repValue), startFrame, endFrame - 1)
        : midpointFrame(startFrame, endFrame)

      return {
        ...shot,
        id: typeof shot.id === 'string' && shot.id ? shot.id : crypto.randomUUID(),
        startFrame,
        endFrame,
        representativeFrame,
        representativeFramePath:
          typeof shot.representativeFramePath === 'string' &&
          shot.representativeFramePath
            ? shot.representativeFramePath
            : null,
        shotSize: typeof shot.shotSize === 'string' ? shot.shotSize : '',
        movement: typeof shot.movement === 'string' ? shot.movement : '',
        dialogue: typeof shot.dialogue === 'string' ? shot.dialogue : '',
        tags: typeof shot.tags === 'string' ? shot.tags : '',
        note: typeof shot.note === 'string' ? shot.note : '',
      }
    })
    .filter(Boolean)
    .sort((first, second) => first.startFrame - second.startFrame)

  const shots = []
  for (const shot of sorted) {
    const previous = shots[shots.length - 1]
    const startFrame = previous
      ? Math.max(shot.startFrame, previous.endFrame)
      : shot.startFrame
    if (startFrame >= maxFrame) continue

    let endFrame = Math.max(shot.endFrame, startFrame + 1)
    endFrame = Math.min(endFrame, maxFrame)
    if (endFrame <= startFrame) continue

    const repValue = Number(shot.representativeFrame)
    let representativeFrame = Number.isFinite(repValue)
      ? Math.round(repValue)
      : midpointFrame(startFrame, endFrame)
    let representativeFramePath = shot.representativeFramePath

    if (representativeFrame < startFrame || representativeFrame >= endFrame) {
      representativeFrame = midpointFrame(startFrame, endFrame)
      representativeFramePath = null
    }

    shots.push({
      ...shot,
      startFrame,
      endFrame,
      representativeFrame,
      representativeFramePath,
    })
  }

  return shots
}

function migrateProject(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const mediaSource =
    source.media && typeof source.media === 'object' ? source.media : {}
  const rate = rateForMedia(mediaSource)
  const duration = Math.max(0, Number(mediaSource.duration) || 0)
  const durationFrames = durationToFrames(duration, rate)

  const media = {
    ...mediaSource,
    duration,
    fps: rate.fps,
    fpsNum: rate.num,
    fpsDen: rate.den,
    hasAudio: Boolean(mediaSource.hasAudio),
    audioCodec:
      typeof mediaSource.audioCodec === 'string' ? mediaSource.audioCodec : '',
    videoCodec:
      typeof mediaSource.videoCodec === 'string' ? mediaSource.videoCodec : '',
    container:
      typeof mediaSource.container === 'string' ? mediaSource.container : '',
    thumbnailPath:
      typeof mediaSource.thumbnailPath === 'string'
        ? mediaSource.thumbnailPath
        : null,
    waveformPath:
      typeof mediaSource.waveformPath === 'string'
        ? mediaSource.waveformPath
        : null,
    filmstripPaths: Array.isArray(mediaSource.filmstripPaths)
      ? mediaSource.filmstripPaths.filter((item) => typeof item === 'string')
      : [],
    proxyGenerated: Boolean(mediaSource.proxyGenerated),
  }

  const rawShots = Array.isArray(source.shots) ? source.shots : []
  const shots = normalizeShots(
    rawShots
      .map((shot) => migrateShot(shot, { rate, durationFrames }))
      .filter(Boolean),
    { durationFrames },
  )

  const project = {
    ...source,
    schemaVersion: SCHEMA_VERSION,
    media,
    shots,
    board: normalizeBoard(source.board, shots),
  }
  delete project.version
  return project
}

function mapShotIdsByOverlap(previousShots, nextShots) {
  const previous = Array.isArray(previousShots) ? previousShots : []
  const next = Array.isArray(nextShots) ? nextShots : []
  const pairs = []
  for (const oldShot of previous) {
    for (const newShot of next) {
      const overlap =
        Math.min(oldShot.endFrame, newShot.endFrame) -
        Math.max(oldShot.startFrame, newShot.startFrame)
      if (overlap > 0) {
        pairs.push({ oldId: oldShot.id, newId: newShot.id, overlap })
      }
    }
  }

  pairs.sort((first, second) => second.overlap - first.overlap)
  const usedOld = new Set()
  const usedNew = new Set()
  const mapping = new Map()
  for (const pair of pairs) {
    if (usedOld.has(pair.oldId) || usedNew.has(pair.newId)) continue
    usedOld.add(pair.oldId)
    usedNew.add(pair.newId)
    mapping.set(pair.oldId, pair.newId)
  }
  return mapping
}

function remapBoardShotIds(board, shotIdMap) {
  const source = board && typeof board === 'object' ? board : {}
  const mapping = shotIdMap instanceof Map ? shotIdMap : new Map()
  const cards = (Array.isArray(source.cards) ? source.cards : []).map(
    (card) => {
      const nextShotId = mapping.get(card.shotId)
      return nextShotId ? { ...card, shotId: nextShotId } : card
    },
  )
  return { ...source, cards }
}

function buildShotsFromCuts({
  cutFrames,
  durationFrames,
  rate,
  previousShots,
}) {
  const maxFrame = Math.max(1, Math.trunc(Number(durationFrames)) || 1)
  const fps = rate?.fps || rate?.num / rate?.den || 24
  const minimumGap = Math.max(1, Math.round(fps * 0.4))

  const sortedCuts = (Array.isArray(cutFrames) ? cutFrames : [])
    .map((value) => Math.round(Number(value)))
    .filter(
      (frame) =>
        Number.isFinite(frame) && frame > 0 && frame < maxFrame,
    )
    .sort((first, second) => first - second)

  const cuts = []
  for (const frame of sortedCuts) {
    if (
      cuts.length === 0 ||
      frame - cuts[cuts.length - 1] >= minimumGap
    ) {
      cuts.push(frame)
    }
  }

  const available = (Array.isArray(previousShots) ? previousShots : []).map(
    (shot) => ({ shot, used: false }),
  )

  function takeExactMatch(startFrame) {
    let best = null
    for (const entry of available) {
      if (entry.used) continue
      const distance = Math.abs(entry.shot.startFrame - startFrame)
      if (distance <= 1 && (!best || distance < best.distance)) {
        best = { entry, distance }
      }
    }
    if (!best) return null
    best.entry.used = true
    return best.entry.shot
  }

  function takeOverlapMatch(startFrame, endFrame) {
    let best = null
    for (const entry of available) {
      if (entry.used) continue
      const overlap = Math.max(
        0,
        Math.min(endFrame, entry.shot.endFrame) -
          Math.max(startFrame, entry.shot.startFrame),
      )
      if (overlap <= 0) continue
      const distance = Math.abs(entry.shot.startFrame - startFrame)
      if (
        !best ||
        overlap > best.overlap ||
        (overlap === best.overlap && distance < best.distance)
      ) {
        best = { entry, overlap, distance }
      }
    }
    if (!best) return null
    best.entry.used = true
    return best.entry.shot
  }

  const boundaries = [0, ...cuts, maxFrame]
  const shots = []
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const startFrame = boundaries[index]
    const endFrame = boundaries[index + 1]
    if (endFrame <= startFrame) continue

    const exact = takeExactMatch(startFrame)
    const match = exact || takeOverlapMatch(startFrame, endFrame)
    const representative = fitRepresentative(match, startFrame, endFrame)

    shots.push({
      id:
        exact && typeof exact.id === 'string' && exact.id
          ? exact.id
          : crypto.randomUUID(),
      startFrame,
      endFrame,
      representativeFrame: representative.representativeFrame,
      representativeFramePath: representative.representativeFramePath,
      shotSize:
        match && typeof match.shotSize === 'string' ? match.shotSize : '',
      movement:
        match && typeof match.movement === 'string'
          ? match.movement
          : '',
      dialogue:
        match && typeof match.dialogue === 'string'
          ? match.dialogue
          : '',
      tags: match && typeof match.tags === 'string' ? match.tags : '',
      note: match && typeof match.note === 'string' ? match.note : '',
    })
  }

  return shots
}

module.exports = {
  SCHEMA_VERSION,
  clamp,
  midpointFrame,
  rateForMedia,
  migrateProject,
  normalizeBoard,
  normalizeShots,
  mapShotIdsByOverlap,
  remapBoardShotIds,
  buildShotsFromCuts,
}
