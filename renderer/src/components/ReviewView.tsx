import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { mediaUrl } from '../media'
import type { Project, Shot } from '../types'

type ReviewViewProps = {
  project: Project
  onChange: (project: Project) => void
  onBack: () => void
  onNotice: (message: string) => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Number(seconds) || 0)
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const wholeSeconds = Math.floor(safe % 60)
  const centiseconds = Math.floor((safe % 1) * 100)
  const base = `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(
    centiseconds,
  ).padStart(2, '0')}`
  return hours > 0 ? `${String(hours).padStart(2, '0')}:${base}` : base
}

function shotLabel(index: number): string {
  return String(index + 1).padStart(2, '0')
}

export default function ReviewView({
  project,
  onChange,
  onBack,
  onNotice,
}: ReviewViewProps) {
  const api = window.cineboardApi
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const timelineRef = useRef<HTMLDivElement | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const scrubbingRef = useRef(false)

  const duration = Math.max(0.01, Number(project.media.duration) || 0)
  const fps = Math.max(1, Number(project.media.fps) || 24)
  const shots = project.shots
  const filmstrip = project.media.filmstripPaths

  const [currentTime, setCurrentTime] = useState(shots[0]?.start ?? 0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [selectedShotId, setSelectedShotId] = useState<string | null>(shots[0]?.id ?? null)
  const [threshold, setThreshold] = useState(0.3)
  const [busy, setBusy] = useState<string | null>(null)
  const [focusMode, setFocusMode] = useState(false)
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved')

  const selectedShot = useMemo(
    () => shots.find((shot) => shot.id === selectedShotId) ?? null,
    [shots, selectedShotId],
  )
  const selectedShotIndex = useMemo(
    () => shots.findIndex((shot) => shot.id === selectedShotId),
    [shots, selectedShotId],
  )
  const activeShot = useMemo(
    () => shots.find((shot) => currentTime >= shot.start && currentTime < shot.end) ?? null,
    [shots, currentTime],
  )

  const persist = useCallback(
    (next: Project, immediate = false) => {
      onChange(next)
      setSaveState('dirty')
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }

      const runSave = async () => {
        if (!api) return
        setSaveState('saving')
        try {
          await api.saveProject(next)
          setSaveState('saved')
        } catch (error) {
          setSaveState('dirty')
          onNotice(error instanceof Error ? error.message : '工程保存失败。')
        }
      }

      if (immediate) {
        void runSave()
        return
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        void runSave()
      }, 650)
    },
    [api, onChange, onNotice],
  )

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
    }
  }, [])

  useEffect(() => {
    setSelectedShotId(shots[0]?.id ?? null)
    setCurrentTime(shots[0]?.start ?? 0)
    if (videoRef.current && shots[0]) {
      videoRef.current.currentTime = shots[0].start
    }
    // 只在切换工程时重置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id])

  const seek = useCallback(
    (time: number) => {
      const nextTime = clamp(time, 0, Math.max(0, duration - 0.02))
      if (videoRef.current) videoRef.current.currentTime = nextTime
      setCurrentTime(nextTime)
    },
    [duration],
  )

  const selectShot = useCallback(
    (shot: Shot, seekToStart = true) => {
      setSelectedShotId(shot.id)
      if (seekToStart) seek(shot.start)
    },
    [seek],
  )

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      video.play().catch(() => onNotice('无法播放当前影片。'))
    } else {
      video.pause()
    }
  }, [onNotice])

  const stepFrame = useCallback(
    (direction: number) => {
      const video = videoRef.current
      if (!video) return
      video.pause()
      seek(video.currentTime + direction / fps)
    },
    [fps, seek],
  )

  const jumpShot = useCallback(
    (direction: number) => {
      if (shots.length === 0) return
      const index = activeShot
        ? shots.findIndex((shot) => shot.id === activeShot.id)
        : selectedShotIndex
      const nextIndex = clamp(index + direction, 0, shots.length - 1)
      const target = shots[nextIndex]
      if (target) selectShot(target)
    },
    [activeShot, selectedShotIndex, selectShot, shots],
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return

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
      if (event.key === 'j' || event.key === 'J') {
        event.preventDefault()
        jumpShot(-1)
        return
      }
      if (event.key === 'k' || event.key === 'K') {
        event.preventDefault()
        togglePlay()
        return
      }
      if (event.key === 'l' || event.key === 'L') {
        event.preventDefault()
        jumpShot(1)
        return
      }
      if (event.key === 'Escape' && focusMode) {
        event.preventDefault()
        setFocusMode(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [focusMode, jumpShot, stepFrame, togglePlay])

  const handleAnalyze = async () => {
    if (!api || busy) return
    if (
      shots.length > 0 &&
      !window.confirm('重新分析会覆盖现有切点（已有笔记会尽量按时间保留）。继续吗？')
    ) {
      return
    }
    setBusy('正在分析影片切点…')
    try {
      const next = await api.analyzeShots(project.dir, threshold)
      onChange(next)
      setSelectedShotId(next.shots[0]?.id ?? null)
      setCurrentTime(next.shots[0]?.start ?? 0)
      if (videoRef.current) videoRef.current.currentTime = next.shots[0]?.start ?? 0
      onNotice(`已生成 ${next.shots.length} 个镜头。`)
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '自动切镜失败。')
    } finally {
      setBusy(null)
    }
  }

  const handleCapture = async () => {
    if (!api || busy) return
    setBusy('正在截取当前帧…')
    try {
      const result = await api.captureFrame(project.dir, currentTime)
      onNotice(`已保存原始帧：${result.path}`)
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '截帧失败。')
    } finally {
      setBusy(null)
    }
  }

  const updateNote = (value: string) => {
    if (!selectedShot) return
    const next: Project = {
      ...project,
      shots: project.shots.map((shot) =>
        shot.id === selectedShot.id ? { ...shot, note: value } : shot,
      ),
    }
    persist(next)
  }

  const seekFromClientX = (clientX: number) => {
    const element = timelineRef.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1)
    seek(ratio * duration)
  }

  const handleTimelinePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    scrubbingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    seekFromClientX(event.clientX)
  }

  const handleTimelinePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return
    seekFromClientX(event.clientX)
  }

  const handleTimelinePointerUp = () => {
    scrubbingRef.current = false
  }

  const shotThumbnail = (shot: Shot) => {
    if (filmstrip.length === 0) return null
    const index = clamp(
      Math.floor((shot.start / duration) * filmstrip.length),
      0,
      filmstrip.length - 1,
    )
    return filmstrip[index]
  }

  return (
    <div className={`review-view${focusMode ? ' focus-mode' : ''}`}>
      <header className="workspace-header">
        <div className="workspace-left">
          <button type="button" className="back-button" onClick={onBack}>
            ← 主页
          </button>
          <div className="workspace-title">
            <strong>{project.name}</strong>
            <span>
              {project.media.width}×{project.media.height} · {project.media.fps.toFixed(2)} fps ·{' '}
              {shots.length} 镜
              {project.media.proxyGenerated ? ' · 代理' : ''}
            </span>
          </div>
        </div>

        <div className="workspace-actions">
          <span className={`save-indicator ${saveState}`}>
            {saveState === 'saving' ? '保存中…' : saveState === 'dirty' ? '未保存' : '已保存'}
          </span>
          <label className="threshold-field">
            <span>切点灵敏度</span>
            <select
              value={threshold}
              onChange={(event) => setThreshold(Number(event.target.value))}
            >
              <option value={0.2}>高（更多切点）</option>
              <option value={0.3}>标准</option>
              <option value={0.4}>低（更少切点）</option>
            </select>
          </label>
          <button type="button" className="secondary-button compact" onClick={handleAnalyze} disabled={Boolean(busy)} title="自动分析镜头切点">
            自动切镜
          </button>
          <button type="button" className="secondary-button compact" onClick={handleCapture} disabled={Boolean(busy)} title="截取当前帧到工程 captures 目录">
            截帧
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
            <span>{shots.length} 个</span>
          </div>

          {shots.length === 0 ? (
            <div className="shot-empty">
              <span>还没有切点</span>
              <small>点击「自动切镜」从影片中识别镜头。</small>
            </div>
          ) : (
            <div className="shot-rows">
              {shots.map((shot, index) => {
                const thumbnail = shotThumbnail(shot)
                return (
                  <button
                    type="button"
                    key={shot.id}
                    className={`shot-row${shot.id === selectedShotId ? ' selected' : ''}${
                      shot.id === activeShot?.id ? ' active' : ''
                    }`}
                    onClick={() => selectShot(shot)}
                  >
                    <span className="shot-index">{shotLabel(index)}</span>
                    <span className="shot-thumb">
                      {thumbnail ? <img src={mediaUrl(thumbnail)} alt="" draggable={false} /> : null}
                    </span>
                    <span className="shot-meta">
                      <strong>{formatTime(shot.start)}</strong>
                      <small>{formatTime(shot.end - shot.start)}</small>
                    </span>
                    {shot.note.trim() ? <span className="note-dot" title="有笔记" /> : null}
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
              onPause={() => setIsPlaying(false)}
              onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
              onLoadedMetadata={() => {
                if (videoRef.current && shots[0]) {
                  videoRef.current.currentTime = shots[0].start
                  setCurrentTime(shots[0].start)
                }
              }}
              onError={() => onNotice('无法加载影片。请确认原片仍然存在。')}
            />
            {shots.length === 0 ? (
              <div className="player-hint">
                <strong>准备开始拉片</strong>
                <span>点击右上角「自动切镜」，或直接播放影片查看。</span>
              </div>
            ) : null}
          </div>

          <div className="player-controls">
            <button type="button" className="control-button" onClick={() => jumpShot(-1)} title="上一个镜头">
              ⇤
            </button>
            <button type="button" className="control-button" onClick={() => stepFrame(-1)} title="上一帧">
              ◀
            </button>
            <button type="button" className="play-button" onClick={togglePlay} title="播放/暂停（空格）">
              {isPlaying ? '❚❚' : '▶'}
            </button>
            <button type="button" className="control-button" onClick={() => stepFrame(1)} title="下一帧">
              ▶
            </button>
            <button type="button" className="control-button" onClick={() => jumpShot(1)} title="下一个镜头">
              ⇥
            </button>
            <span className="timecode">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
            <span className="shortcut-hint">空格播放 · ←/→ 逐帧 · J/K/L 镜头</span>
          </div>
        </section>

        <aside className="inspector">
          <div className="panel-heading">
            <strong>镜头信息</strong>
            <span>{selectedShot ? `#${selectedShotIndex + 1}` : '—'}</span>
          </div>

          {selectedShot ? (
            <>
              <dl className="inspector-grid">
                <dt>开始</dt>
                <dd>{formatTime(selectedShot.start)}</dd>
                <dt>结束</dt>
                <dd>{formatTime(selectedShot.end)}</dd>
                <dt>时长</dt>
                <dd>{formatTime(selectedShot.end - selectedShot.start)}</dd>
                <dt>代表帧</dt>
                <dd>{formatTime(selectedShot.representativeTime)}</dd>
              </dl>

              <label className="note-field">
                <span>镜头笔记</span>
                <textarea
                  value={selectedShot.note}
                  onChange={(event) => updateNote(event.target.value)}
                  placeholder="记录景别、运镜、台词、情绪或剪辑点…"
                  rows={6}
                />
              </label>

              <div className="inspector-actions">
                <button type="button" onClick={() => seek(selectedShot.representativeTime)}>
                  跳到代表帧
                </button>
                <button type="button" onClick={() => seek(selectedShot.start)}>
                  跳到镜头开头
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
              <strong>{project.media.hasAudio ? '有' : '无'}</strong>
            </div>
            <div>
              <span>播放源</span>
              <strong>{project.media.proxyGenerated ? '代理' : '原片'}</strong>
            </div>
          </div>
        </aside>
      </div>

      <div className="review-timeline">
        <div
          className="timeline-surface"
          ref={timelineRef}
          onPointerDown={handleTimelinePointerDown}
          onPointerMove={handleTimelinePointerMove}
          onPointerUp={handleTimelinePointerUp}
          onPointerCancel={handleTimelinePointerUp}
        >
          <div className="timeline-filmstrip">
            {filmstrip.length > 0 ? (
              filmstrip.map((framePath) => (
                <img
                  key={framePath}
                  src={mediaUrl(framePath)}
                  alt=""
                  draggable={false}
                  style={{ width: `${100 / filmstrip.length}%` }}
                />
              ))
            ) : (
              <div className="filmstrip-empty">影片缩略图生成中…</div>
            )}
          </div>

          {project.media.waveformPath ? (
            <img
              className="timeline-waveform"
              src={mediaUrl(project.media.waveformPath)}
              alt=""
              draggable={false}
            />
          ) : null}

          <div className="shot-blocks">
            {shots.map((shot, index) => (
              <button
                type="button"
                key={shot.id}
                className={`shot-block${shot.id === selectedShotId ? ' selected' : ''}${
                  shot.id === activeShot?.id ? ' active' : ''
                }`}
                style={{
                  left: `${(shot.start / duration) * 100}%`,
                  width: `${((shot.end - shot.start) / duration) * 100}%`,
                }}
                title={`${shotLabel(index)} · ${formatTime(shot.start)}`}
                onClick={(event) => {
                  event.stopPropagation()
                  selectShot(shot)
                }}
              />
            ))}
          </div>

          {shots.map((shot) => (
            <span
              key={`cut-${shot.id}`}
              className="cut-line"
              style={{ left: `${(shot.start / duration) * 100}%` }}
            />
          ))}

          <div
            className="playhead"
            style={{ left: `${(currentTime / duration) * 100}%` }}
          />
        </div>

        <div className="timeline-ruler">
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
            <span
              key={ratio}
              style={{
                left: `${ratio * 100}%`,
                transform:
                  ratio === 0
                    ? 'none'
                    : ratio === 1
                      ? 'translateX(-100%)'
                      : 'translateX(-50%)',
              }}
            >
              {formatTime(duration * ratio)}
            </span>
          ))}
        </div>
      </div>

      {focusMode ? (
        <div className="focus-controls">
          <button type="button" onClick={() => jumpShot(-1)}>上一镜</button>
          <button type="button" onClick={togglePlay}>{isPlaying ? '暂停' : '播放'}</button>
          <button type="button" onClick={() => jumpShot(1)}>下一镜</button>
          <span>{formatTime(currentTime)}</span>
          <button type="button" onClick={() => setFocusMode(false)}>退出专注 (Esc)</button>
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
