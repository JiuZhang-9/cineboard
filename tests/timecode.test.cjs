const test = require('node:test')
const assert = require('node:assert/strict')
const {
  parseFrameRate,
  secondsToFrame,
  frameToSeconds,
  durationToFrames,
  formatTimecode,
} = require('../electron/timecode.cjs')

test('parseFrameRate keeps NTSC rational rates exact', () => {
  const rate = parseFrameRate('24000/1001')
  assert.equal(rate.num, 24000)
  assert.equal(rate.den, 1001)
  assert.ok(Math.abs(rate.fps - 23.976023976) < 1e-9)

  const rate30 = parseFrameRate('30000/1001')
  assert.equal(rate30.num, 30000)
  assert.equal(rate30.den, 1001)
})

test('parseFrameRate normalizes decimal and integer input', () => {
  const ntsc = parseFrameRate('29.97')
  assert.equal(ntsc.num, 30000)
  assert.equal(ntsc.den, 1001)

  const plain = parseFrameRate('25')
  assert.equal(plain.num, 25)
  assert.equal(plain.den, 1)

  const numeric = parseFrameRate(24)
  assert.equal(numeric.num, 24)
  assert.equal(numeric.den, 1)
})

test('parseFrameRate falls back to 24 fps for invalid values', () => {
  for (const value of ['', '0/0', '-5', 'abc', undefined, null]) {
    const rate = parseFrameRate(value)
    assert.equal(rate.num, 24)
    assert.equal(rate.den, 1)
  }
})

test('secondsToFrame rounds to the nearest frame', () => {
  const rate = parseFrameRate('24000/1001')
  assert.equal(secondsToFrame(0, rate), 0)
  assert.equal(secondsToFrame(-3, rate), 0)
  assert.equal(secondsToFrame(10, rate), 240)
  assert.equal(secondsToFrame(10.01, rate), 240)
  assert.equal(secondsToFrame(10.02, rate), 240)
  assert.equal(secondsToFrame(10.05, rate), 241)
})

test('frameToSeconds converts frames back to seconds', () => {
  const rate = parseFrameRate('24000/1001')
  assert.equal(frameToSeconds(0, rate), 0)
  assert.ok(Math.abs(frameToSeconds(240, rate) - 10.01) < 1e-9)
})

test('durationToFrames uses the rational rate', () => {
  const rate = parseFrameRate('24000/1001')
  assert.equal(durationToFrames(10, rate), 240)
  assert.equal(durationToFrames(0, rate), 1)
  assert.equal(durationToFrames(-1, rate), 1)
})

test('formatTimecode renders non-drop-frame HH:MM:SS:FF', () => {
  const rate = parseFrameRate('24000/1001')
  assert.equal(formatTimecode(0, rate), '00:00:00:00')
  assert.equal(formatTimecode(24, rate), '00:00:01:00')
  assert.equal(formatTimecode(96, rate), '00:00:04:00')
  assert.equal(formatTimecode(144, rate), '00:00:06:00')
  assert.equal(formatTimecode(240, rate), '00:00:10:00')
})
