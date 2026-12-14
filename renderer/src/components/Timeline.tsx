import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { mediaUrl } from '../media'
import { clamp, trimBoundary } from '../shot-ops'
import { formatTimecode, type FrameRate } from '../timecode'
import type { Shot } from '../types'

type TimelineProps = {
  shots: Shot[]
  durationFrames: number
  rate: FrameRate
  currentFrame: number
  selectedShotId: string | null
  activeShotId: string | null
  filmstripPaths: string[]
  waveformPath: string | null
  onSeekFrame: (frame: number) => void
  onSelectShot: (shot: Shot) => void
  onTrimBoundary: (leftIndex: number, frame: number) => void
}

const MIN_ZOOM = 1
const MAX_ZOOM = 20

export default function Timeline({
  shots,
  durationFrames,
  rate,
  currentFrame,
  selectedShotId,
  activeShotId,
  filmstripPaths,
  waveformPath,
  onSeekFrame,
  onSelectShot,
  onTrimBoundary,
}: TimelineProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const scrubbingRef = useRef(false)
  const dragRef = useRef<{ index: number; frame: number } | null>(null)
  const previousZoomRef = useRef(1)

  const [zoom, setZoom] = useState(1)
  const [drag, setDrag] = useState<{ index: number; frame: number } | null>(
    null,
  )

  const safeDuration = Math.max(1, durationFrames)
  const displayShots = useMemo(
    () =>
      drag ? trimBoundary(shots, drag.index, drag.frame) : shots,
    [shots, drag],
  )

  const percent = useCallback(
    (frame: number) => (clamp(frame, 0, safeDuration) / safeDuration) * 100,
    [safeDuration],
  )

  const frameFromClientX = useCallback(
    (clientX: number) => {
      const element = surfaceRef.current
      if (!element) return 0
      const rect = element.getBoundingClientRect()
      if (rect.width <= 0) return 0
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1)
      return Math.round(ratio * durationFrames)
    },
    [durationFrames],
  )

  useLayoutEffect(() => {
    if (previousZoomRef.current === zoom) return
    previousZoomRef.current = zoom

    const element = scrollRef.current
    if (!element) return
    const maxScroll = Math.max(0, element.scrollWidth - element.clientWidth)
    const ratio = currentFrame / safeDuration
    element.scrollLeft = Math.min(
      maxScroll,
      Math.max(0, ratio * element.scrollWidth - element.clientWidth / 2),
    )
  }, [zoom, currentFrame, safeDuration])

  const handleSurfacePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0) return
    scrubbingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    onSeekFrame(frameFromClientX(event.clientX))
  }

  const handleSurfacePointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (!scrubbingRef.current) return
    onSeekFrame(frameFromClientX(event.clientX))
  }

  const stopScrubbing = () => {
    scrubbingRef.current = false
  }

  const handleHandlePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)

    const frame = shots[index]?.endFrame ?? 0
    dragRef.current = { index, frame }
    setDrag({ index, frame })
  }

  const handleHandlePointerMove = (
    event: ReactPointerEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const state = dragRef.current
    if (!state || state.index !== index) return

    const left = shots[index]
    const right = shots[index + 1]
    if (!left || !right) return

    const frame = clamp(
      frameFromClientX(event.clientX),
      left.startFrame + 1,
      right.endFrame - 1,
    )
    dragRef.current = { index, frame }
    setDrag({ index, frame })
  }

  const finishDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const state = dragRef.current
    if (!state || state.index !== index) return

    dragRef.current = null
    setDrag(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    const left = shots[index]
    const right = shots[index + 1]
    if (!left || !right) return

    const finalFrame = clamp(
      frameFromClientX(event.clientX),
      left.startFrame + 1,
      right.endFrame - 1,
    )
    if (finalFrame !== left.endFrame) {
      onTrimBoundary(index, finalFrame)
    }
  }

  const cancelDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    dragRef.current = null
    setDrag(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const zoomIn = () => {
    setZoom((value) =>
      Math.min(MAX_ZOOM, Math.round(value * 1.5 * 10) / 10),
    )
  }

  const zoomOut = () => {
    setZoom((value) =>
      Math.max(MIN_ZOOM, Math.round((value / 1.5) * 10) / 10),
    )
  }

  const fps = rate.num / rate.den
  const targetTicks = Math.min(48, Math.max(4, Math.round(4 * zoom)))
  const rawStepFrames = safeDuration / targetTicks
  const niceStepsSeconds = [
    0.25, 0.5, 1, 2, 3, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800,
    3600,
  ]
  const stepFrames =
    niceStepsSeconds
      .map((seconds) => Math.max(1, Math.round(seconds * fps)))
      .find((frames) => frames >= rawStepFrames) ??
    Math.max(1, Math.round(3600 * fps))

  const tickFrames: number[] = []
  for (let frame = 0; frame <= durationFrames; frame += stepFrames) {
    tickFrames.push(frame)
  }
  if (tickFrames[tickFrames.length - 1] !== durationFrames) {
    tickFrames.push(durationFrames)
  }

  return (
    <div className="review-timeline" data-tour="timeline">
      <div className="timeline-toolbar">
        <span className="timeline-toolbar-label">时间线</span>
        <button
          type="button"
          className="zoom-button"
          onClick={zoomOut}
          disabled={zoom <= MIN_ZOOM}
          title="缩小时间线"
        >
          −
        </button>
        <span className="zoom-value">{zoom.toFixed(1)}×</span>
        <button
          type="button"
          className="zoom-button"
          onClick={zoomIn}
          disabled={zoom >= MAX_ZOOM}
          title="放大时间线"
        >
          ＋
        </button>
        <button
          type="button"
          className="zoom-button wide"
          onClick={() => setZoom(1)}
          disabled={zoom === 1}
          title="适应窗口"
        >
          适应
        </button>
        <span className="timeline-hint">拖动切点调整边界</span>
      </div>

      <div className="timeline-scroll" ref={scrollRef}>
        <div
          className="timeline-content"
          style={{ width: `${zoom * 100}%` }}
        >
          <div
            className="timeline-surface"
            ref={surfaceRef}
            onPointerDown={handleSurfacePointerDown}
            onPointerMove={handleSurfacePointerMove}
            onPointerUp={stopScrubbing}
            onPointerCancel={stopScrubbing}
          >
            <div className="timeline-filmstrip">
              {filmstripPaths.length > 0 ? (
                filmstripPaths.map((framePath) => (
                  <img
                    key={framePath}
                    src={mediaUrl(framePath)}
                    alt=""
                    draggable={false}
                    style={{ width: `${100 / filmstripPaths.length}%` }}
                  />
                ))
              ) : (
                <div className="filmstrip-empty">暂无胶片条</div>
              )}
            </div>

            {waveformPath ? (
              <img
                className="timeline-waveform"
                src={mediaUrl(waveformPath)}
                alt=""
                draggable={false}
              />
            ) : null}

            <div className="shot-blocks">
              {displayShots.map((shot, index) => (
                <button
                  type="button"
                  key={shot.id}
                  className={`shot-block${
                    shot.id === selectedShotId ? ' selected' : ''
                  }${shot.id === activeShotId ? ' active' : ''}`}
                  style={{
                    left: `${percent(shot.startFrame)}%`,
                    width: `${percent(shot.endFrame - shot.startFrame)}%`,
                  }}
                  title={`${String(index + 1).padStart(2, '0')} · ${formatTimecode(
                    shot.startFrame,
                    rate,
                  )}`}
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelectShot(shot)
                  }}
                >
                  <span className="shot-block-index">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="shot-block-duration">
                    {formatTimecode(shot.endFrame - shot.startFrame, rate)}
                  </span>
                </button>
              ))}
            </div>

            {displayShots.slice(0, -1).map((shot, index) => (
              <span
                key={`cut-${shot.id}`}
                className="cut-line"
                style={{ left: `${percent(shot.endFrame)}%` }}
              />
            ))}

            {displayShots.slice(0, -1).map((shot, index) => (
              <button
                type="button"
                key={`handle-${shot.id}`}
                className={`cut-handle${
                  drag?.index === index ? ' dragging' : ''
                }`}
                style={{ left: `${percent(shot.endFrame)}%` }}
                title={`拖动切点 · ${formatTimecode(shot.endFrame, rate)}`}
                onPointerDown={(event) =>
                  handleHandlePointerDown(event, index)
                }
                onPointerMove={(event) =>
                  handleHandlePointerMove(event, index)
                }
                onPointerUp={(event) => finishDrag(event, index)}
                onPointerCancel={cancelDrag}
                onClick={(event) => event.stopPropagation()}
              />
            ))}

            <div
              className="playhead"
              style={{ left: `${percent(currentFrame)}%` }}
            />

            {drag ? (
              <span
                className="cut-handle-label"
                style={{ left: `${percent(drag.frame)}%` }}
              >
                {formatTimecode(drag.frame, rate)}
              </span>
            ) : null}
          </div>

          <div className="timeline-ruler">
            {tickFrames.map((frame) => {
              const ratio = frame / safeDuration
              return (
                <span
                  key={frame}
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
                  {formatTimecode(frame, rate)}
                </span>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
