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
    speed?: number
    etaSeconds?: number
    message?: string
  }

  type CineBoardExportResult = {
    dir: string
    csvPath?: string
    pdfPath?: string
    pptxPath?: string
    xlsxPath?: string
    fcp7Path?: string
    fcpxmlPath?: string
    animaticPath?: string
    shots: number
    missingFrames: number
  }

  type CineBoardExportFormats = {
    csv?: boolean
    pdf?: boolean
    pptx?: boolean
    xlsx?: boolean
    fcp7?: boolean
    fcpxml?: boolean
  }

  type CineBoardAnimaticOptions = {
    width: number
    height: number
    fps: number
    includeAudio: boolean
  }

  type CineBoardLocalAiModel = string

  type CineBoardLocalAiAnalysis = {
    shotSize?: string
    cameraMove?: string
    tags?: string[]
    notes?: string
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
    relinkProject(
      dir: string,
      videoPath: string,
      allowRescale?: boolean,
    ): Promise<Project>
    openProject(dir: string): Promise<Project>
    saveProject(project: Project): Promise<Project>
    flushProject(dir: string): Promise<boolean>
    analyzeShots(dir: string, threshold: number): Promise<Project>
    captureFrame(dir: string, timeSeconds: number): Promise<{ path: string }>
    setRepresentativeFrame(
      dir: string,
      shotId: string,
      frame: number,
    ): Promise<Project>
    exportProject(
      dir: string,
      formats?: CineBoardExportFormats,
    ): Promise<CineBoardExportResult>
    exportAnimatic(
      dir: string,
      options: CineBoardAnimaticOptions,
    ): Promise<CineBoardExportResult>
    cancelAnimaticExport(): void
    onAnimaticProgress(
      callback: (progress: { value: number; seconds?: number }) => void,
    ): () => void
    listLocalAiModels(
      endpoint: string,
      options?: { apiKey?: string; allowRemote?: boolean },
    ): Promise<CineBoardLocalAiModel[]>
    analyzeShotWithLocalAi(input: {
      endpoint: string
      model: string
      dir: string
      shotId: string
      index: number
      apiKey?: string
      allowRemote?: boolean
    }): Promise<CineBoardLocalAiAnalysis>
    showItemInFolder(targetPath: string): Promise<boolean>
    confirmClose(): void
    onPrepareClose(callback: () => void): () => void
    checkForUpdates(): Promise<{
      ok: boolean
      version?: string | null
      message?: string
    }>
    installUpdate(): Promise<boolean>
    getAutoCheckUpdates(): Promise<boolean>
    setAutoCheckUpdates(enabled: boolean): Promise<boolean>
    onUpdateStatus(
      callback: (status: CineBoardUpdateStatus) => void,
    ): () => void
  }

  interface Window {
    cineboardApi?: CineBoardApi
  }
}
