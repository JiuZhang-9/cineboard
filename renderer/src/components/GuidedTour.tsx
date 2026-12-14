import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, X } from '@phosphor-icons/react'
import type { TourStep } from '../onboarding'
import '../onboarding.css'

type GuidedTourProps = {
  steps: TourStep[]
  onClose: (reason: 'finish' | 'skip') => void
}

type Rect = { top: number; left: number; width: number; height: number }
type CardPosition = { top: number; left: number }

const CARD_WIDTH = 372
const CARD_EST_HEIGHT = 240
const GAP = 16
const MARGIN = 12
const SPOT_PAD = 6

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function computeCardPosition(
  step: TourStep,
  box: Rect | null,
  vw: number,
  vh: number,
  cardHeight: number,
): CardPosition {
  const maxLeft = Math.max(MARGIN, vw - CARD_WIDTH - MARGIN)
  const maxTop = Math.max(MARGIN, vh - cardHeight - MARGIN)
  const centered: CardPosition = {
    left: clamp((vw - CARD_WIDTH) / 2, MARGIN, maxLeft),
    top: clamp((vh - cardHeight) / 2, MARGIN, maxTop),
  }
  if (!box || step.placement === 'center') return centered

  if (step.placement === 'viewport-bottom') {
    return {
      left: centered.left,
      top: Math.max(MARGIN, vh - cardHeight - 28),
    }
  }

  const side = (direction: 'left' | 'right'): CardPosition | null => {
    const left =
      direction === 'right'
        ? box.left + box.width + GAP
        : box.left - GAP - CARD_WIDTH
    if (left < MARGIN || left > maxLeft) return null
    return {
      left,
      top: clamp(box.top + box.height / 2 - cardHeight / 2, MARGIN, maxTop),
    }
  }
  const vertical = (direction: 'top' | 'bottom'): CardPosition | null => {
    const top =
      direction === 'bottom'
        ? box.top + box.height + GAP
        : box.top - GAP - cardHeight
    if (top < MARGIN || top > maxTop) return null
    return {
      left: clamp(box.left + box.width / 2 - CARD_WIDTH / 2, MARGIN, maxLeft),
      top,
    }
  }

  let position: CardPosition | null = null
  switch (step.placement) {
    case 'left':
      position = side('left') ?? side('right')
      break
    case 'right':
      position = side('right') ?? side('left')
      break
    case 'top':
      position = vertical('top') ?? vertical('bottom')
      break
    case 'bottom':
      position = vertical('bottom') ?? vertical('top')
      break
  }
  return (
    position ??
    vertical('bottom') ??
    vertical('top') ??
    side('right') ??
    side('left') ?? { left: centered.left, top: maxTop }
  )
}

export default function GuidedTour({ steps, onClose }: GuidedTourProps) {
  const [index, setIndex] = useState(0)
  const [box, setBox] = useState<Rect | null>(null)
  const [cardHeight, setCardHeight] = useState(CARD_EST_HEIGHT)
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }))
  const cardRef = useRef<HTMLDivElement | null>(null)

  const step = steps[Math.min(index, steps.length - 1)]

  const measureTarget = useCallback((target: TourStep | undefined): boolean => {
    if (!target?.target) {
      setBox(null)
      return true
    }
    const element = document.querySelector(
      target.target,
    ) as HTMLElement | null
    if (!element) {
      setBox(null)
      return false
    }
    let rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) {
      setBox(null)
      return false
    }

    const vw = window.innerWidth
    const vh = window.innerHeight
    const outOfView =
      rect.top < 0 ||
      rect.left < 0 ||
      rect.bottom > vh ||
      rect.right > vw
    if (outOfView) {
      element.scrollIntoView({ block: 'center', inline: 'nearest' })
      rect = element.getBoundingClientRect()
    }

    const top = clamp(rect.top - SPOT_PAD, 4, Math.max(4, vh - 8))
    const left = clamp(rect.left - SPOT_PAD, 4, Math.max(4, vw - 8))
    const right = clamp(rect.right + SPOT_PAD, left + 4, Math.max(left + 4, vw - 4))
    const bottom = clamp(rect.bottom + SPOT_PAD, top + 4, Math.max(top + 4, vh - 4))
    setBox({ top, left, width: right - left, height: bottom - top })
    return true
  }, [])

  useEffect(() => {
    let cancelled = false
    let attempts = 0
    let retryTimer: number | null = null
    const current = steps[index]

    const run = () => {
      if (cancelled) return
      const found = measureTarget(current)
      if (!found && current?.target && attempts < 16) {
        attempts += 1
        retryTimer = window.setTimeout(run, 40)
      }
    }
    run()
    const raf = window.requestAnimationFrame(() => {
      if (!cancelled) measureTarget(current)
    })

    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
      measureTarget(current)
    }
    window.addEventListener('resize', handleResize)
    return () => {
      cancelled = true
      window.cancelAnimationFrame(raf)
      if (retryTimer !== null) window.clearTimeout(retryTimer)
      window.removeEventListener('resize', handleResize)
    }
  }, [index, steps, measureTarget])

  useLayoutEffect(() => {
    const element = cardRef.current
    if (!element) return
    const height = element.offsetHeight
    if (Math.abs(height - cardHeight) > 2) setCardHeight(height)
  })

  const goNext = useCallback(() => {
    if (index >= steps.length - 1) {
      onClose('finish')
      return
    }
    setIndex(index + 1)
  }, [index, onClose, steps.length])

  const goPrev = useCallback(() => {
    setIndex((value) => Math.max(0, value - 1))
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose('skip')
        return
      }
      if (event.key === 'ArrowRight' || event.key === 'Enter') {
        if (event.repeat) return
        event.preventDefault()
        event.stopPropagation()
        goNext()
        return
      }
      if (event.key === 'ArrowLeft') {
        if (event.repeat) return
        event.preventDefault()
        event.stopPropagation()
        goPrev()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [goNext, goPrev, onClose])

  if (!step) return null

  const position = computeCardPosition(
    step,
    box,
    viewport.width,
    viewport.height,
    cardHeight,
  )
  const isLast = index === steps.length - 1

  return createPortal(
    <div
      className={`tour-layer${box ? '' : ' is-dimmed'}`}
      role="dialog"
      aria-modal="true"
      aria-label={`界面引导：${step.title}`}
    >
      <div className="tour-blocker" />
      {box ? (
        <div
          className="tour-spotlight"
          style={{
            top: box.top,
            left: box.left,
            width: box.width,
            height: box.height,
          }}
        />
      ) : null}
      <div
        ref={cardRef}
        className="tour-card"
        data-placement={step.placement}
        style={{
          top: position.top,
          left: position.left,
          width: CARD_WIDTH,
        }}
      >
        <div className="tour-head">
          <span className="tour-kicker">
            GUIDE / {pad(index + 1)} / {pad(steps.length)}
          </span>
          <button
            type="button"
            className="tour-close"
            onClick={() => onClose('skip')}
            title="跳过引导 (Esc)"
            aria-label="跳过引导"
          >
            <X size={14} weight="regular" />
          </button>
        </div>

        <div className="tour-content" key={step.id}>
          <h3 className="tour-title">{step.title}</h3>
          <p className="tour-body">{step.body}</p>
          {step.hint ? <p className="tour-hint">{step.hint}</p> : null}
        </div>

        <div className="tour-foot">
          <button
            type="button"
            className="tour-skip"
            onClick={() => onClose('skip')}
          >
            跳过引导
          </button>
          <div className="tour-dots" aria-hidden="true">
            {steps.map((item, itemIndex) => (
              <i
                key={item.id}
                className={
                  itemIndex === index
                    ? 'is-active'
                    : itemIndex < index
                      ? 'is-done'
                      : ''
                }
              />
            ))}
          </div>
          <div className="tour-nav">
            <button
              type="button"
              className="icon-action"
              onClick={goPrev}
              disabled={index === 0}
              title="上一步 (←)"
              aria-label="上一步"
            >
              <ArrowLeft size={13} weight="regular" />
            </button>
            <button
              type="button"
              className="tour-next primary-button compact"
              onClick={goNext}
            >
              {isLast ? '完成引导' : '下一步'}
              {isLast ? null : <ArrowRight size={12} weight="bold" />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
