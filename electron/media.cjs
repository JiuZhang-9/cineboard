const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { parseFrameRate } = require('./timecode.cjs')

function ffmpegPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe')
  }
  return require('@ffmpeg-installer/ffmpeg').path
}

function ffprobePath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'ffmpeg', 'ffprobe.exe')
  }
  return require('@ffprobe-installer/ffprobe').path
}

function run(binary, args, { timeout = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { windowsHide: true })
    let stdout = ''
    let stderr = ''
    let settled = false

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill()
      reject(new Error('媒体处理超时。'))
    }, timeout)

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code === 0) {
        resolve({ stdout, stderr })
        return
      }
      const detail = (stderr || stdout).trim().split('\n').slice(-8).join('\n')
      reject(new Error(detail || `FFmpeg 退出码 ${code}`))
    })
  })
}

async function probeVideo(filePath) {
  const { stdout } = await run(ffprobePath(), [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath,
  ], { timeout: 60_000 })

  const data = JSON.parse(stdout)
  const video = (data.streams || []).find((stream) => stream.codec_type === 'video')
  if (!video) throw new Error('这个文件没有可读取的视频轨道。')

  const audio = (data.streams || []).find((stream) => stream.codec_type === 'audio')
  const duration = Number(data.format?.duration || video.duration || 0)
  const rate = parseFrameRate(video.r_frame_rate || video.avg_frame_rate)
  const averageRate = parseFrameRate(video.avg_frame_rate || video.r_frame_rate)
  const variableFrameRate =
    Number.isFinite(rate.fps) &&
    Number.isFinite(averageRate.fps) &&
    Math.abs(rate.fps - averageRate.fps) > 0.05

  return {
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    width: Number(video.width) || 0,
    height: Number(video.height) || 0,
    fps: rate.fps,
    fpsNum: rate.num,
    fpsDen: rate.den,
    variableFrameRate,
    videoCodec: String(video.codec_name || ''),
    audioCodec: String(audio?.codec_name || ''),
    container: String(data.format?.format_name || ''),
    hasAudio: Boolean(audio),
  }
}

async function createProxy(inputPath, outputPath, frameRate = null) {
  const rate = frameRate || null
  const scaleFilter = rate
    ? `scale=-2:720,fps=${rate.num}/${rate.den}`
    : 'scale=-2:720'
  await run(ffmpegPath(), [
    '-y',
    '-hide_banner',
    '-nostdin',
    '-i', inputPath,
    '-map', '0:v:0',
    '-map', '0:a?',
    '-vf', scaleFilter,
    '-fps_mode', 'cfr',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '23',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-movflags', '+faststart',
    outputPath,
  ])
}

async function extractFrame(inputPath, timeSeconds, outputPath, width = 480) {
  await run(ffmpegPath(), [
    '-y',
    '-hide_banner',
    '-nostdin',
    '-ss', String(Math.max(0, timeSeconds)),
    '-i', inputPath,
    '-frames:v', '1',
    '-vf', `scale=${width}:-2`,
    '-q:v', '3',
    outputPath,
  ], { timeout: 60_000 })
}

async function extractFilmstrip(inputPath, duration, outputDir, count = 10) {
  const safeDuration = Math.max(0.1, Number(duration) || 0)
  const outputs = []
  for (let index = 0; index < count; index += 1) {
    const time = (safeDuration * (index + 0.5)) / count
    const outputPath = path.join(outputDir, `filmstrip-${String(index + 1).padStart(2, '0')}.jpg`)
    try {
      await extractFrame(inputPath, time, outputPath, 240)
      outputs.push(outputPath)
    } catch {
      // 单帧失败不阻断整个导入
    }
  }
  return outputs
}

async function createWaveform(inputPath, outputPath) {
  await run(ffmpegPath(), [
    '-y',
    '-hide_banner',
    '-nostdin',
    '-i', inputPath,
    '-filter_complex', 'showwavespic=s=1600x160:colors=0x8b5cf6',
    '-frames:v', '1',
    outputPath,
  ], { timeout: 120_000 })
}

async function captureFrame(inputPath, timeSeconds, outputPath) {
  await run(ffmpegPath(), [
    '-y',
    '-hide_banner',
    '-nostdin',
    '-ss', String(Math.max(0, timeSeconds)),
    '-i', inputPath,
    '-frames:v', '1',
    '-q:v', '2',
    outputPath,
  ], { timeout: 60_000 })
}

module.exports = {
  ffmpegPath,
  ffprobePath,
  run,
  probeVideo,
  createProxy,
  extractFrame,
  extractFilmstrip,
  createWaveform,
  captureFrame,
}
