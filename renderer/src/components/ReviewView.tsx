import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowsInLineHorizontal,
  ArrowUUpLeft,
  ArrowUUpRight,
  Camera,
  CornersOut,
  Export,
  MagicWand,
  Question,
  Scissors,
} from '@phosphor-icons/react'
import AiDialog from './AiDialog'
import ExportDialog from './ExportDialog'
import Timeline from './Timeline'
import { mediaUrl } from '../media'
import {
  clamp,
  findShotAtFrame,
  findShotIndex,
  mergeAdjacent,
  splitShotAtFrame,
  trimBoundary,
} from '../shot-ops'
import {
  durationToFrames,
  formatFrameCount,
  formatTimecode,
  frameToSeekSeconds,
  normalizeRate,
  secondsToFrame,
} from '../timecode'
import {
  pushHistory,
  redoHistory,
  resetHistory,
  subscribeHistory,
  undoHistory,
} from '../history-store'
import type { Project, ReviewIntent, Shot } from '../types'

type ReviewViewProps = {
  project: Project
  focusShotId?: string | null
  onSave: (project: Project, immediate?: boolean) => void
  onFlush: () => Promise<boolean>
  onBack: () => void
  onRelinkOriginal: () => void
  onNotice: (message: string) => void
  onOpenHelp: () => void
  onOpenSettings: () => void
  overlayOpen?: boolean
  intent?: ReviewIntent | null
  onIntentHandled?: () => void
  onExported?: () => void
}

const DEFAULT_THRESHOLD = 0.3
const SAVE_DELAY_MS = 650
const SHOT_SIZES = ['远景', '全景', '中景', '近景', '特写', '大特写', '其他']
const MOVEMENTS = [
  '固定',
  '摇镜',
  '移镜',
  '推镜',
  '拉镜',
  '跟镜',
  '升降',
  '手持',
  '其他',
]

function shotLabel(index: number): string {
  return String(index + 1).padStart(2, '0')
}

export default function ReviewView({
  project,
  focusShotId,
  onSave,
  onFlush,
  onBack,
  onRelinkOriginal,
  onNotice,
  onOpenHelp,
  onOpenSettings,
  overlayOpen = false,
  intent = null,
  onIntentHandled,
  onExported,
}: ReviewViewProps) {
  const api = window.cineboardApi
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const inspectorRef = useRef<HTMLElement | null>(null)
  const repButtonRef = useRef<HTMLButtonElement | null>(null)
  const projectRef = useRef(project)
  const mountedRef = useRef(true)

  const [historyState, setHistoryState] = useState({ undo: 0, redo: 0 })

  const rate = useMemo(
    () =>
      normalizeRate(
        project.media.fpsNum,
        project.media.fpsDen,
        project.media.fps,
      ),
    [project.media.fpsNum, project.media.fpsDen, project.media.fps],
  )
  const durationFrames = useMemo(
    () => durationToFrames(project.media.duration, rate),
    [project.media.duration, rate],
  )
  const shots = project.shots
  const initialShot =
    (focusShotId
      ? shots.find((shot) => shot.id === focusShotId)
      : null) ?? shots[0]

  const [currentFrame, setCurrentFrame] = useState(
    initialShot?.startFrame ?? 0,
  )
  const [isPlaying, setIsPlaying] = useState(false)
  const [selectedShotId, setSelectedShotId] = useState<string | null>(
    initialShot?.id ?? null,
  )
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD)
  const [busy, setBusy] = useState<string | null>(null)
  const [focusMode, setFocusMode] = useState(false)
  const [query, setQuery] = useState('')
  const [pulse, setPulse] = useState<'inspector' | 'representative' | null>(null)
  const pulseTimerRef = useRef<number | null>(null)
  const handledIntentRef = useRef(0)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormats, setExportFormats] = useState<CineBoardExportFormats>({
    csv: true,
    pdf: true,
    pptx: true,
    xlsx: true,
    fcp7: true,
    fcpxml: true,
  })
  const [aiOpen, setAiOpen] = useState(false)

  const selectedShot = useMemo(
    () => shots.find((shot) => shot.id === selectedShotId) ?? null,
    [shots, selectedShotId],
  )
  const selectedShotIndex = useMemo(
    () => findShotIndex(shots, selectedShotId),
    [shots, selectedShotId],
  )
  const activeShot = useMemo(
    () => findShotAtFrame(shots, currentFrame),
    [shots, currentFrame],
  )
  const visibleShots = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    const indexed = shots.map((shot, index) => ({ shot, index }))
    if (!normalizedQuery) return indexed
    return indexed.filter(({ shot }) =>
      [shot.note, shot.shotSize, shot.movement, shot.dialogue, shot.tags]
        .some((value) => value.toLowerCase().includes(normalizedQuery)),
    )
  }, [shots, query])

  useEffect(() => {
    projectRef.current = project
  }, [project])

  useEffect(() => {
    const unsubscribe = subscribeHistory(setHistoryState)
    return () => {
      mountedRef.current = false
      unsubscribe()
    }
  }, [])

  const flushPending = useCallback(() => onFlush(), [onFlush])

  const persist = useCallback(
    (next: Project, immediate = false) => {
      onSave(next, immediate)
    },
    [onSave],
  )

  const seekToFrame = useCallback(
    (frame: number) => {
      const target = Math.min(
        Math.max(0, Math.floor(frame)),
        Math.max(0, durationFrames - 1),
      )
      const video = videoRef.current
      if (video) {
        const seconds = Math.min(
          frameToSeekSeconds(target, rate),
          Math.max(0, project.media.duration - 0.001),
        )
        video.currentTime = seconds
      }
      setCurrentFrame(target)
    },
    [durationFrames, rate, project.media.duration],
  )

  const syncFrameFromVideo = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    const frame = Math.min(
      durationFrames - 1,
      secondsToFrame(video.currentTime, rate),
    )
    setCurrentFrame(Math.max(0, frame))
  }, [durationFrames, rate])

  const frameFromVideo = useCallback(() => {
    const video = videoRef.current
    const frame = secondsToFrame(video?.currentTime ?? 0, rate)
    const safeFrame = Math.min(Math.max(0, frame), Math.max(0, durationFrames - 1))
    setCurrentFrame(safeFrame)
    return safeFrame
  }, [durationFrames, rate])

  useEffect(() => {
    resetHistory(project.id)

    const first =
      (focusShotId
        ? project.shots.find((shot) => shot.id === focusShotId)
        : null) ?? project.shots[0]
    setSelectedShotId(first?.id ?? null)
    setCurrentFrame(first?.startFrame ?? 0)
    if (videoRef.current && first) {
      videoRef.current.currentTime = frameToSeekSeconds(
        first.startFrame,
        rate,
      )
    }
    // 只在切换工程时重置播放位置与历史
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id])

  useEffect(() => {
    if (selectedShotId && shots.some((shot) => shot.id === selectedShotId)) {
      return
    }
    const target =
      findShotAtFrame(shots, currentFrame) ?? shots[0] ?? null
    setSelectedShotId(target?.id ?? null)
  }, [shots, selectedShotId, currentFrame])

  const selectShot = useCallback(
    (shot: Shot, seekToStart = true) => {
      setSelectedShotId(shot.id)
      if (seekToStart) seekToFrame(shot.startFrame)
    },
    [seekToFrame],
  )

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      if (
        video.ended ||
        video.currentTime >= project.media.duration - 0.05
      ) {
        seekToFrame(0)
      }
      video.play().catch(() => onNotice('无法播放当前影片。'))
    } else {
      video.pause()
    }
  }, [onNotice, project.media.duration, seekToFrame])

  const stepFrame = useCallback(
    (direction: number) => {
      const video = videoRef.current
      if (!video) return
      video.pause()
      const base = secondsToFrame(video.currentTime, rate)
      seekToFrame(base + direction)
    },
    [rate, seekToFrame],
  )

  const jumpShot = useCallback(
    (direction: number) => {
      if (shots.length === 0) return
      const index = activeShot
        ? findShotIndex(shots, activeShot.id)
        : selectedShotIndex
      const nextIndex = clamp(index + direction, 0, shots.length - 1)
      const target = shots[nextIndex]
      if (target) selectShot(target)
    },
    [activeShot, selectedShotIndex, selectShot, shots],
  )

  const applyShots = useCallback(
    (
      nextShots: Shot[],
      options: {
        selectId?: string | null
        immediate?: boolean
        history?: boolean
      } = {},
    ) => {
      const current = projectRef.current
      if (options.history !== false) {
        pushHistory(current)
      }

      persist(
        { ...current, shots: nextShots },
        options.immediate !== false,
      )
      if (options.selectId !== undefined) {
        setSelectedShotId(options.selectId)
      }
    },
    [persist],
  )

  const undo = useCallback(() => {
    const current = projectRef.current
    const previous = undoHistory(current)
    if (!previous) return
    persist(previous, true)

    if (
      selectedShotId &&
      !previous.shots.some((shot) => shot.id === selectedShotId)
    ) {
      const target =
        findShotAtFrame(previous.shots, currentFrame) ??
        previous.shots[0] ??
        null
      setSelectedShotId(target?.id ?? null)
    }
  }, [persist, selectedShotId, currentFrame])

  const redo = useCallback(() => {
    const current = projectRef.current
    const next = redoHistory(current)
    if (!next) return
    persist(next, true)

    if (
      selectedShotId &&
      !next.shots.some((shot) => shot.id === selectedShotId)
    ) {
      const target =
        findShotAtFrame(next.shots, currentFrame) ?? next.shots[0] ?? null
      setSelectedShotId(target?.id ?? null)
    }
  }, [persist, selectedShotId, currentFrame])

  const handleSplit = useCallback(() => {
    if (busy) return
    videoRef.current?.pause()
    const frame = frameFromVideo()
    const result = splitShotAtFrame(projectRef.current.shots, frame)
    if (!result.selectedId) {
      onNotice('播放头需要位于某个镜头内部才能分割。')
      return
    }
    applyShots(result.shots, { selectId: result.selectedId })
    onNotice(`已在 ${formatTimecode(frame, rate)} 分割镜头。`)
  }, [applyShots, busy, frameFromVideo, onNotice, rate])

  const handleMerge = useCallback(() => {
    if (busy) return
    const currentShots = projectRef.current.shots
    if (currentShots.length < 2) return

    let index = selectedShotIndex
    if (index < 0 && activeShot) {
      index = findShotIndex(currentShots, activeShot.id)
    }
    if (index < 0) {
      onNotice('先选择一个镜头再合并。')
      return
    }
    if (index >= currentShots.length - 1) {
      index = currentShots.length - 2
    }

    const result = mergeAdjacent(currentShots, index)
    if (!result.selectedId) return
    applyShots(result.shots, { selectId: result.selectedId })
    onNotice('已合并相邻镜头。')
  }, [activeShot, applyShots, busy, onNotice, selectedShotIndex])

  const handleTrimBoundary = useCallback(
    (leftIndex: number, frame: number) => {
      const currentShots = projectRef.current.shots
      const nextShots = trimBoundary(currentShots, leftIndex, frame)
      if (nextShots === currentShots) return
      applyShots(nextShots)
    },
    [applyShots],
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
          target.isContentEditable)
      ) {
        return
      }

      if (overlayOpen) return

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        redo()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void flushPending()
        return
      }

      if (event.code === 'Space') {
        event.preventDefault()
        togglePlay()
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        stepFrame(event.shiftKey ? -10 : -1)
        return
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        stepFrame(event.shiftKey ? 10 : 1)
        return
      }

      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const key = event.key.toLowerCase()
        if (key === 'j') {
          event.preventDefault()
          jumpShot(-1)
          return
        }
        if (key === 'k') {
          event.preventDefault()
          togglePlay()
          return
        }
        if (key === 'l') {
          event.preventDefault()
          jumpShot(1)
          return
        }
        if (key === 's' && !event.repeat) {
          event.preventDefault()
          handleSplit()
          return
        }
        if (key === 'm' && !event.repeat) {
          event.preventDefault()
          handleMerge()
          return
        }
      }

      if (event.key === 'Escape' && focusMode) {
        event.preventDefault()
        setFocusMode(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    focusMode,
    flushPending,
    handleMerge,
    handleSplit,
    overlayOpen,
    jumpShot,
    redo,
    stepFrame,
    togglePlay,
    undo,
  ])

  const handleAnalyze = async () => {
    if (!api || busy) return
    if (
      shots.length > 0 &&
      !window.confirm(
        '重新分析会覆盖现有切点。镜头笔记、代表帧和分镜墙卡片/连线会按时间重叠尽量迁移到新镜头；请先确认当前修改已保存。继续吗？',
      )
    ) {
      return
    }

    setBusy('正在分析影片切点…')
    try {
      const saved = await flushPending()
      if (!saved) {
        onNotice('当前修改未能保存，已取消重新分析。')
        return
      }

      const next = await api.analyzeShots(project.dir, threshold)
      pushHistory(projectRef.current)
      onSave(next, true)

      const first = next.shots[0]
      setSelectedShotId(first?.id ?? null)
      seekToFrame(first?.startFrame ?? 0)
      onNotice(
        `已生成 ${next.shots.length} 个镜头。接下来：逐个标注镜头并设置代表帧。`,
      )
    } catch (error) {
      onNotice(
        error instanceof Error ? error.message : '自动切镜失败。',
      )
    } finally {
      setBusy(null)
    }
  }

  const handleCapture = async () => {
    if (!api || busy) return
    videoRef.current?.pause()
    const frame = frameFromVideo()
    setBusy('正在截取当前帧…')
    try {
      const result = await api.captureFrame(
        project.dir,
        frameToSeekSeconds(frame, rate),
      )
      onNotice(`已保存当前帧：${result.path}`)
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '截帧失败。')
    } finally {
      setBusy(null)
    }
  }

  const openAiPanel = async () => {
    if (!selectedShot || busy) return
    const saved = await flushPending()
    if (!saved) {
      onNotice('当前修改未能保存，已取消 AI 分析。')
      return
    }
    setAiOpen(true)
  }

  const handleSetRepresentative = async () => {
    if (!api || busy || !selectedShot) return
    const video = videoRef.current
    video?.pause()
    const frame = secondsToFrame(video?.currentTime ?? 0, rate)
    if (
      frame < selectedShot.startFrame ||
      frame >= selectedShot.endFrame
    ) {
      onNotice('请先把播放头移到所选镜头内部，再设置代表帧。')
      return
    }

    setBusy('正在保存代表帧…')
    try {
      const saved = await flushPending()
      if (!saved) {
        onNotice('当前修改未能保存，已取消。')
        return
      }

      const next = await api.setRepresentativeFrame(
        project.dir,
        selectedShot.id,
        frame,
      )
      pushHistory(projectRef.current)
      onSave(next, true)
      onNotice(`已将 ${formatTimecode(frame, rate)} 设为代表帧。`)
    } catch (error) {
      onNotice(
        error instanceof Error ? error.message : '代表帧保存失败。',
      )
    } finally {
      setBusy(null)
    }
  }

  const handleExport = () => {
    if (shots.length === 0) {
      onNotice('还没有镜头可以导出。')
      return
    }
    setExportOpen(true)
  }

  const runExport = async () => {
    if (!api || busy) return
    setBusy('正在导出工程…')
    try {
      const saved = await flushPending()
      if (!saved) {
        onNotice('当前修改未能保存，已取消导出。')
        return
      }
      const result = await api.exportProject(project.dir, exportFormats)
      const files = [
        result.csvPath,
        result.pdfPath,
        result.pptxPath,
        result.xlsxPath,
        result.fcp7Path,
        result.fcpxmlPath,
      ].filter(Boolean)
      onNotice(`已导出 ${result.shots} 个镜头，共 ${files.length} 个文件。`)
      setExportOpen(false)
      onExported?.()
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '导出失败。')
    } finally {
      setBusy(null)
    }
  }

  const updateNote = (value: string) => {
    if (!selectedShot) return
    const current = projectRef.current
    const next: Project = {
      ...current,
      shots: current.shots.map((shot) =>
        shot.id === selectedShot.id ? { ...shot, note: value } : shot,
      ),
    }
    persist(next)
  }

  const updateSelectedShot = (
    patch: Partial<Shot>,
    immediate = false,
  ) => {
    if (!selectedShot) return
    const current = projectRef.current
    const next: Project = {
      ...current,
      shots: current.shots.map((shot) =>
        shot.id === selectedShot.id ? { ...shot, ...patch } : shot,
      ),
    }
    persist(next, immediate)
  }

  const handleBack = () => {
    onBack()
  }

  const shotThumbnail = (shot: Shot) => {
    if (shot.representativeFramePath) {
      return shot.representativeFramePath
    }
    if (project.media.filmstripPaths.length === 0) return null
    const index = clamp(
      Math.floor(
        (shot.representativeFrame / durationFrames) *
          project.media.filmstripPaths.length,
      ),
      0,
      project.media.filmstripPaths.length - 1,
    )
    return project.media.filmstripPaths[index]
  }

  const pulseTarget = useCallback(
    (target: 'inspector' | 'representative') => {
      setPulse(target)
      if (target === 'representative') {
        repButtonRef.current?.scrollIntoView({
          block: 'center',
          inline: 'nearest',
        })
      } else {
        inspectorRef.current?.scrollTo({ top: 0 })
      }
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current)
      }
      pulseTimerRef.current = window.setTimeout(() => setPulse(null), 2600)
    },
    [],
  )

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!intent || intent.nonce === handledIntentRef.current) return
    handledIntentRef.current = intent.nonce

    if (intent.type === 'analyze') {
      if (shots.length === 0) void handleAnalyze()
    } else if (intent.type === 'open-export') {
      if (shots.length > 0) setExportOpen(true)
      else onNotice('还没有镜头可以导出。')
    } else if (intent.type === 'focus-shot') {
      const index = shots.findIndex((shot) => shot.id === intent.shotId)
      const shot = index >= 0 ? shots[index] : shots[0]
      if (shot) {
        const label = String(shots.indexOf(shot) + 1).padStart(2, '0')
        setSelectedShotId(shot.id)
        if (intent.highlight === 'representative') {
          seekToFrame(shot.representativeFrame)
          onNotice(
            `已定位到镜头 #${label}：把播放头停在想要的画面，然后点「用当前帧作代表帧」。`,
          )
          pulseTarget('representative')
        } else {
          seekToFrame(shot.startFrame)
          pulseTarget('inspector')
        }
      }
    }
    onIntentHandled?.()
    // handleAnalyze 每次渲染都会重建，这里用 nonce 保证同一请求只处理一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent, shots, seekToFrame, onNotice, onIntentHandled, pulseTarget])

  return (
    <div className={`review-view${focusMode ? ' focus-mode' : ''}`}>
      <header className="workspace-header">
        <div className="workspace-left">
          <button
            type="button"
            className="back-button"
            onClick={handleBack}
          >
            <ArrowLeft size={13} weight="regular" />
            项目库
          </button>
          <div className="workspace-title">
            <span className="workspace-kicker">SHOT REVIEW / 01</span>
            <strong>{project.name}</strong>
            <span>
              {project.media.width}×{project.media.height} ·{' '}
              {project.media.fps.toFixed(2)} fps · {shots.length} 镜
              {project.media.proxyGenerated ? ' · 代理' : ''}
            </span>
          </div>
        </div>

        <div className="workspace-actions">
          <div className="action-group" data-tour="cut-tools">
            <button
              type="button"
              className="icon-action"
              onClick={undo}
              disabled={historyState.undo === 0}
              title="撤销 (Ctrl+Z)"
              aria-label="撤销"
            >
              <ArrowUUpLeft size={14} weight="regular" />
            </button>
            <button
              type="button"
              className="icon-action"
              onClick={redo}
              disabled={historyState.redo === 0}
              title="重做 (Ctrl+Shift+Z)"
              aria-label="重做"
            >
              <ArrowUUpRight size={14} weight="regular" />
            </button>
            <button
              type="button"
              className="secondary-button compact"
              onClick={handleSplit}
              disabled={Boolean(busy)}
              title="在播放头分割镜头 (S)"
            >
              <Scissors size={13} weight="regular" />
              分割
            </button>
            <button
              type="button"
              className="secondary-button compact"
              onClick={handleMerge}
              disabled={Boolean(busy) || shots.length < 2}
              title="与相邻镜头合并 (M)"
            >
              <ArrowsInLineHorizontal size={13} weight="regular" />
              合并
            </button>
          </div>

          <label className="threshold-field">
            <span>切点</span>
            <select
              value={threshold}
              onChange={(event) =>
                setThreshold(Number(event.target.value))
              }
            >
              <option value={0.2}>高</option>
              <option value={0.3}>标准</option>
              <option value={0.4}>低</option>
            </select>
          </label>
          <div className="action-group">
            <button
              type="button"
              className="secondary-button compact"
              onClick={handleAnalyze}
              disabled={Boolean(busy)}
              title="自动分析镜头切点"
            >
              <MagicWand size={13} weight="regular" />
              自动切镜
            </button>
            <button
              type="button"
              className="icon-action"
              onClick={handleCapture}
              disabled={Boolean(busy)}
              title="截取当前帧到工程 captures 目录"
              aria-label="截取当前帧"
            >
              <Camera size={14} weight="regular" />
            </button>
          </div>

          <div className="action-group action-group-end">
            <button
              type="button"
              className="primary-button compact"
              data-tour="export-button"
              onClick={handleExport}
              disabled={Boolean(busy) || shots.length === 0}
              title="导出镜头表、分镜文件与剪辑软件交换格式"
            >
              <Export size={13} weight="regular" />
              导出
            </button>
            <button
              type="button"
              className="icon-action"
              onClick={onOpenHelp}
              title="使用说明与快捷键"
              aria-label="帮助"
            >
              <Question size={14} weight="regular" />
            </button>
            <button
              type="button"
              className={`icon-action${focusMode ? ' is-active' : ''}`}
              onClick={() => setFocusMode((value) => !value)}
              title="全屏专注模式（Esc 退出）"
              aria-label={focusMode ? '退出专注模式' : '进入专注模式'}
            >
              <CornersOut size={14} weight="regular" />
            </button>
          </div>
        </div>
      </header>

      {project.originalMissing ? (
        <div className="media-warning" role="status">
          <span>原片文件已丢失，当前截帧和代表帧会退回使用代理。请重新定位原片以获得最佳画质。</span>
          <button type="button" onClick={onRelinkOriginal} disabled={Boolean(busy)}>
            重新定位原片
          </button>
        </div>
      ) : null}

      <div className="review-body">
        <aside className="shot-list" data-tour="shot-list">
          <div className="panel-heading">
            <strong>镜头列表</strong>
            <span>
              {query.trim()
                ? `${visibleShots.length}/${shots.length}`
                : `${shots.length} 个`}
            </span>
          </div>

          {shots.length > 0 ? (
            <div className="shot-search">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索笔记 / 景别 / 台词 / 标签"
                aria-label="搜索镜头"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  title="清除搜索"
                >
                  ×
                </button>
              ) : null}
            </div>
          ) : null}

          {shots.length === 0 ? (
            <div className="shot-empty">
              <span>还没有切点</span>
              <small>点击「自动切镜」从影片中识别镜头。</small>
            </div>
          ) : visibleShots.length === 0 ? (
            <div className="shot-empty">
              <span>没有匹配的镜头</span>
              <small>换个关键词，或清除搜索。</small>
            </div>
          ) : (
            <div className="shot-rows">
              {visibleShots.map(({ shot, index }) => {
                const thumbnail = shotThumbnail(shot)
                return (
                  <button
                    type="button"
                    key={shot.id}
                    className={`shot-row${
                      shot.id === selectedShotId ? ' selected' : ''
                    }${shot.id === activeShot?.id ? ' active' : ''}`}
                    onClick={() => selectShot(shot)}
                  >
                    <span className="shot-index">
                      {shotLabel(index)}
                    </span>
                    <span className="shot-thumb">
                      {thumbnail ? (
                        <img
                          src={mediaUrl(thumbnail)}
                          alt=""
                          draggable={false}
                        />
                      ) : null}
                    </span>
                    <span className="shot-meta">
                      <strong>
                        {formatTimecode(shot.startFrame, rate)}
                      </strong>
                      <small>
                        {shot.shotSize || shot.movement
                          ? [shot.shotSize, shot.movement]
                              .filter(Boolean)
                              .join(' · ')
                          : formatFrameCount(
                              shot.endFrame - shot.startFrame,
                            )}
                      </small>
                    </span>
                    {shot.note.trim() ? (
                      <span className="note-dot" title="有笔记" />
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}
        </aside>

        <section className="player-panel" data-tour="player">
          <div className="video-stage">
            <video
              ref={videoRef}
              src={mediaUrl(project.media.playbackPath)}
              preload="metadata"
              onClick={togglePlay}
              onPlay={() => setIsPlaying(true)}
              onPause={() => {
                setIsPlaying(false)
                syncFrameFromVideo()
              }}
              onTimeUpdate={syncFrameFromVideo}
              onSeeked={syncFrameFromVideo}
              onLoadedMetadata={() => {
                const first =
                  (focusShotId
                    ? shots.find((shot) => shot.id === focusShotId)
                    : null) ?? shots[0]
                if (videoRef.current && first) {
                  videoRef.current.currentTime = frameToSeekSeconds(
                    first.startFrame,
                    rate,
                  )
                  setCurrentFrame(first.startFrame)
                }
              }}
              onError={() =>
                onNotice('无法加载影片。请确认原片仍然存在。')
              }
            />
            {shots.length === 0 ? (
              <div className="player-hint">
                <strong>准备开始拉片</strong>
                <span>
                  点击右上角「自动切镜」，或直接播放影片查看。
                </span>
              </div>
            ) : null}
          </div>

          <div className="player-controls">
            <button
              type="button"
              className="control-button"
              onClick={() => jumpShot(-1)}
              title="上一个镜头"
            >
              ⇤
            </button>
            <button
              type="button"
              className="control-button"
              onClick={() => stepFrame(-1)}
              title="上一帧"
            >
              ◀
            </button>
            <button
              type="button"
              className="play-button"
              onClick={togglePlay}
              title="播放/暂停（空格）"
            >
              {isPlaying ? '❚❚' : '▶'}
            </button>
            <button
              type="button"
              className="control-button"
              onClick={() => stepFrame(1)}
              title="下一帧"
            >
              ▶
            </button>
            <button
              type="button"
              className="control-button"
              onClick={() => jumpShot(1)}
              title="下一个镜头"
            >
              ⇥
            </button>
            <span className="timecode">
              {formatTimecode(currentFrame, rate)} /{' '}
              {formatTimecode(durationFrames, rate)}
            </span>
            <span
              className="shortcut-hint"
              title="空格播放 · ←/→ 逐帧 · S 分割 · M 合并 · Ctrl+Z 撤销"
            >
              S 分割 · M 合并
            </span>
          </div>
        </section>

        <aside
          ref={inspectorRef}
          className={`inspector${pulse === 'inspector' ? ' pulse-panel' : ''}`}
          data-tour="inspector"
        >
          <div className="panel-heading">
            <strong>镜头信息</strong>
            <span>
              {selectedShot ? `#${selectedShotIndex + 1}` : '—'}
            </span>
          </div>

          {selectedShot ? (
            <>
              <dl className="inspector-grid">
                <dt>开始</dt>
                <dd>{formatTimecode(selectedShot.startFrame, rate)}</dd>
                <dt>结束</dt>
                <dd>{formatTimecode(selectedShot.endFrame, rate)}</dd>
                <dt>时长</dt>
                <dd>
                  {formatFrameCount(
                    selectedShot.endFrame - selectedShot.startFrame,
                  )}
                </dd>
                <dt>代表帧</dt>
                <dd>
                  {formatTimecode(selectedShot.representativeFrame, rate)}
                </dd>
                <dt>帧号</dt>
                <dd>
                  {selectedShot.startFrame}–
                  {selectedShot.endFrame}
                </dd>
              </dl>

              {selectedShot.representativeFramePath ? (
                <div className="rep-preview">
                  <img
                    key={selectedShot.representativeFramePath}
                    src={mediaUrl(selectedShot.representativeFramePath)}
                    alt="代表帧"
                  />
                </div>
              ) : null}

              <div className="meta-grid">
                <label className="meta-field">
                  <span>景别</span>
                  <select
                    value={selectedShot.shotSize}
                    onChange={(event) =>
                      updateSelectedShot(
                        { shotSize: event.target.value },
                        true,
                      )
                    }
                  >
                    <option value="">未标</option>
                    {SHOT_SIZES.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="meta-field">
                  <span>运镜</span>
                  <select
                    value={selectedShot.movement}
                    onChange={(event) =>
                      updateSelectedShot(
                        { movement: event.target.value },
                        true,
                      )
                    }
                  >
                    <option value="">未标</option>
                    {MOVEMENTS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="meta-field wide">
                  <span>台词 / 字幕</span>
                  <textarea
                    rows={2}
                    value={selectedShot.dialogue}
                    onChange={(event) =>
                      updateSelectedShot({
                        dialogue: event.target.value,
                      })
                    }
                    onBlur={() => void flushPending()}
                    placeholder="输入台词、字幕或旁白…"
                  />
                </label>
                <label className="meta-field wide">
                  <span>标签</span>
                  <input
                    value={selectedShot.tags}
                    onChange={(event) =>
                      updateSelectedShot({ tags: event.target.value })
                    }
                    onBlur={() => void flushPending()}
                    placeholder="空镜, 转场, 关键道具"
                  />
                </label>
              </div>

              <label className="note-field">
                <span>镜头笔记</span>
                <textarea
                  value={selectedShot.note}
                  onChange={(event) => updateNote(event.target.value)}
                  onBlur={() => void flushPending()}
                  placeholder="记录情绪、构图、道具、剪辑点…"
                  rows={5}
                />
              </label>

              <div className="inspector-actions">
                <button
                  type="button"
                  className="ai-button"
                  onClick={() => void openAiPanel()}
                  disabled={!selectedShot.representativeFramePath}
                  title="用本机视觉模型辅助标注当前镜头"
                >
                  AI 分析
                </button>
                <button
                  type="button"
                  onClick={() =>
                    seekToFrame(selectedShot.representativeFrame)
                  }
                >
                  跳到代表帧
                </button>
                <button
                  type="button"
                  onClick={() => seekToFrame(selectedShot.startFrame)}
                >
                  跳到镜头开头
                </button>
                <button
                  type="button"
                  ref={repButtonRef}
                  data-tour="rep-button"
                  className={`wide${
                    pulse === 'representative' ? ' pulse-ring' : ''
                  }`}
                  onClick={handleSetRepresentative}
                  disabled={Boolean(busy)}
                  title="把播放头当前帧截取为该镜头的代表帧"
                >
                  用当前帧作代表帧
                </button>
              </div>
            </>
          ) : (
            <p className="muted-copy">选择一个镜头查看信息与笔记。</p>
          )}

          <div className="project-facts">
            <div>
              <span>分辨率</span>
              <strong>
                {project.media.width}×{project.media.height}
              </strong>
            </div>
            <div>
              <span>编码</span>
              <strong>{project.media.videoCodec || '—'}</strong>
            </div>
            <div>
              <span>音频</span>
              <strong>
                {project.media.hasAudio
                  ? project.media.audioCodec || '有'
                  : '无'}
              </strong>
            </div>
            <div>
              <span>播放源</span>
              <strong>
                {project.media.proxyGenerated ? '代理' : '原片'}
              </strong>
            </div>
          </div>
        </aside>
      </div>

      <Timeline
        key={project.id}
        shots={shots}
        durationFrames={durationFrames}
        rate={rate}
        currentFrame={currentFrame}
        selectedShotId={selectedShotId}
        activeShotId={activeShot?.id ?? null}
        filmstripPaths={project.media.filmstripPaths}
        waveformPath={project.media.waveformPath}
        onSeekFrame={seekToFrame}
        onSelectShot={selectShot}
        onTrimBoundary={handleTrimBoundary}
      />

      {focusMode ? (
        <div className="focus-controls">
          <button type="button" onClick={() => jumpShot(-1)}>
            上一镜
          </button>
          <button type="button" onClick={togglePlay}>
            {isPlaying ? '暂停' : '播放'}
          </button>
          <button type="button" onClick={() => jumpShot(1)}>
            下一镜
          </button>
          <span>{formatTimecode(currentFrame, rate)}</span>
          <button type="button" onClick={() => setFocusMode(false)}>
            退出专注 (Esc)
          </button>
        </div>
      ) : null}

      {exportOpen ? (
        <ExportDialog
          formats={exportFormats}
          busy={Boolean(busy)}
          onChange={setExportFormats}
          onClose={() => setExportOpen(false)}
          onExport={() => void runExport()}
        />
      ) : null}

      {aiOpen && selectedShot ? (
        <AiDialog
          project={project}
          shot={selectedShot}
          shotIndex={selectedShotIndex}
          onClose={() => setAiOpen(false)}
          onApply={(patch) => updateSelectedShot(patch, true)}
          onNotice={onNotice}
          onOpenSettings={() => {
            setAiOpen(false)
            onOpenSettings()
          }}
        />
      ) : null}

      {busy ? (
        <div className="busy-overlay">
          <div className="spinner" />
          <strong>{busy}</strong>
          <span>长片可能需要几分钟，请保持应用打开。</span>
        </div>
      ) : null}
    </div>
  )
}
