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
    }).format(new Date(timestamp))
  } catch {
    return ''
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
            手动修正切点，整理镜头笔记，再导出镜头表与分镜 PDF。
          </p>

          <div className="hero-actions">
            <button type="button" className="primary-button" onClick={onNewProject} disabled={busy}>
              <span className="button-icon">＋</span>
              新建项目
            </button>
            <button type="button" className="secondary-button" onClick={onOpenProject} disabled={busy}>
              打开项目
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={onNewProjectTo}
              disabled={busy}
              title="选择工程保存位置"
            >
              新建到…
            </button>
            <button
              type="button"
              className="ghost-button sample-button"
              onClick={onCreateSample}
              disabled={busy}
              title="生成 30 秒六镜头示例，自动完成切镜与代表帧"
            >
              载入示例
            </button>
          </div>

          <div className="hero-hints">
            <span>本地处理</span>
            <span>无需联网</span>
            <span>工程可移动</span>
          </div>
          <p className="hero-test-hint">
            第一次用？点「载入示例」，不需要准备影片也能走完
            切镜 → 标注 → 导出 全流程。
          </p>
        </div>

        <BoardPreview />
      </section>

      <section className="recent-section">
        <div className="section-heading">
          <div>
            <h2>最近项目</h2>
            <p>记录你打开过的影片工程。</p>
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
                <button
                  type="button"
                  className="recent-type project"
                  title="打开项目"
                  onClick={() => onOpenRecent(project)}
                >
                  {project.thumbnailPath ? (
                    <img src={mediaUrl(project.thumbnailPath)} alt="" draggable={false} />
                  ) : (
                    '▤'
                  )}
                </button>
                <button type="button" className="recent-info as-button" onClick={() => onOpenRecent(project)}>
                  <strong>{project.name}</strong>
                  <span title={project.dir}>{project.dir}</span>
                </button>
                <div className="recent-time">
                  {formatDate(project.updatedAt)}
                  {project.shotCount > 0 ? ` · ${project.shotCount} 镜` : ''}
                </div>
                <div className="recent-actions">
                  <button
                    type="button"
                    className="icon-button"
                    title="在资源管理器中显示"
                    onClick={() => onShowInFolder(project.dir)}
                  >
                    ↗
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title="从列表移除"
                    onClick={() => onRemoveRecent(project.id)}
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
          <p>镜头表 CSV 与分镜 PDF，直接交给下一环节。</p>
        </article>
      </section>
    </main>
  )
}
