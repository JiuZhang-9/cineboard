const DEFAULT_RATE = { num: 24, den: 1, fps: 24 }

function gcd(first, second) {
  let a = Math.abs(Math.trunc(first))
  let b = Math.abs(Math.trunc(second))
  while (b > 0) {
    const next = a % b
    a = b
    b = next
  }
  return a || 1
}

function rationalFromFloat(value) {
  const fps = Number(value)
  if (!Number.isFinite(fps) || fps <= 0 || fps > 120) {
    return { ...DEFAULT_RATE }
  }

  const commonRates = [
    [24000, 1001],
    [30000, 1001],
    [60000, 1001],
    [120000, 1001],
    [48000, 1001],
    [15000, 1001],
  ]
  for (const [num, den] of commonRates) {
    if (Math.abs(fps - num / den) < 0.01) {
      return { num, den, fps: num / den }
    }
  }

  if (Math.abs(fps - Math.round(fps)) < 1e-6) {
    const num = Math.round(fps)
    return { num, den: 1, fps: num }
  }

  const num = Math.round(fps * 1000)
  const den = 1000
  const divisor = gcd(num, den)
  return { num: num / divisor, den: den / divisor, fps: num / den }
}

function parseFrameRate(value) {
  if (typeof value === 'number') return rationalFromFloat(value)
  if (typeof value !== 'string' || value.trim() === '') return { ...DEFAULT_RATE }

  const text = value.trim()
  const [numeratorText, denominatorText] = text.split('/')
  const numerator = Number(numeratorText)
  const denominator = Number(denominatorText)

  if (
    Number.isFinite(numerator) &&
    Number.isFinite(denominator) &&
    numerator > 0 &&
    denominator > 0
  ) {
    const fps = numerator / denominator
    if (fps >= 1 && fps <= 120) {
      return { num: numerator, den: denominator, fps }
    }
  }

  return rationalFromFloat(Number(text))
}

function secondsToFrame(seconds, rate) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value <= 0) return 0
  return Math.round((value * rate.num) / rate.den)
}

function frameToSeconds(frame, rate) {
  const value = Number(frame)
  if (!Number.isFinite(value) || value <= 0) return 0
  return (value * rate.den) / rate.num
}

function durationToFrames(duration, rate) {
  const value = Number(duration)
  if (!Number.isFinite(value) || value <= 0) return 1
  return Math.max(1, Math.round((value * rate.num) / rate.den))
}

function formatTimecode(frame, rate) {
  const nominal = Math.max(1, Math.round(rate.num / rate.den))
  const totalFrames = Math.max(0, Math.floor(Number(frame) || 0))
  const ff = totalFrames % nominal
  const totalSeconds = Math.floor(totalFrames / nominal)
  const ss = totalSeconds % 60
  const mm = Math.floor(totalSeconds / 60) % 60
  const hh = Math.floor(totalSeconds / 3600)
  const pad = (value) => String(Math.max(0, value)).padStart(2, '0')
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`
}

module.exports = {
  parseFrameRate,
  rationalFromFloat,
  secondsToFrame,
  frameToSeconds,
  durationToFrames,
  formatTimecode,
}
