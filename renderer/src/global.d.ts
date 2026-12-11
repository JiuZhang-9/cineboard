import type { Project } from './types'

export {}

declare global {
  type CineBoardUpdateState =
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error'
    | 'dev'

  type CineBoardUpdateStatus = {
    state: CineBoardUpdateState
    version?: string
    percent?: number
    transferred?: number
    total?: number
    size?: number
    message?: string
  }

  type CineBoardExportResult = {
    dir: string
    csvPath: string
    pdfPath: string
    shots: number
    missingFrames: number
  }

  interface CineBoardApi {
    getVersion(): Promise<string>
    getPlatform(): Promise<string>
    getLaunchProject(): Promise<Project | null>
    chooseVideo(): Promise<string | null>
    chooseProjectFolder(): Promise<string | null>
    chooseProjectParent(): Promise<string | null>
    createProject(
      videoPath: string,
      parentDir?: string | null,
    ): Promise<Project>
    createSampleProject(): Promise<Project>
    relinkProject(dir: string, videoPath: string): Promise<Project>
    openProject(dir: string): Promise<Project>
    saveProject(project: Project): Promise<Project>
    analyzeShots(dir: string, threshold: number): Promise<Project>
    captureFrame(dir: string, timeSeconds: number): Promise<{ path: string }>
    setRepresentativeFrame(
      dir: string,
      shotId: string,
      frame: number,
    ): Promise<Project>
    exportProject(dir: string): Promise<CineBoardExportResult>
    showItemInFolder(targetPath: string): Promise<boolean>
    checkForUpdates(): Promise<{
      ok: boolean
      version?: string | null
      message?: string
    }>
    installUpdate(): Promise<boolean>
    onUpdateStatus(
      callback: (status: CineBoardUpdateStatus) => void,
    ): () => void
  }

  interface Window {
    cineboardApi?: CineBoardApi
  }
}
