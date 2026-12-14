export type ProjectMedia = {
  originalPath: string
  playbackPath: string
  duration: number
  width: number
  height: number
  fps: number
  fpsNum: number
  fpsDen: number
  hasAudio: boolean
  audioCodec: string
  videoCodec: string
  container: string
  thumbnailPath: string | null
  waveformPath: string | null
  filmstripPaths: string[]
  proxyGenerated: boolean
}

export type Shot = {
  id: string
  startFrame: number
  endFrame: number
  representativeFrame: number
  representativeFramePath: string | null
  shotSize: string
  movement: string
  dialogue: string
  tags: string
  note: string
}

export type BoardCard = {
  id: string
  shotId: string
  x: number
  y: number
}

export type BoardGroup = {
  id: string
  title: string
  color: string
  x: number
  y: number
  width: number
  height: number
}

export type BoardConnection = {
  id: string
  fromCardId: string
  toCardId: string
  label: string
}

export type BoardAnnotation = {
  id: string
  x: number
  y: number
  text: string
  color: string
}

export type Board = {
  cards: BoardCard[]
  groups: BoardGroup[]
  connections: BoardConnection[]
  annotations: BoardAnnotation[]
  zoom: number
  panX: number
  panY: number
}

export type Project = {
  schemaVersion: number
  id: string
  name: string
  dir: string
  createdAt: number
  updatedAt: number
  originalMissing?: boolean
  media: ProjectMedia
  shots: Shot[]
  board: Board
}

export type RecentProject = {
  id: string
  name: string
  dir: string
  updatedAt: number
  thumbnailPath: string | null
  shotCount: number
}

export type WorkspaceView = 'review' | 'board' | 'animatic'
export type AppView = 'home' | WorkspaceView

/** App 发给拉片台的一次性操作请求（流程条 / 下一步按钮触发）。 */
export type ReviewIntent =
  | { nonce: number; type: 'analyze' }
  | { nonce: number; type: 'open-export' }
  | {
      nonce: number
      type: 'focus-shot'
      shotId: string
      highlight?: 'annotate' | 'representative'
    }
