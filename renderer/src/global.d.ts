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
    message?: string
  }

  interface CineBoardApi {
    getVersion(): Promise<string>
    getPlatform(): Promise<string>
    chooseVideo(): Promise<string | null>
    chooseProjectFolder(): Promise<string | null>
    showItemInFolder(targetPath: string): Promise<boolean>
    checkForUpdates(): Promise<{ ok: boolean; version?: string | null; message?: string }>
    installUpdate(): Promise<boolean>
    onUpdateStatus(callback: (status: CineBoardUpdateStatus) => void): () => void
  }

  interface Window {
    cineboardApi?: CineBoardApi
  }
}
