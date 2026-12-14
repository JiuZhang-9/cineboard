import {
  ArrowSquareOut,
  ArrowUpRight,
  FilmSlate,
  FilmStrip,
  FolderOpen,
  FolderSimple,
  PlayCircle,
  X,
} from '@phosphor-icons/react'
import { mediaUrl } from '../media'
import type { RecentProject } from '../types'

type HomeViewProps = {
  recentProjects: RecentProject[]
  busy: boolean
  onNewProject: () => void
  onNewProjectTo: () => void
  onCreateSample: () => void
  onOpenProject: () => void
  onOpenRecent: (project: RecentProject) => void
  onRemoveRecent: (id: string) => void
  onShowInFolder: (targetPath: string) => void
}

function formatDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(timestamp))
  } catch {
    return ''
  }
}

export default function HomeView({
  recentProjects,
  busy,
  onNewProject,
  onNewProjectTo,
  onCreateSample,
  onOpenProject,
  onOpenRecent,
  onRemoveRecent,
  onShowInFolder,
}: HomeViewProps) {
  return (
    <main className="home-view">
      <header className="home-header">
        <div className="home-heading">
          <span className="eyebrow">PROJECT WORKBENCH / 01</span>
          <h1>项目工作台</h1>
          <p>从一部影片开始，完成切镜、标注、分镜与导出。所有工程和素材都留在本机。</p>
        </div>
        <div className="home-status">
          <span className="home-status-index">{String(recentProjects.length).padStart(2, '0')}</span>
          <span>本地工程</span>
        </div>
      </header>

      <section className="home-actions" aria-label="开始">
        <button type="button" className="action-card action-primary" onClick={onNewProject} disabled={busy}>
          <span className="action-index">01</span>
          <span className="action-icon"><FilmSlate size={22} weight="regular" /></span>
          <span className="action-copy">
            <strong>新建项目</strong>
            <small>选择影片，生成代理、缩略图与镜头</small>
          </span>
          <ArrowUpRight className="action-arrow" size={18} weight="regular" />
        </button>

        <button type="button" className="action-card" onClick={onOpenProject} disabled={busy}>
          <span className="action-index">02</span>
          <span className="action-icon"><FolderOpen size={22} weight="regular" /></span>
          <span className="action-copy">
            <strong>打开项目</strong>
            <small>继续已有的拉片工程</small>
          </span>
          <ArrowUpRight className="action-arrow" size={18} weight="regular" />
        </button>

        <button type="button" className="action-card" onClick={onCreateSample} disabled={busy}>
          <span className="action-index">03</span>
          <span className="action-icon"><PlayCircle size={22} weight="regular" /></span>
          <span className="action-copy">
            <strong>载入示例</strong>
            <small>30 秒六镜头，直接体验完整工作流</small>
          </span>
          <ArrowUpRight className="action-arrow" size={18} weight="regular" />
        </button>
      </section>

      <div className="home-sub-actions">
        <button type="button" onClick={onNewProjectTo} disabled={busy}>
          <FilmStrip size={15} weight="regular" />
          新建到指定文件夹
        </button>
        <span>支持 MP4 / MOV / MKV / MXF 等格式</span>
      </div>

      <section className="recent-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">CONTINUE</span>
            <h2>最近项目</h2>
          </div>
          <span className="section-count">{recentProjects.length} 个工程</span>
        </div>

        {recentProjects.length === 0 ? (
          <div className="recent-empty">
            <div className="recent-empty-strip" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
            <div>
              <strong>还没有工程</strong>
              <p>新建一个项目，或从上方载入示例。示例会自动完成切镜和代表帧。</p>
            </div>
          </div>
        ) : (
          <div className="recent-grid">
            {recentProjects.map((project) => (
              <article className="recent-card" key={project.id}>
                <button
                  type="button"
                  className="recent-main"
                  onClick={() => onOpenRecent(project)}
                  title={`打开 ${project.name}`}
                >
                  <span className="recent-thumb">
                    {project.thumbnailPath ? (
                      <img src={mediaUrl(project.thumbnailPath)} alt="" draggable={false} />
                    ) : (
                      <FolderSimple size={24} weight="regular" />
                    )}
                  </span>
                  <span className="recent-copy">
                    <span className="recent-kicker">PROJECT / {project.shotCount} SHOTS</span>
                    <strong>{project.name}</strong>
                    <span className="recent-path" title={project.dir}>{project.dir}</span>
                    <span className="recent-meta">{formatDate(project.updatedAt)} · {project.shotCount} 镜</span>
                  </span>
                </button>
                <div className="recent-actions">
                  <button
                    type="button"
                    className="icon-button"
                    title="在资源管理器中显示"
                    aria-label="在资源管理器中显示"
                    onClick={() => onShowInFolder(project.dir)}
                  >
                    <ArrowSquareOut size={15} weight="regular" />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title="从列表移除"
                    aria-label="从列表移除"
                    onClick={() => onRemoveRecent(project.id)}
                  >
                    <X size={15} weight="regular" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="home-facts" aria-label="工作区信息">
        <div><strong>LOCAL</strong><span>素材不上传</span></div>
        <div><strong>AUTO SAVE</strong><span>原子写入</span></div>
        <div><strong>PORTABLE</strong><span>工程可移动</span></div>
        <div><strong>1.0</strong><span>完整导出链</span></div>
      </section>
    </main>
  )
}
