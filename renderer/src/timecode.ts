export type FrameRate = {
  num: number
  den: number
}

const DEFAULT_RATE: FrameRate = { num: 24, den: 1 }

function isUsableRate(num: number, den: number): boolean {
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) {
    return false
  }
  const fps = num / den
  return fps >= 1 && fps <= 120
}

export function rationalFromFloat(value?: number): FrameRate {
  const fps = Number(value)
  if (!Number.isFinite(fps) || fps <= 0 || fps > 120) return DEFAULT_RATE

  const commonRates: Array<[number, number]> = [
    [24000, 1001],
    [30000, 1001],
    [60000, 1001],
    [120000, 1001],
    [48000, 1001],
    [15000, 1001],
  ]
  for (const [num, den] of commonRates) {
    if (Math.abs(fps - num / den) < 0.01) return { num, den }
  }

  if (Math.abs(fps - Math.round(fps)) < 1e-6) {
    return { num: Math.round(fps), den: 1 }
  }

  return { num: Math.round(fps * 1000), den: 1000 }
}

export function normalizeRate(
  num?: number,
  den?: number,
  fallbackFps?: number,
): FrameRate {
  if (
    num !== undefined &&
    den !== undefined &&
    isUsableRate(num, den)
  ) {
    return { num, den }
  }
  return rationalFromFloat(fallbackFps)
}

export function fpsOf(rate: FrameRate): number {
  return rate.num / rate.den
}

export function secondsToFrame(seconds: number, rate: FrameRate): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0
  return Math.floor((seconds * rate.num) / rate.den + 1e-6)
}

export function secondsToBoundaryFrame(
  seconds: number,
  rate: FrameRate,
): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0
  return Math.round((seconds * rate.num) / rate.den)
}

export function frameToSeconds(frame: number, rate: FrameRate): number {
  if (!Number.isFinite(frame) || frame <= 0) return 0
  return (frame * rate.den) / rate.num
}

export function frameToSeekSeconds(frame: number, rate: FrameRate): number {
  const safeFrame = Math.max(0, Number(frame) || 0)
  return ((safeFrame + 0.5) * rate.den) / rate.num
}

export function durationToFrames(
  duration: number,
  rate: FrameRate,
): number {
  if (!Number.isFinite(duration) || duration <= 0) return 1
  return Math.max(1, Math.round((duration * rate.num) / rate.den))
}

function pad(value: number): string {
  return String(Math.max(0, value)).padStart(2, '0')
}

/**
 * Non-drop-frame timecode: HH:MM:SS:FF. For 23.976 / 29.97 the frame field
 * counts at the nominal integer rate (24 / 30), which is what editors expect
 * from NDF timecode.
 */
export function formatTimecode(frame: number, rate: FrameRate): string {
  const nominal = Math.max(1, Math.round(rate.num / rate.den))
  const totalFrames = Math.max(0, Math.floor(Number(frame) || 0))
  const ff = totalFrames % nominal
  const totalSeconds = Math.floor(totalFrames / nominal)
  const ss = totalSeconds % 60
  const mm = Math.floor(totalSeconds / 60) % 60
  const hh = Math.floor(totalSeconds / 3600)
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`
}

export function formatFrameCount(frames: number): string {
  return `${Math.max(0, Math.round(Number(frames) || 0))} 帧`
}
