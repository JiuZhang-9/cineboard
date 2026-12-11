import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import type { Project, Shot } from '../types'

type ReviewViewProps = {
  project: Project
  focusShotId?: string | null
  onOpenBoard: () => void
  onChange: (project: Project) => void
  onBack: () => void
  onNotice: (message: string) => void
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
  onOpenBoard,
  onChange,
  onBack,
  onNotice,
}: ReviewViewProps) {
  const api = window.cineboardApi
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const pendingProjectRef = useRef<Project | null>(null)
  const saveSeqRef = useRef(0)
  const projectRef = useRef(project)
  const undoRef = useRef<Shot[][]>([])
  const redoRef = useRef<Shot[][]>([])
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
  const [helpOpen, setHelpOpen] = useState(false)
  const [saveState, setSaveState] = useState<
    'saved' | 'saving' | 'dirty'
  >('saved')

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
    return () => {
      mountedRef.current = false
    }
  }, [])

  const bumpHistory = useCallback(() => {
    setHistoryState({
      undo: undoRef.current.length,
      redo: redoRef.current.length,
    })
  }, [])

  const savePending = useCallback(async (): Promise<boolean> => {
    const target = pendingProjectRef.current
    if (!target || !api) return true

    const sequence = ++saveSeqRef.current
    if (mountedRef.current) setSaveState('saving')

    try {
      await api.saveProject(target)
      if (!mountedRef.current) return true
      if (sequence !== saveSeqRef.current) return true

      if (pendingProjectRef.current === target) {
        pendingProjectRef.current = null
        setSaveState('saved')
      } else {
        setSaveState('dirty')
      }
      return true
    } catch (error) {
      if (mountedRef.current && sequence === saveSeqRef.current) {
        setSaveState('dirty')
        onNotice(
          error instanceof Error ? error.message : '工程保存失败。',
        )
      }
      return false
    }
  }, [api, onNotice])

  const persist = useCallback(
    (next: Project, immediate = false) => {
      onChange(next)
      pendingProjectRef.current = next
      setSaveState('dirty')

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }

      if (immediate) {
        void savePending()
        return
      }

      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        void savePending()
      }, SAVE_DELAY_MS)
    },
    [onChange, savePending],
  )

  const flushPending = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    return savePending()
  }, [savePending])

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
      const pending = pendingProjectRef.current
      if (pending && api) {
        void api.saveProject(pending)
        pendingProjectRef.current = null
      }
    }
  }, [api])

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

  useEffect(() => {
    undoRef.current = []
    redoRef.current = []
    bumpHistory()
    setSaveState('saved')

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
        undoRef.current.push(current.shots)
        if (undoRef.current.length > 80) undoRef.current.shift()
        redoRef.current = []
      }

      persist(
        { ...current, shots: nextShots },
        options.immediate !== false,
      )
      if (options.selectId !== undefined) {
        setSelectedShotId(options.selectId)
      }
      bumpHistory()
    },
    [persist, bumpHistory],
  )

  const undo = useCallback(() => {
    const previous = undoRef.current.pop()
    if (!previous) return

    const current = projectRef.current
    redoRef.current.push(current.shots)
    persist({ ...current, shots: previous }, true)

    if (
      selectedShotId &&
      !previous.some((shot) => shot.id === selectedShotId)
    ) {
      const target =
        findShotAtFrame(previous, currentFrame) ?? previous[0] ?? null
      setSelectedShotId(target?.id ?? null)
    }
    bumpHistory()
  }, [persist, bumpHistory, selectedShotId, currentFrame])

  const redo = useCallback(() => {
    const nextShots = redoRef.current.pop()
    if (!nextShots) return

    const current = projectRef.current
    undoRef.current.push(current.shots)
    persist({ ...current, shots: nextShots }, true)

    if (
      selectedShotId &&
      !nextShots.some((shot) => shot.id === selectedShotId)
    ) {
      const target =
        findShotAtFrame(nextShots, currentFrame) ?? nextShots[0] ?? null
      setSelectedShotId(target?.id ?? null)
    }
    bumpHistory()
  }, [persist, bumpHistory, selectedShotId, currentFrame])

  const handleSplit = useCallback(() => {
    if (busy) return
    const result = splitShotAtFrame(projectRef.current.shots, currentFrame)
    if (!result.selectedId) {
      onNotice('播放头需要位于某个镜头内部才能分割。')
      return
    }
    applyShots(result.shots, { selectId: result.selectedId })
    onNotice(`已在 ${formatTimecode(currentFrame, rate)} 分割镜头。`)
  }, [applyShots, busy, currentFrame, onNotice, rate])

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

      if (helpOpen) {
        if (event.key === 'Escape') {
          event.preventDefault()
          setHelpOpen(false)
        }
        return
      }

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
    helpOpen,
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
        '重新分析会覆盖现有切点（手动修改、笔记与代表帧会按起始帧/重叠尽量保留）。继续吗？',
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
      undoRef.current = []
      redoRef.current = []
      bumpHistory()
      onChange(next)
      setSaveState('saved')
      pendingProjectRef.current = null

      const first = next.shots[0]
      setSelectedShotId(first?.id ?? null)
      seekToFrame(first?.startFrame ?? 0)
      onNotice(`已生成 ${next.shots.length} 个镜头。`)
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
    setBusy('正在截取当前帧…')
    try {
      const result = await api.captureFrame(
        project.dir,
        frameToSeekSeconds(currentFrame, rate),
      )
      onNotice(`已保存当前帧：${result.path}`)
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '截帧失败。')
    } finally {
      setBusy(null)
    }
  }

  const handleSetRepresentative = async () => {
    if (!api || busy || !selectedShot) return
    const frame =
      currentFrame >= selectedShot.startFrame &&
      currentFrame < selectedShot.endFrame
        ? currentFrame
        : selectedShot.representativeFrame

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
      undoRef.current.push(projectRef.current.shots)
      if (undoRef.current.length > 80) undoRef.current.shift()
      redoRef.current = []
      bumpHistory()
      onChange(next)
      setSaveState('saved')
      pendingProjectRef.current = null
      onNotice(`已将 ${formatTimecode(frame, rate)} 设为代表帧。`)
    } catch (error) {
      onNotice(
        error instanceof Error ? error.message : '代表帧保存失败。',
      )
    } finally {
      setBusy(null)
    }
  }

  const handleExport = async () => {
    if (!api || busy) return
    if (shots.length === 0) {
      onNotice('还没有镜头可以导出。')
      return
    }

    setBusy('正在导出镜头表与分镜 PDF…')
    try {
      const saved = await flushPending()
      if (!saved) {
        onNotice('当前修改未能保存，已取消导出。')
        return
      }
      const result = await api.exportProject(project.dir)
      onNotice(
        `已导出 ${result.shots} 个镜头：镜头表 + 分镜 PDF。`,
      )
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
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const pending = pendingProjectRef.current
    pendingProjectRef.current = null
    if (pending && api) void api.saveProject(pending)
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

  return (
    <div className={`review-view${focusMode ? ' focus-mode' : ''}`}>
      <header className="workspace-header">
        <div className="workspace-left">
          <button
            type="button"
            className="back-button"
            onClick={handleBack}
          >
            ← 主页
          </button>
          <div className="workspace-title">
            <strong>{project.name}</strong>
            <span>
              {project.media.width}×{project.media.height} ·{' '}
              {project.media.fps.toFixed(2)} fps · {shots.length} 镜
              {project.media.proxyGenerated ? ' · 代理' : ''}
            </span>
          </div>
        </div>

        <div className="workspace-actions">
          <span className={`save-indicator ${saveState}`}>
            {saveState === 'saving'
              ? '保存中…'
              : saveState === 'dirty'
                ? '未保存'
                : '已保存'}
          </span>

          <div className="edit-actions">
            <button
              type="button"
              className="icon-action"
              onClick={undo}
              disabled={historyState.undo === 0}
              title="撤销 (Ctrl+Z)"
            >
              ↶
            </button>
            <button
              type="button"
              className="icon-action"
              onClick={redo}
              disabled={historyState.redo === 0}
              title="重做 (Ctrl+Shift+Z)"
            >
              ↷
            </button>
            <button
              type="button"
              className="secondary-button compact"
              onClick={handleSplit}
              disabled={Boolean(busy)}
              title="在播放头分割镜头 (S)"
            >
              分割
            </button>
            <button
              type="button"
              className="secondary-button compact"
              onClick={handleMerge}
              disabled={Boolean(busy) || shots.length < 2}
              title="与相邻镜头合并 (M)"
            >
              合并
            </button>
          </div>

          <label className="threshold-field">
            <span>切点灵敏度</span>
            <select
              value={threshold}
              onChange={(event) =>
                setThreshold(Number(event.target.value))
              }
            >
              <option value={0.2}>高（更多切点）</option>
              <option value={0.3}>标准</option>
              <option value={0.4}>低（更少切点）</option>
            </select>
          </label>
          <button
            type="button"
            className="secondary-button compact"
            onClick={handleAnalyze}
            disabled={Boolean(busy)}
            title="自动分析镜头切点"
          >
            自动切镜
          </button>
          <button
            type="button"
            className="secondary-button compact"
            onClick={handleCapture}
            disabled={Boolean(busy)}
            title="截取当前帧到工程 captures 目录"
          >
            截帧
          </button>
          <button
            type="button"
            className="secondary-button compact"
            onClick={onOpenBoard}
            title="打开分镜墙"
          >
            分镜墙
          </button>
          <button
            type="button"
            className="secondary-button compact"
            onClick={handleExport}
            disabled={Boolean(busy) || shots.length === 0}
            title="导出镜头表 CSV 与分镜 PDF"
          >
            导出
          </button>
          <button
            type="button"
            className="secondary-button compact"
            onClick={() => setHelpOpen(true)}
            title="使用说明与快捷键"
          >
            帮助
          </button>
          <button
            type="button"
            className="secondary-button compact"
            onClick={() => setFocusMode((value) => !value)}
            title="全屏专注模式（Esc 退出）"
          >
            {focusMode ? '退出' : '专注'}
          </button>
        </div>
      </header>

      <div className="review-body">
        <aside className="shot-list">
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

        <section className="player-panel">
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
            <span className="shortcut-hint">
              空格播放 · ←/→ 逐帧 · S 分割 · M 合并 · Ctrl+Z 撤销
            </span>
          </div>
        </section>

        <aside className="inspector">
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
                  className="wide"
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

      {helpOpen ? (
        <div
          className="help-overlay"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="help-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="help-head">
              <h2>怎么用 CineBoard</h2>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                title="关闭"
              >
                ×
              </button>
            </div>

            <ol className="help-steps">
              <li>
                没有素材？回主页点「载入示例」，会生成 30 秒六镜头示例，
                并自动完成切镜与代表帧。
              </li>
              <li>空格播放，←/→ 逐帧，Shift 一次 10 帧，J/K/L 跳镜头。</li>
              <li>
                播放头停在镜头内部按 S 分割；选中镜头按 M 与相邻合并；
                时间线上拖动切点微调；Ctrl+Z 撤销。
              </li>
              <li>
                选中镜头，标景别/运镜，填台词和标签；把播放头移到想要的
                画面后点「用当前帧作代表帧」。
              </li>
              <li>
                点「分镜墙」：拖动卡片、滚轮缩放、拖动空白平移；用
                「新建场景组」「连线」「批注」整理，双击卡片回到对应镜头。
              </li>
              <li>
                点「导出」生成镜头表 CSV 与分镜 PDF，完成后可直接打开
                导出文件夹。
              </li>
            </ol>

            <h3>快捷键</h3>
            <div className="help-keys">
              <span><kbd>空格</kbd>播放 / 暂停</span>
              <span><kbd>←</kbd><kbd>→</kbd>逐帧</span>
              <span><kbd>Shift</kbd>+<kbd>←</kbd>/<kbd>→</kbd>10 帧</span>
              <span><kbd>J</kbd>/<kbd>K</kbd>/<kbd>L</kbd>上/播放/下一镜</span>
              <span><kbd>S</kbd>分割</span>
              <span><kbd>M</kbd>合并</span>
              <span><kbd>Ctrl</kbd>+<kbd>Z</kbd>撤销</span>
              <span><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>重做</span>
              <span><kbd>Ctrl</kbd>+<kbd>S</kbd>立即保存</span>
              <span><kbd>Delete</kbd>删除分镜墙选中项</span>
              <span><kbd>Esc</kbd>退出专注 / 关闭帮助</span>
            </div>

            <button
              type="button"
              className="primary-button"
              onClick={() => setHelpOpen(false)}
            >
              开始拉片
            </button>
          </div>
        </div>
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
