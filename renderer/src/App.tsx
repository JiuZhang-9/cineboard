import { useEffect, useMemo, useState } from 'react'

type RecentProject = {
  id: string
  name: string
  path: string
  kind: 'video' | 'folder'
  openedAt: number
}

const RECENT_KEY = 'cineboard.recentProjects'
const MAX_RECENT = 6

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
          typeof item.path === 'string' &&
          (item.kind === 'video' || item.kind === 'folder') &&
          typeof item.openedAt === 'number'
        )
      })
      .slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

function basename(targetPath: string): string {
  const normalized = targetPath.replace(/\\/g, '/')
  const segment = normalized.split('/').filter(Boolean).pop() || '未命名'
  return segment
}

function projectNameFromPath(targetPath: string): string {
  return basename(targetPath).replace(/\.[^.]+$/, '') || '未命名项目'
}

function formatDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp))
  } catch {
    return ''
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
      return `新版本 v${status.version ?? ''} 已发现，正在后台下载`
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

function BoardPreview() {
  return (
    <div className="board-preview" aria-hidden="true">
      <div className="board-glow" />
      <svg className="board-lines" viewBox="0 0 560 340" fill="none">
        <path d="M126 92 C 196 92, 196 158, 266 158" />
        <path d="M126 248 C 196 248, 196 182, 266 182" />
        <path d="M382 158 C 424 158, 424 122, 466 122" />
        <path d="M382 182 C 424 182, 424 218, 466 218" />
      </svg>

      <div className="preview-card card-a">
        <span className="preview-index">01</span>
        <div className="preview-thumb thumb-a" />
        <div className="preview-meta">
          <strong>建立镜头</strong>
          <span>00:00:01:12</span>
        </div>
      </div>

      <div className="preview-card card-b">
        <span className="preview-index">02</span>
        <div className="preview-thumb thumb-b" />
        <div className="preview-meta">
          <strong>分组</strong>
          <span>场景 01</span>
        </div>
      </div>

      <div className="preview-card card-c">
        <span className="preview-index">03</span>
        <div className="preview-thumb thumb-c" />
        <div className="preview-meta">
          <strong>连线</strong>
          <span>主线 · 备选</span>
        </div>
      </div>

      <div className="preview-card card-d">
        <span className="preview-index">04</span>
        <div className="preview-thumb thumb-d" />
        <div className="preview-meta">
          <strong>成片</strong>
          <span>时间线</span>
        </div>
      </div>

      <div className="board-badge">分镜墙 · 无限画布</div>
    </div>
  )
}

export default function App() {
  const api = window.cineboardApi
  const [version, setVersion] = useState('0.1.0')
  const [updateStatus, setUpdateStatus] = useState<CineBoardUpdateStatus>({ state: 'idle' })
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>(() => readRecentProjects())
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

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
    const timer = window.setTimeout(() => setNotice(null), 4200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const updateText = useMemo(() => updateDetail(updateStatus), [updateStatus])
  const updateLabel = useMemo(() => updateButtonLabel(updateStatus), [updateStatus])
  const canCheck =
    updateStatus.state !== 'checking' &&
    updateStatus.state !== 'downloading' &&
    updateStatus.state !== 'dev'

  function rememberProject(project: Omit<RecentProject, 'id' | 'openedAt'>) {
    setRecentProjects((current) => {
      const next: RecentProject = {
        ...project,
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        openedAt: Date.now(),
      }
      return [next, ...current.filter((item) => item.path !== project.path)].slice(0, MAX_RECENT)
    })
  }

  async function handleNewProject() {
    if (!api || busy) return
    setBusy(true)
    try {
      const filePath = await api.chooseVideo()
      if (!filePath) return
      const name = projectNameFromPath(filePath)
      rememberProject({ name, path: filePath, kind: 'video' })
      setNotice(`已记录项目「${name}」。影片分析将在下一版接入。`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '打开影片失败。')
    } finally {
      setBusy(false)
    }
  }

  async function handleOpenProject() {
    if (!api || busy) return
    setBusy(true)
    try {
      const folderPath = await api.chooseProjectFolder()
      if (!folderPath) return
      const name = projectNameFromPath(folderPath)
      rememberProject({ name, path: folderPath, kind: 'folder' })
      setNotice(`已记录项目「${name}」。工程读取将在下一版接入。`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '打开项目失败。')
    } finally {
      setBusy(false)
    }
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

  function removeRecent(id: string) {
    setRecentProjects((current) => current.filter((item) => item.id !== id))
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

      <main className="main">
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow">WINDOWS DESKTOP · LOCAL FIRST</div>
            <h1>
              把影片拆成镜头，
              <br />
              把镜头排成<span>故事</span>。
            </h1>
            <p className="hero-lead">
              CineBoard 是一个本地优先的拉片与分镜工作台。导入影片，自动切镜，
              在无限画布上整理镜头、连线叙事，再导出分镜图与 PPT。
            </p>

            <div className="hero-actions">
              <button type="button" className="primary-button" onClick={handleNewProject} disabled={busy}>
                <span className="button-icon">＋</span>
                新建项目
              </button>
              <button type="button" className="secondary-button" onClick={handleOpenProject} disabled={busy}>
                打开项目
              </button>
              <button type="button" className="ghost-button" disabled title="下一版接入">
                图片故事板 · 即将支持
              </button>
            </div>

            <div className="hero-hints">
              <span>本地处理</span>
              <span>无需联网</span>
              <span>自动更新</span>
            </div>
          </div>

          <BoardPreview />
        </section>

        <section className="recent-section">
          <div className="section-heading">
            <div>
              <h2>最近项目</h2>
              <p>记录你打开过的影片与工程文件夹。</p>
            </div>
            <span className="section-count">{recentProjects.length} 个</span>
          </div>

          {recentProjects.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">◎</div>
              <strong>还没有项目</strong>
              <span>点击「新建项目」选择一部影片，开始第一次拉片。</span>
            </div>
          ) : (
            <div className="recent-list">
              {recentProjects.map((project) => (
                <div className="recent-row" key={project.id}>
                  <div className={`recent-type ${project.kind}`}>
                    {project.kind === 'video' ? '▶' : '▤'}
                  </div>
                  <div className="recent-info">
                    <strong>{project.name}</strong>
                    <span title={project.path}>{project.path}</span>
                  </div>
                  <div className="recent-time">{formatDate(project.openedAt)}</div>
                  <div className="recent-actions">
                    <button
                      type="button"
                      className="icon-button"
                      title="在资源管理器中显示"
                      onClick={() => api?.showItemInFolder(project.path)}
                    >
                      ↗
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      title="从列表移除"
                      onClick={() => removeRecent(project.id)}
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="feature-strip">
          <article>
            <span className="feature-index">01</span>
            <h3>自动切镜</h3>
            <p>导入影片后自动识别切点，支持手动分割、合并与逐帧微调。</p>
          </article>
          <article>
            <span className="feature-index">02</span>
            <h3>分镜墙</h3>
            <p>镜头卡自由摆放，分组表达场景，连线表达叙事顺序。</p>
          </article>
          <article>
            <span className="feature-index">03</span>
            <h3>一键导出</h3>
            <p>分镜图、总览 PDF、PPTX 与时间线，交给下一环节。</p>
          </article>
        </section>
      </main>

      <footer className="statusbar">
        <div className="status-left">
          <span className="status-dot" />
          <span>本地处理 · 素材不会上传</span>
        </div>
        <div className="status-right" title={updateText}>
          <span>{updateText}</span>
        </div>
      </footer>

      {notice ? <div className="toast">{notice}</div> : null}
    </div>
  )
}
