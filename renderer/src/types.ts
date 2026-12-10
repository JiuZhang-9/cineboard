export type ProjectMedia = {
  originalPath: string
  playbackPath: string
  duration: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
  videoCodec: string
  container: string
  thumbnailPath: string | null
  waveformPath: string | null
  filmstripPaths: string[]
  proxyGenerated: boolean
}

export type Shot = {
  id: string
  start: number
  end: number
  representativeTime: number
  note: string
}

export type Project = {
  version: number
  id: string
  name: string
  dir: string
  createdAt: number
  updatedAt: number
  media: ProjectMedia
  shots: Shot[]
}

export type RecentProject = {
  id: string
  name: string
  dir: string
  updatedAt: number
  thumbnailPath: string | null
  shotCount: number
}
