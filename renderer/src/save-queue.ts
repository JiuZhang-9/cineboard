import type { Project } from './types'

export type SaveStatus = 'saved' | 'saving' | 'dirty'

type Listener = (status: SaveStatus) => void
type ErrorListener = (message: string) => void

let queue: Promise<void> = Promise.resolve()
let runningTask = false
let pendingProject: Project | null = null
let timer: number | null = null
let lastSucceeded = true
const statusListeners = new Set<Listener>()
const errorListeners = new Set<ErrorListener>()

const SAVE_DELAY_MS = 550

function setStatus(status: SaveStatus) {
  for (const listener of statusListeners) listener(status)
}

function reportError(message: string) {
  for (const listener of errorListeners) listener(message)
}

function enqueue(): Promise<boolean> {
  const target = pendingProject
  pendingProject = null
  if (!target) return Promise.resolve(lastSucceeded)

  const task = queue.then(async () => {
    const api = window.cineboardApi
    if (!api) return false
    runningTask = true
    setStatus('saving')
    try {
      await api.saveProject(target)
      lastSucceeded = true
      if (!pendingProject) setStatus('saved')
      return true
    } catch (error) {
      lastSucceeded = false
      setStatus('dirty')
      reportError(error instanceof Error ? error.message : '工程保存失败。')
      return false
    } finally {
      runningTask = false
    }
  })

  queue = task.then(() => {}, () => {})
  return task
}

export function persistProject(next: Project, immediate = false): void {
  pendingProject = next
  setStatus('dirty')
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
  if (immediate) {
    void enqueue()
    return
  }
  timer = window.setTimeout(() => {
    timer = null
    void enqueue()
  }, SAVE_DELAY_MS)
}

export async function flushSaves(): Promise<boolean> {
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
  if (pendingProject) enqueue()
  await queue
  if (pendingProject || runningTask) return flushSaves()
  return lastSucceeded
}

export function subscribeSaveStatus(listener: Listener): () => void {
  statusListeners.add(listener)
  return () => statusListeners.delete(listener)
}

export function subscribeSaveError(listener: ErrorListener): () => void {
  errorListeners.add(listener)
  return () => errorListeners.delete(listener)
}

export function resetSaveQueue(): void {
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
  pendingProject = null
  lastSucceeded = true
  setStatus('saved')
}
