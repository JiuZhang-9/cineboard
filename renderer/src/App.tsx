import { useCallback, useEffect, useMemo, useState } from 'react'
import HomeView from './components/HomeView'
import ReviewView from './components/ReviewView'
import type { Project, RecentProject } from './types'

const RECENT_KEY = 'cineboard.projects.v1'
const MAX_RECENT = 8

function readRecentProjects(): RecentProject[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is RecentProject => {
        return (
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.dir === 'string' &&
          typeof item.updatedAt === 'number'
        )
      })
      .slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

function updateButtonLabel(status: CineBoardUpdateStatus): string {
  switch (status.state) {
    case 'checking':
      return '检查中…'
    case 'available':
      return `发现 v${status.version ?? ''}`
    case 'downloading':
      return `下载中 ${status.percent ?? 0}%`
    case 'downloaded':
      return '重启更新'
    case 'not-available':
      return '已是最新'
    case 'error':
      return '重试更新'
    case 'dev':
      return '开发模式'
    default:
      return '检查更新'
  }
}

function updateDetail(status: CineBoardUpdateStatus): string {
  switch (status.state) {
    case 'checking':
      return '正在连接更新服务'
    case 'available':
      return `新版本 v${status.version ?? ''} 已发现，正在下载`
    case 'downloading':
      return `正在下载 ${status.percent ?? 0}%`
    case 'downloaded':
      return `v${status.version ?? ''} 已下载，重启后生效`
    case 'not-available':
      return '当前已是最新版本'
    case 'error':
      return status.message || '更新检查失败'
    case 'dev':
      return '开发模式不启用自动更新'
    default:
      return '启动时自动检查更新'
  }
}

export default function App() {
  const api = window.cineboardApi
  const [version, setVersion] = useState('0.2.0')
  const [updateStatus, setUpdateStatus] = useState<CineBoardUpdateStatus>({ state: 'idle' })
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>(() => readRecentProjects())
  const [project, setProject] = useState<Project | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyMessage, setBusyMessage] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    api?.getVersion().then((value) => {
      if (!disposed && value) setVersion(value)
    })
    const unsubscribe = api?.onUpdateStatus((status) => {
      if (!disposed) setUpdateStatus(status)
    })
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [api])

  useEffect(() => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentProjects))
  }, [recentProjects])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4600)
    return () => window.clearTimeout(timer)
  }, [notice])

  const updateText = useMemo(() => updateDetail(updateStatus), [updateStatus])
  const updateLabel = useMemo(() => updateButtonLabel(updateStatus), [updateStatus])
  const canCheck =
    updateStatus.state !== 'checking' &&
    updateStatus.state !== 'downloading' &&
    updateStatus.state !== 'dev'

  const rememberProject = useCallback((next: Project) => {
    const entry: RecentProject = {
      id: next.id,
      name: next.name,
      dir: next.dir,
      updatedAt: Date.now(),
      thumbnailPath: next.media.thumbnailPath,
      shotCount: next.shots.length,
    }
    setRecentProjects((current) => [
      entry,
      ...current.filter((item) => item.dir !== next.dir),
    ].slice(0, MAX_RECENT))
  }, [])

  useEffect(() => {
    let disposed = false
    api?.getLaunchProject().then((launchProject) => {
      if (disposed || !launchProject) return
      setProject(launchProject)
      rememberProject(launchProject)
    })
    return () => {
      disposed = true
    }
  }, [api, rememberProject])

  async function handleNewProject() {
    if (!api || busyMessage) return
    try {
      const videoPath = await api.chooseVideo()
      if (!videoPath) return
      setBusyMessage('正在读取影片、生成代理与缩略图…')
      const created = await api.createProject(videoPath)
      setProject(created)
      rememberProject(created)
      setNotice(`项目「${created.name}」已创建，可以开始切镜了。`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '创建项目失败。')
    } finally {
      setBusyMessage(null)
    }
  }

  async function handleOpenProject() {
    if (!api || busyMessage) return
    try {
      const dir = await api.chooseProjectFolder()
      if (!dir) return
      await openProjectAt(dir)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '打开项目失败。')
    }
  }

  async function openProjectAt(dir: string) {
    if (!api) return
    setBusyMessage('正在打开项目…')
    try {
      const opened = await api.openProject(dir)
      setProject(opened)
      rememberProject(opened)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '打开项目失败。')
    } finally {
      setBusyMessage(null)
    }
  }

  function handleProjectChange(next: Project) {
    setProject(next)
    rememberProject(next)
  }

  function handleRemoveRecent(id: string) {
    setRecentProjects((current) => current.filter((item) => item.id !== id))
  }

  function handleShowInFolder(targetPath: string) {
    void api?.showItemInFolder(targetPath)
  }

  async function handleUpdateClick() {
    if (!api) return
    if (updateStatus.state === 'downloaded') {
      await api.installUpdate()
      return
    }
    if (!canCheck) return
    setUpdateStatus({ state: 'checking' })
    await api.checkForUpdates()
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">C</div>
          <div className="brand-copy">
            <div className="brand-name">CineBoard</div>
            <div className="brand-tagline">镜头分析与分镜工作台</div>
          </div>
        </div>

        <div className="topbar-right">
          <span className="version-pill">v{version} · Windows</span>
          <button
            type="button"
            className={`update-button state-${updateStatus.state}`}
            onClick={handleUpdateClick}
            disabled={!canCheck && updateStatus.state !== 'downloaded'}
            title={updateText}
          >
            {updateLabel}
          </button>
        </div>
      </header>

      {updateStatus.state === 'downloaded' ? (
        <div className="update-banner">
          <span>新版本 v{updateStatus.version ?? ''} 已准备好。</span>
          <button type="button" onClick={handleUpdateClick}>
            立即重启更新
          </button>
        </div>
      ) : null}

      {project ? (
        <ReviewView
          project={project}
          onChange={handleProjectChange}
          onBack={() => setProject(null)}
          onNotice={setNotice}
        />
      ) : (
        <HomeView
          recentProjects={recentProjects}
          busy={Boolean(busyMessage)}
          onNewProject={handleNewProject}
          onOpenProject={handleOpenProject}
          onOpenRecent={(recent) => void openProjectAt(recent.dir)}
          onRemoveRecent={handleRemoveRecent}
          onShowInFolder={handleShowInFolder}
        />
      )}

      <footer className="statusbar">
        <div className="status-left">
          <span className="status-dot" />
          <span>本地处理 · 素材不会上传</span>
        </div>
        <div className="status-right" title={updateText}>
          <span>{updateText}</span>
        </div>
      </footer>

      {busyMessage ? (
        <div className="busy-overlay global">
          <div className="spinner" />
          <strong>{busyMessage}</strong>
          <span>首次导入长片可能需要几分钟，请保持应用打开。</span>
        </div>
      ) : null}

      {notice ? <div className="toast">{notice}</div> : null}
    </div>
  )
}
