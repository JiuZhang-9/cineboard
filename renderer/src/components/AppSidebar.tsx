import {
  FilmSlate,
  FilmStrip,
  FolderSimple,
  HardDrives,
  House,
  PlayCircle,
  SidebarSimple,
  SquaresFour,
} from '@phosphor-icons/react'
import { mediaUrl } from '../media'
import type { AppView, Project, RecentProject } from '../types'

type AppSidebarProps = {
  project: Project | null
  recentProjects: RecentProject[]
  currentView: AppView
  collapsed: boolean
  busy: boolean
  version?: string
  onToggleCollapsed: () => void
  onHome: () => void
  onNavigate: (view: Exclude<AppView, 'home'>) => void
  onOpenRecent: (project: RecentProject) => void
}

function compactDate(timestamp: number) {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(timestamp))
  } catch {
    return ''
  }
}

const NAV_ITEMS: Array<{
  view: Exclude<AppView, 'home'>
  label: string
  hint: string
  icon: typeof House
}> = [
  { view: 'review', label: '拉片台', hint: '切镜与标注', icon: FilmStrip },
  { view: 'board', label: '分镜墙', hint: '空间与叙事', icon: SquaresFour },
  { view: 'animatic', label: '动态预演', hint: 'Animatic · 预演导出', icon: PlayCircle },
]

export default function AppSidebar({
  project,
  recentProjects,
  currentView,
  collapsed,
  busy,
  version,
  onToggleCollapsed,
  onHome,
  onNavigate,
  onOpenRecent,
}: AppSidebarProps) {
  return (
    <aside
      className={`app-sidebar${collapsed ? ' is-collapsed' : ''}`}
      aria-label="主导航"
    >
      <div className="sidebar-brand-row">
        <button
          type="button"
          className="sidebar-brand"
          onClick={onHome}
          title="CineBoard 项目库"
          disabled={busy}
        >
          <span className="brand-mark" aria-hidden="true">
            <span>C</span>
            <i />
          </span>
          <span className={`brand-copy${collapsed ? ' is-collapsed' : ''}`}>
            <strong>CineBoard</strong>
            <small>{version ? `v${version} · Film Workbench` : 'Film Workbench'}</small>
          </span>
        </button>
        <button
          type="button"
          className="sidebar-collapse"
          onClick={onToggleCollapsed}
          title={collapsed ? '展开侧栏' : '收起侧栏'}
          aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
          aria-expanded={!collapsed}
        >
          <SidebarSimple size={17} weight="regular" />
        </button>
      </div>

      <div className="sidebar-body">
        <div className="sidebar-section">
          <span className={`sidebar-label${collapsed ? ' is-collapsed' : ''}`}>工作区</span>
          <button
            type="button"
            className={`sidebar-nav-item${currentView === 'home' ? ' is-active' : ''}`}
            onClick={onHome}
            title="项目库"
            disabled={busy}
            aria-current={currentView === 'home' ? 'page' : undefined}
          >
            <span className="sidebar-icon"><House size={18} weight={currentView === 'home' ? 'fill' : 'regular'} /></span>
            {!collapsed ? (
              <span className="sidebar-nav-copy">
                <strong>项目库</strong>
                <small>项目工作台</small>
              </span>
            ) : null}
          </button>

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <button
                type="button"
                key={item.view}
                data-tour={`nav-${item.view}`}
                className={`sidebar-nav-item${currentView === item.view ? ' is-active' : ''}`}
                onClick={() => onNavigate(item.view)}
                title={project ? item.label : `${item.label}（打开上次的工程）`}
                disabled={busy}
                aria-current={currentView === item.view ? 'page' : undefined}
              >
                <span className="sidebar-icon"><Icon size={18} weight={currentView === item.view ? 'fill' : 'regular'} /></span>
                <span
                  className={`sidebar-nav-copy${collapsed ? ' is-collapsed' : ''}`}
                  aria-hidden={collapsed || undefined}
                >
                  <strong>{item.label}</strong>
                  <small>{item.hint}</small>
                </span>
                {project && item.view === 'review' ? (
                  <span className={`sidebar-count${collapsed ? ' is-collapsed' : ''}`}>
                    {project.shots.length}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>

        {project ? (
          <div className={`sidebar-project${collapsed ? ' is-collapsed' : ''}`}>
            <span className="sidebar-label">当前工程</span>
            <div className="sidebar-project-main">
              <span className="sidebar-project-thumb">
                {project.media.thumbnailPath ? (
                  <img src={mediaUrl(project.media.thumbnailPath)} alt="" />
                ) : (
                  <FilmSlate size={18} weight="regular" />
                )}
              </span>
              <div className="sidebar-project-copy">
                <strong title={project.name}>{project.name}</strong>
                <small>{project.shots.length} 镜 · {project.media.width}×{project.media.height}</small>
              </div>
            </div>
            <div className="sidebar-project-path" title={project.dir}>{project.dir}</div>
          </div>
        ) : null}

        {recentProjects.length > 0 ? (
          <div className={`sidebar-section sidebar-recent-section${collapsed ? ' is-collapsed' : ''}`}>
            <span className="sidebar-label">最近项目</span>
            <div className="sidebar-recents">
              {recentProjects.slice(0, 4).map((recent) => (
                <button
                  type="button"
                  className="sidebar-recent"
                  key={recent.id}
                  onClick={() => onOpenRecent(recent)}
                  title={`${recent.name}\n${recent.dir}`}
                  disabled={busy}
                >
                  <span className="sidebar-recent-thumb">
                    {recent.thumbnailPath ? (
                      <img src={mediaUrl(recent.thumbnailPath)} alt="" />
                    ) : (
                      <FolderSimple size={15} weight="regular" />
                    )}
                  </span>
                  <span className="sidebar-recent-copy">
                    <strong>{recent.name}</strong>
                    <small>{recent.shotCount} 镜 · {compactDate(recent.updatedAt)}</small>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="sidebar-footer">
        <HardDrives size={15} weight="regular" />
        <span className={collapsed ? ' is-collapsed' : ''}>本地工作区</span>
      </div>
    </aside>
  )
}
