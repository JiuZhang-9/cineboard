import type { Project } from './types'

type HistoryState = { undo: number; redo: number }
type Listener = (state: HistoryState) => void

const MAX_HISTORY = 80

let activeProjectId: string | null = null
let undoStack: Project[] = []
let redoStack: Project[] = []
const listeners = new Set<Listener>()

function notify() {
  const state = { undo: undoStack.length, redo: redoStack.length }
  for (const listener of listeners) listener(state)
}

export function resetHistory(projectId: string): void {
  activeProjectId = projectId
  undoStack = []
  redoStack = []
  notify()
}

export function pushHistory(project: Project): void {
  if (activeProjectId !== project.id) {
    activeProjectId = project.id
    undoStack = []
    redoStack = []
  }
  undoStack.push(project)
  if (undoStack.length > MAX_HISTORY) undoStack.shift()
  redoStack = []
  notify()
}

export function undoHistory(current: Project): Project | null {
  if (activeProjectId !== current.id || undoStack.length === 0) return null
  const previous = undoStack.pop()
  if (!previous) return null
  redoStack.push(current)
  notify()
  return previous
}

export function redoHistory(current: Project): Project | null {
  if (activeProjectId !== current.id || redoStack.length === 0) return null
  const next = redoStack.pop()
  if (!next) return null
  undoStack.push(current)
  if (undoStack.length > MAX_HISTORY) undoStack.shift()
  notify()
  return next
}

export function subscribeHistory(listener: Listener): () => void {
  listeners.add(listener)
  listener({ undo: undoStack.length, redo: redoStack.length })
  return () => listeners.delete(listener)
}
