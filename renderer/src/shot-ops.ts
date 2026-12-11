import type { Shot } from './types'

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function midpointFrame(startFrame: number, endFrame: number): number {
  return startFrame + Math.floor(Math.max(0, endFrame - startFrame) / 2)
}

function fitRepresentative(shot: Shot): Shot {
  if (
    shot.representativeFrame >= shot.startFrame &&
    shot.representativeFrame < shot.endFrame
  ) {
    return shot
  }
  return {
    ...shot,
    representativeFrame: midpointFrame(shot.startFrame, shot.endFrame),
    representativeFramePath: null,
  }
}

export type ShotEditResult = {
  shots: Shot[]
  selectedId: string | null
}

export function splitShotAtFrame(
  shots: Shot[],
  frame: number,
  makeId: () => string = () => crypto.randomUUID(),
): ShotEditResult {
  const safeFrame = Math.round(Number(frame) || 0)
  const index = shots.findIndex(
    (shot) => safeFrame > shot.startFrame && safeFrame < shot.endFrame,
  )
  if (index < 0) return { shots, selectedId: null }

  const shot = shots[index]
  const left = fitRepresentative({ ...shot, endFrame: safeFrame })
  const right: Shot = {
    ...shot,
    id: makeId(),
    startFrame: safeFrame,
    endFrame: shot.endFrame,
    representativeFrame: midpointFrame(safeFrame, shot.endFrame),
    representativeFramePath: null,
    dialogue: '',
    note: '',
  }

  const next = [...shots]
  next.splice(index, 1, left, right)
  return { shots: next, selectedId: right.id }
}

export function mergeAdjacent(
  shots: Shot[],
  index: number,
): ShotEditResult {
  if (index < 0 || index >= shots.length - 1) {
    return { shots, selectedId: null }
  }

  const first = shots[index]
  const second = shots[index + 1]
  const note = [first.note.trim(), second.note.trim()]
    .filter(Boolean)
    .join('\n')
  const dialogue = [first.dialogue.trim(), second.dialogue.trim()]
    .filter(Boolean)
    .join('\n')
  const tags = [first.tags.trim(), second.tags.trim()]
    .filter(Boolean)
    .join(',')

  const merged = fitRepresentative({
    ...first,
    endFrame: second.endFrame,
    shotSize: first.shotSize || second.shotSize,
    movement: first.movement || second.movement,
    dialogue,
    tags,
    note,
  })

  const next = [...shots]
  next.splice(index, 2, merged)
  return { shots: next, selectedId: merged.id }
}

export function trimBoundary(
  shots: Shot[],
  leftIndex: number,
  frame: number,
): Shot[] {
  if (leftIndex < 0 || leftIndex >= shots.length - 1) return shots

  const left = shots[leftIndex]
  const right = shots[leftIndex + 1]
  const minFrame = left.startFrame + 1
  const maxFrame = right.endFrame - 1
  if (maxFrame < minFrame) return shots

  const safeFrame = clamp(
    Math.round(Number(frame) || 0),
    minFrame,
    maxFrame,
  )
  if (safeFrame === left.endFrame && safeFrame === right.startFrame) {
    return shots
  }

  const next = [...shots]
  next[leftIndex] = fitRepresentative({ ...left, endFrame: safeFrame })
  next[leftIndex + 1] = fitRepresentative({
    ...right,
    startFrame: safeFrame,
  })
  return next
}

export function findShotAtFrame(shots: Shot[], frame: number): Shot | null {
  const safeFrame = Math.max(0, Math.floor(Number(frame) || 0))
  return (
    shots.find(
      (shot) => safeFrame >= shot.startFrame && safeFrame < shot.endFrame,
    ) ?? null
  )
}

export function findShotIndex(shots: Shot[], id: string | null): number {
  if (!id) return -1
  return shots.findIndex((shot) => shot.id === id)
}
