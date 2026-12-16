import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CaretRight, Gear, ListChecks, Moon, Question, Sun } from '@phosphor-icons/react'
import AnimaticView from './components/AnimaticView'
import AppSidebar from './components/AppSidebar'
import BoardView from './components/BoardView'
import GuidedTour from './components/GuidedTour'
import HomeView from './components/HomeView'
import ManualDialog from './components/ManualDialog'
import ReviewView from './components/ReviewView'
import SettingsDialog from './components/SettingsDialog'
import WorkflowBar from './components/WorkflowBar'
import {
  REVIEW_TOUR_STEPS,
  buildWorkflowSteps,
  hasSeenReviewTour,
  isShotAnnotated,
  markReviewTourSeen,
  nextWorkflowStep,
  readWorkflowActivity,
  readWorkflowHidden,
  updateWorkflowActivity,
  writeWorkflowHidden,
} from './onboarding'
import {
  flushSaves,
  persistProject,
  resetSaveQueue,
  subscribeSaveError,
  subscribeSaveStatus,
} from './save-queue'
import { mediaUrl } from './media'
import type { AnimaticExportOptions } from './components/AnimaticView'
import type { WorkflowActivity, WorkflowStepState } from './onboarding'
import type {
  AppView,
  Project,
  RecentProject,
  ReviewIntent,
  WorkspaceView,
} from './types'

type ReviewIntentInput =
  | { type: 'analyze' }
  | { type: 'open-export' }
  | {
      type: 'focus-shot'
      shotId: string
      highlight?: 'annotate' | 'representative'
    }

const RECENT_KEY = 'cineboard.projects.v1'
const THEME_KEY = 'cineboard.theme.v1'
const SIDEBAR_KEY = 'cineboard.sidebar.collapsed.v1'
const MAX_RECENT = 8

function readTheme(): 'dark' | 'light' {
  return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
}

function readSidebarCollapsed(): boolean {
  return localStorage.getItem(SIDEBAR_KEY) === '1'
}

function viewLabel(view: AppView): string {
  if (view === 'review') return '拉片台'
  if (view === 'board') return '分镜墙'
  if (view === 'animatic') return '动态预演'
  return '项目库'
}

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

function formatSpeed(bytesPerSecond?: number): string {
  if (!bytesPerSecond || bytesPerSecond <= 0) return ''
  if (bytesPerSecond >= 1024 * 1024) {
    return `${(bytesPerSecond / 1024 / 1024).toFixed(1)} MB/s`
  }
  return `${Math.max(1, Math.round(bytesPerSecond / 1024))} KB/s`
}

function formatEta(seconds?: number): string {
  if (!seconds || seconds <= 0 || !Number.isFinite(seconds)) return ''
  if (seconds >= 3600) return `剩余约 ${Math.ceil(seconds / 3600)} 小时`
  if (seconds >= 60) return `剩余约 ${Math.ceil(seconds / 60)} 分钟`
  return `剩余约 ${Math.max(1, Math.ceil(seconds))} 秒`
}

function updateDetail(status: CineBoardUpdateStatus): string {
  switch (status.state) {
    case 'checking':
      return '正在连接更新服务'
    case 'available':
      return `新版本 v${status.version ?? ''} 已发现，正在下载`
    case 'downloading':
      return [
        `正在下载 ${status.percent ?? 0}%`,
        formatSpeed(status.speed),
        formatEta(status.etaSeconds),
      ]
        .filter(Boolean)
        .join(' · ')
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
  const [version, setVersion] = useState('1.0.0')
  const [updateStatus, setUpdateStatus] = useState<CineBoardUpdateStatus>({ state: 'idle' })
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>(() => readRecentProjects())
  const [project, setProject] = useState<Project | null>(null)
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('review')
  const [theme, setTheme] = useState<'dark' | 'light'>(readTheme)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const [focusShotId, setFocusShotId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyMessage, setBusyMessage] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<
    'saved' | 'saving' | 'dirty'
  >('saved')
  const [animaticProgress, setAnimaticProgress] = useState<number | null>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  const [workflowHidden, setWorkflowHidden] = useState(readWorkflowHidden)
  const [activityTick, setActivityTick] = useState(0)
  const [reviewIntent, setReviewIntent] = useState<ReviewIntent | null>(null)
  const intentNonceRef = useRef(0)
  const autoOpenedRef = useRef(false)

  useEffect(() => {
    let disposed = false
    api?.getVersion().then((value) => {
      if (!disposed && value) setVersion(value)
    })
    const unsubscribe = api?.onUpdateStatus((status) => {
      if (!disposed) setUpdateStatus(status)
    })
    const unsubscribeSaveStatus = subscribeSaveStatus((status) => {
      if (!disposed) setSaveState(status)
    })
    const unsubscribeSaveError = subscribeSaveError((message) => {
      if (!disposed) setNotice(message)
    })
    const unsubscribeClose = api?.onPrepareClose(() => {
      void flushSaves().finally(() => api.confirmClose())
    })
    const unsubscribeAnimatic = api?.onAnimaticProgress((progress) => {
      if (!disposed) setAnimaticProgress(progress.value)
    })
    return () => {
      disposed = true
      unsubscribe?.()
      unsubscribeSaveStatus()
      unsubscribeSaveError()
      unsubscribeClose?.()
      unsubscribeAnimatic?.()
    }
  }, [api])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    localStorage.setItem(THEME_KEY, theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed ? '1' : '0')
  }, [sidebarCollapsed])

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
  const currentView: AppView = project ? workspaceView : 'home'
  const saveLabel =
    saveState === 'saving' ? '写入中' : saveState === 'dirty' ? '未保存' : '已保存'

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

  const applyProject = useCallback((next: Project) => {
    resetSaveQueue()
    setReviewIntent(null)
    setProject(next)
    rememberProject(next)
  }, [rememberProject])

  const handleSaveProject = useCallback(
    (next: Project, immediate = false) => {
      setProject(next)
      rememberProject(next)
      persistProject(next, immediate)
    },
    [rememberProject],
  )

  const projectId = project?.id ?? ''
  const workflowActivity = useMemo(
    () => (projectId ? readWorkflowActivity(projectId) : {}),
    [projectId, activityTick],
  )
  const workflowSteps = useMemo(
    () => (project ? buildWorkflowSteps(project, workflowActivity) : []),
    [project, workflowActivity],
  )
  const nextWorkflow = useMemo(
    () => nextWorkflowStep(workflowSteps),
    [workflowSteps],
  )

  const markActivity = useCallback(
    (id: string, patch: Partial<WorkflowActivity>) => {
      if (!id) return
      updateWorkflowActivity(id, patch)
      setActivityTick((value) => value + 1)
    },
    [],
  )

  const navigateWorkspace = useCallback(
    (view: WorkspaceView) => {
      setWorkspaceView(view)
      if (!project) return
      if (view === 'board') markActivity(project.id, { boardVisited: true })
      else if (view === 'animatic') {
        markActivity(project.id, { animaticVisited: true })
      }
    },
    [project, markActivity],
  )

  const sendReviewIntent = useCallback((intent: ReviewIntentInput) => {
    intentNonceRef.current += 1
    setReviewIntent({
      ...intent,
      nonce: intentNonceRef.current,
    } as ReviewIntent)
  }, [])

  const handleWorkflowStep = useCallback(
    (step: WorkflowStepState) => {
      if (!project) return
      if (step.id === 'board') {
        navigateWorkspace('board')
        return
      }
      if (step.id === 'animatic') {
        navigateWorkspace('animatic')
        return
      }
      setWorkspaceView('review')
      if (step.id === 'cut') {
        if (project.shots.length === 0) sendReviewIntent({ type: 'analyze' })
        return
      }
      if (step.id === 'annotate') {
        const target =
          project.shots.find((shot) => !isShotAnnotated(shot)) ??
          project.shots[0]
        if (target) {
          sendReviewIntent({
            type: 'focus-shot',
            shotId: target.id,
            highlight: 'annotate',
          })
        }
        return
      }
      if (step.id === 'representative') {
        const target =
          project.shots.find((shot) => !shot.representativeFramePath) ??
          project.shots[0]
        if (target) {
          sendReviewIntent({
            type: 'focus-shot',
            shotId: target.id,
            highlight: 'representative',
          })
        }
        return
      }
      if (step.id === 'export') {
        sendReviewIntent({ type: 'open-export' })
      }
    },
    [project, navigateWorkspace, sendReviewIntent],
  )

  const handleNextWorkflowStep = useCallback(() => {
    if (nextWorkflow) handleWorkflowStep(nextWorkflow)
  }, [nextWorkflow, handleWorkflowStep])

  const openTour = useCallback(() => {
    if (!project) return
    setManualOpen(false)
    setWorkspaceView('review')
    setTourOpen(true)
  }, [project])

  const closeTour = useCallback(() => {
    markReviewTourSeen()
    setTourOpen(false)
  }, [])

  const toggleWorkflowHidden = useCallback(() => {
    setWorkflowHidden((value) => {
      const next = !value
      writeWorkflowHidden(next)
      return next
    })
  }, [])

  useEffect(() => {
    if (!project || workspaceView !== 'review' || tourOpen || manualOpen) return
    if (project.shots.length === 0) return
    if (hasSeenReviewTour()) return
    setTourOpen(true)
  }, [project, workspaceView, tourOpen, manualOpen])

  useEffect(() => {
    let disposed = false
    api?.getLaunchProject().then(async (launchProject) => {
      if (disposed) return
      if (launchProject) {
        applyProject(launchProject)
        setWorkspaceView('review')
        return
      }
      // 没有命令行指定的工程时，自动打开最近的一个，避免停在灰色空状态。
      if (autoOpenedRef.current) return
      autoOpenedRef.current = true
      const recent = readRecentProjects()[0]
      if (!recent) return
      try {
        const opened = await api.openProject(recent.dir)
        if (disposed) return
        applyProject(opened)
        setWorkspaceView('review')
      } catch (error) {
        if (disposed) return
        const message = error instanceof Error ? error.message : ''
        if (message.includes('影片不存在')) {
          setNotice('上次工程的原片不在原位置：可从项目库打开它并重新定位。')
        }
      }
    })
    return () => {
      disposed = true
    }
  }, [api, applyProject])

  async function handleNewProject(customLocation = false) {
    if (!api || busyMessage) return
    try {
      const videoPath = await api.chooseVideo()
      if (!videoPath) return

      let parentDir: string | null = null
      if (customLocation) {
        parentDir = await api.chooseProjectParent()
        if (!parentDir) return
      }

      await flushSaves()
      setBusyMessage('正在读取影片、生成代理与缩略图…')
      const created = await api.createProject(videoPath, parentDir)
      applyProject(created)
      setWorkspaceView('review')
      setFocusShotId(null)
      setNotice(`项目「${created.name}」已创建，可以开始切镜了。`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '创建项目失败。')
    } finally {
      setBusyMessage(null)
    }
  }

  async function handleCreateSample() {
    if (!api || busyMessage) return
    setBusyMessage('正在生成示例影片、自动切镜并生成代表帧…')
    try {
      await flushSaves()
      const created = await api.createSampleProject()
      applyProject(created)
      setWorkspaceView('review')
      setFocusShotId(null)
      setNotice(
        '示例工程已创建：已自动切镜并生成代表帧，可以直接播放、标注和导出。',
      )
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : '示例工程创建失败。',
      )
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

  async function relinkProjectAt(
    dir: string,
    videoPath: string,
    allowRescale = false,
  ): Promise<Project> {
    return api!.relinkProject(dir, videoPath, allowRescale)
  }

  async function applyRelinkedProject(relinked: Project) {
    applyProject(relinked)
    setWorkspaceView('review')
    setFocusShotId(null)
    setNotice('原片已重新链接。')
  }

  async function openProjectAt(dir: string) {
    if (!api) return
    await flushSaves()
    setBusyMessage('正在打开项目…')
    try {
      const opened = await api.openProject(dir)
      applyProject(opened)
      setWorkspaceView('review')
      setFocusShotId(null)
    } catch (error) {
      const message =
        error instanceof Error ? error.message : '打开项目失败。'

      if (message.includes('影片不存在')) {
        const shouldRelink = window.confirm(
          '工程引用的影片不存在。是否选择原片的新位置？',
        )
        if (shouldRelink) {
          const videoPath = await api.chooseVideo()
          if (videoPath) {
            setBusyMessage('正在重新链接原片并更新工程…')
            try {
              await applyRelinkedProject(await relinkProjectAt(dir, videoPath))
            } catch (relinkError) {
              const relinkMessage = relinkError instanceof Error
                ? relinkError.message
                : '重新链接失败。'
              if (
                relinkMessage.includes('时长或帧率不一致') &&
                window.confirm(
                  '所选影片与工程时长或帧率不一致。\n\n继续会按新影片比例重排帧号，切点、标注和分镜墙卡片会尽量迁移，但需要人工复核。仍要继续吗？',
                )
              ) {
                try {
                  await applyRelinkedProject(
                    await relinkProjectAt(dir, videoPath, true),
                  )
                } catch (rescaleError) {
                  setNotice(
                    rescaleError instanceof Error
                      ? rescaleError.message
                      : '重新链接失败。',
                  )
                }
              } else {
                setNotice(relinkMessage)
              }
            }
            return
          }
        }
      }

      setNotice(message)
    } finally {
      setBusyMessage(null)
    }
  }

  function handleRemoveRecent(id: string) {
    setRecentProjects((current) => current.filter((item) => item.id !== id))
  }

  function handleShowInFolder(targetPath: string) {
    void api?.showItemInFolder(targetPath)
  }

  const handleRelinkOriginal = useCallback(async () => {
    if (!api || !project) return
    const videoPath = await api.chooseVideo()
    if (!videoPath) return
    const saved = await flushSaves()
    if (!saved) {
      setNotice('当前修改未能保存，已取消重新定位。')
      return
    }
    setBusyMessage('正在重新定位原片…')
    try {
      await applyRelinkedProject(await relinkProjectAt(project.dir, videoPath))
    } catch (error) {
      const message = error instanceof Error ? error.message : '重新定位失败。'
      if (
        message.includes('时长或帧率不一致') &&
        window.confirm(
          '所选影片与工程时长或帧率不一致。\n\n继续会按新影片比例重排帧号，切点、标注和分镜墙卡片会尽量迁移，但需要人工复核。仍要继续吗？',
        )
      ) {
        try {
          await applyRelinkedProject(
            await relinkProjectAt(project.dir, videoPath, true),
          )
        } catch (rescaleError) {
          setNotice(
            rescaleError instanceof Error ? rescaleError.message : '重新定位失败。',
          )
        }
      } else {
        setNotice(message)
      }
    } finally {
      setBusyMessage(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, project])

  const handleExportAnimatic = useCallback(
    async (options: AnimaticExportOptions) => {
      if (!api || !project) throw new Error('当前没有打开的工程。')
      const saved = await flushSaves()
      if (!saved) throw new Error('工程尚未保存完成，已取消 Animatic 导出。')
      setAnimaticProgress(0)
      try {
        const result = await api.exportAnimatic(project.dir, options)
        markActivity(project.id, { animaticExportedAt: Date.now() })
        setNotice(`Animatic MP4 已导出到：${result.animaticPath}`)
      } finally {
        setAnimaticProgress(null)
      }
    },
    [api, project, markActivity],
  )

  async function handleBackToHome() {
    await flushSaves()
    setProject(null)
    setFocusShotId(null)
    setWorkspaceView('review')
    if (saveState === 'dirty') setNotice('部分修改保存失败，请检查工程目录。')
  }

  async function handleUpdateClick() {
    if (!api) return
    if (updateStatus.state === 'downloaded') {
      await flushSaves()
      await api.installUpdate()
      return
    }
    if (!canCheck) return
    setUpdateStatus({ state: 'checking' })
    await api.checkForUpdates()
  }

  return (
    <div
      className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}
      data-theme={theme}
    >
      <AppSidebar
        project={project}
        recentProjects={recentProjects}
        currentView={currentView}
        collapsed={sidebarCollapsed}
        busy={Boolean(busyMessage)}
        version={version}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
        onHome={() => {
          if (project) void handleBackToHome()
        }}
        onNavigate={(view) => {
          if (project) {
            navigateWorkspace(view)
            return
          }
          const recent = recentProjects[0]
          if (!recent) {
            setNotice('还没有工程：先在项目库「新建项目」或「载入示例」。')
            return
          }
          void (async () => {
            await openProjectAt(recent.dir)
            setWorkspaceView(view)
          })()
        }}
        onOpenRecent={(recent) => void openProjectAt(recent.dir)}
      />

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-context">
            <span className="topbar-eyebrow">CINEBOARD / {viewLabel(currentView).toUpperCase()}</span>
            <div className="topbar-breadcrumb">
              {project ? (
                <>
                  <span>项目库</span>
                  <CaretRight size={12} weight="bold" />
                  <strong>{project.name}</strong>
                  <CaretRight size={12} weight="bold" />
                  <span>{viewLabel(workspaceView)}</span>
                </>
              ) : (
                <strong>项目工作台</strong>
              )}
            </div>
          </div>

          <div className="topbar-right">
            {project ? (
              <span className={`save-indicator ${saveState}`}>
                <i />
                {saveLabel}
              </span>
            ) : null}
            <span className="version-pill">v{version}</span>
            <button
              type="button"
              className="icon-button"
              data-tour="settings-button"
              onClick={() => setSettingsOpen(true)}
              title="设置（外观 / 引导 / 本地模型 / 更新）"
              aria-label="打开设置"
            >
              <Gear size={16} weight="regular" />
            </button>
            {project ? (
              <button
                type="button"
                className={`icon-button workflow-toggle${workflowHidden ? '' : ' is-active'}`}
                onClick={toggleWorkflowHidden}
                title={workflowHidden ? '显示拉片流程条' : '隐藏拉片流程条'}
                aria-label={workflowHidden ? '显示拉片流程条' : '隐藏拉片流程条'}
                aria-pressed={!workflowHidden}
              >
                <ListChecks size={15} weight="regular" />
              </button>
            ) : null}
            <button
              type="button"
              className="update-button topbar-help"
              data-tour="manual-button"
              onClick={() => setManualOpen(true)}
              title="使用说明与界面引导"
            >
              <Question size={13} weight="regular" />
              使用说明
            </button>
            <button
              type="button"
              className="icon-button theme-toggle"
              onClick={() => setTheme((value) => value === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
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

        <div className="workspace-content">
          {project && !workflowHidden ? (
            <WorkflowBar
              steps={workflowSteps}
              onStep={handleWorkflowStep}
              onNext={handleNextWorkflowStep}
              onOpenGuide={openTour}
              onHide={toggleWorkflowHidden}
            />
          ) : null}

          <div className="workspace-stage">
            {project ? (
              workspaceView === 'board' ? (
                <BoardView
                  project={project}
                  onSave={handleSaveProject}
                  onFlush={flushSaves}
                  onBack={() => navigateWorkspace('review')}
                  onOpenShot={(shotId) => {
                    setFocusShotId(shotId)
                    setWorkspaceView('review')
                  }}
                  onNotice={setNotice}
                />
              ) : workspaceView === 'animatic' ? (
                <AnimaticView
                  project={{
                    name: project.name,
                    fpsNum: project.media.fpsNum,
                    fpsDen: project.media.fpsDen,
                    shots: project.shots,
                  }}
                  mediaUrl={mediaUrl(project.media.playbackPath)}
                  frameUrl={(shot) => {
                    const target = project.shots.find((item) => item.id === shot.id)
                    const fallback = target
                      ? project.media.filmstripPaths[
                          Math.min(
                            project.media.filmstripPaths.length - 1,
                            Math.floor(
                              (target.representativeFrame /
                                Math.max(1, project.media.duration * project.media.fpsNum / project.media.fpsDen)) *
                                project.media.filmstripPaths.length,
                            ),
                          )
                        ]
                      : undefined
                    return mediaUrl(target?.representativeFramePath || fallback)
                  }}
                  exporting={animaticProgress !== null}
                  exportProgress={animaticProgress}
                  onBack={() => navigateWorkspace('review')}
                  onOpenShot={(shotId) => {
                    setFocusShotId(shotId)
                    setWorkspaceView('review')
                  }}
                  onExport={handleExportAnimatic}
                />
              ) : (
                <ReviewView
                  project={project}
                  focusShotId={focusShotId}
                  onSave={handleSaveProject}
                  onFlush={flushSaves}
                  onBack={() => void handleBackToHome()}
                  onRelinkOriginal={() => void handleRelinkOriginal()}
                  onNotice={setNotice}
                  onOpenHelp={() => setManualOpen(true)}
                  onOpenSettings={() => setSettingsOpen(true)}
                  overlayOpen={manualOpen || tourOpen || settingsOpen}
                  intent={reviewIntent}
                  onIntentHandled={() => setReviewIntent(null)}
                  onExported={() =>
                    markActivity(project.id, { exportedAt: Date.now() })
                  }
                />
              )
            ) : (
              <HomeView
                recentProjects={recentProjects}
                busy={Boolean(busyMessage)}
                onNewProject={() => void handleNewProject(false)}
                onNewProjectTo={() => void handleNewProject(true)}
                onCreateSample={() => void handleCreateSample()}
                onOpenProject={handleOpenProject}
                onOpenRecent={(recent) => void openProjectAt(recent.dir)}
                onRemoveRecent={handleRemoveRecent}
                onShowInFolder={handleShowInFolder}
              />
            )}
          </div>
        </div>

        <footer className="statusbar">
          <div className="status-left">
            <span className="status-dot" />
            <span>本地处理 · 素材不会上传</span>
          </div>
          <div className="status-right" title={updateText}>
            <span>v{version}</span>
            {project ? (
              <>
                <span className="status-sep">/</span>
                <span>{saveLabel}</span>
              </>
            ) : null}
            <span className="status-sep">/</span>
            <span>{updateText}</span>
          </div>
        </footer>
      </div>

      {busyMessage ? (
        <div className="busy-overlay global">
          <div className="spinner" />
          <strong>{busyMessage}</strong>
          <span>首次导入长片可能需要几分钟，请保持应用打开。</span>
        </div>
      ) : null}

      <ManualDialog
        open={manualOpen}
        canStartTour={Boolean(project)}
        onStartTour={openTour}
        onClose={() => setManualOpen(false)}
      />

      <SettingsDialog
        open={settingsOpen}
        version={version}
        theme={theme}
        onThemeChange={setTheme}
        showWorkflowBar={!workflowHidden}
        onToggleWorkflowBar={(show) => {
          setWorkflowHidden(!show)
          writeWorkflowHidden(!show)
        }}
        canStartTour={Boolean(project)}
        onReplayTour={openTour}
        projectDir={project?.dir ?? null}
        onShowProjectDir={
          project && api
            ? () => void api.showItemInFolder(project.dir)
            : undefined
        }
        onClose={() => setSettingsOpen(false)}
      />

      {tourOpen ? (
        <GuidedTour steps={REVIEW_TOUR_STEPS} onClose={closeTour} />
      ) : null}

      {notice ? <div className="toast">{notice}</div> : null}
    </div>
  )
}
