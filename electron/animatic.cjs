'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

function positiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : fallback;
}

function getAnimaticTimeline(project) {
  const fpsNum = positiveInteger(project.fpsNum, 24);
  const fpsDen = positiveInteger(project.fpsDen, 1);
  let timelineFrame = 0;
  const clips = (Array.isArray(project.shots) ? project.shots : []).map((shot, index) => {
    const startFrame = Math.max(0, Math.round(Number(shot.startFrame) || 0));
    const endFrame = Math.max(startFrame + 1, Math.round(Number(shot.endFrame) || startFrame + 1));
    const durationFrames = endFrame - startFrame;
    const clip = {
      shot,
      index,
      timelineFrame,
      startFrame,
      endFrame,
      durationFrames,
      durationSeconds: durationFrames * fpsDen / fpsNum,
      sourceStartSeconds: startFrame * fpsDen / fpsNum,
      sourceEndSeconds: endFrame * fpsDen / fpsNum,
    };
    timelineFrame += durationFrames;
    return clip;
  });
  return {
    clips,
    fpsNum,
    fpsDen,
    totalFrames: timelineFrame,
    totalSeconds: timelineFrame * fpsDen / fpsNum,
  };
}

function quoteConcatPath(filePath) {
  const normalized = path.resolve(filePath).replace(/\\/g, '/');
  return `'${normalized.replace(/'/g, "'\\''")}'`;
}

function buildFrameManifest(clips, framePaths, placeholderPath) {
  const lines = ['ffconcat version 1.0'];
  for (const clip of clips) {
    const framePath = framePaths[clip.shot.id] || placeholderPath;
    lines.push(`file ${quoteConcatPath(framePath)}`);
    lines.push(`duration ${clip.durationSeconds.toFixed(9)}`);
  }
  const last = clips.at(-1);
  lines.push(`file ${quoteConcatPath(framePaths[last.shot.id] || placeholderPath)}`);
  return `${lines.join('\n')}\n`;
}

function buildFilterScript(timeline, options, hasAudio) {
  const width = positiveInteger(options.width, 1280);
  const height = positiveInteger(options.height, 720);
  const fps = positiveInteger(options.fps, 24);
  const filters = [
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos,` +
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x101216,setsar=1,fps=${fps}[video]`,
  ];
  if (hasAudio) {
    const labels = timeline.clips.map((clip, index) => {
      const label = `a${index}`;
      filters.push(`[1:a:0]atrim=start=${clip.sourceStartSeconds.toFixed(9)}:end=${clip.sourceEndSeconds.toFixed(9)},` +
        `asetpts=PTS-STARTPTS,aresample=48000[${label}]`);
      return `[${label}]`;
    });
    filters.push(`${labels.join('')}concat=n=${labels.length}:v=0:a=1[audio]`);
  }
  return `${filters.join(';\n')}\n`;
}

function writePlaceholderPpm(filePath, width, height) {
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`, 'ascii');
  const pixel = Buffer.from([20, 24, 32]);
  const row = Buffer.alloc(width * 3);
  for (let x = 0; x < width; x += 1) pixel.copy(row, x * 3);
  const data = Buffer.alloc(row.length * height);
  for (let y = 0; y < height; y += 1) row.copy(data, y * row.length);
  return fs.writeFile(filePath, Buffer.concat([header, data]));
}

function runProcess(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true });
    let stderr = '';
    const onAbort = () => child.kill();
    if (options.signal) {
      if (options.signal.aborted) {
        child.kill();
      } else {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }
    }
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr = `${stderr}${text}`.slice(-24000);
      if (options.onStderr) options.onStderr(text);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (options.signal) options.signal.removeEventListener('abort', onAbort);
      if (code === 0) {
        resolve({ stderr });
      } else if (options.signal?.aborted) {
        reject(new Error('MP4 导出已取消'));
      } else {
        const detail = stderr.split(/\r?\n/).filter(Boolean).slice(-16).join('\n');
        reject(new Error(`FFmpeg 处理失败（退出码 ${code}）${detail ? `\n${detail}` : ''}`));
      }
    });
  });
}

async function hasAudioStream(ffprobePath, mediaPath) {
  if (!ffprobePath) return true;
  try {
    const { execFile } = require('node:child_process');
    return await new Promise((resolve) => {
      execFile(ffprobePath, [
        '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', mediaPath,
      ], { windowsHide: true, timeout: 15000 }, (error, stdout) => resolve(!error && Boolean(stdout.trim())));
    });
  } catch {
    return false;
  }
}

function parseFfmpegSeconds(text) {
  const matches = [...text.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  if (!matches.length) return null;
  const match = matches.at(-1);
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

async function renderAnimatic(options) {
  const timeline = getAnimaticTimeline(options.project);
  if (!timeline.clips.length) throw new Error('没有可导出的镜头');
  const width = positiveInteger(options.width, 1280);
  const height = positiveInteger(options.height, 720);
  if (width < 320 || height < 180 || width > 3840 || height > 2160 || width % 2 || height % 2) {
    throw new Error('视频尺寸必须是 320×180 至 3840×2160 之间的偶数');
  }
  const fps = positiveInteger(options.fps, 24);
  if (![12, 24, 25, 30, 50, 60].includes(fps)) throw new Error('Animatic 帧率仅支持 12、24、25、30、50 或 60 fps');
  if (!options.ffmpegPath) throw new Error('找不到 FFmpeg');
  const outputPath = path.resolve(options.outputPath);
  const outputDir = path.dirname(outputPath);
  await fs.mkdir(outputDir, { recursive: true });
  const workDir = await fs.mkdtemp(path.join(outputDir, '.animatic-'));
  const manifestPath = path.join(workDir, 'frames.ffconcat');
  const scriptPath = path.join(workDir, 'filters.txt');
  const placeholderPath = path.join(workDir, 'placeholder.ppm');
  const includeAudio = options.includeAudio !== false && options.mediaPath &&
    await hasAudioStream(options.ffprobePath, options.mediaPath);
  let stderr = '';
  try {
    await writePlaceholderPpm(placeholderPath, width, height);
    await fs.writeFile(manifestPath, buildFrameManifest(timeline.clips, options.framePaths || {}, placeholderPath), 'utf8');
    await fs.writeFile(scriptPath, buildFilterScript(timeline, { width, height, fps }, includeAudio), 'utf8');
    const args = ['-y', '-hide_banner', '-f', 'concat', '-safe', '0', '-i', manifestPath];
    if (includeAudio) args.push('-i', path.resolve(options.mediaPath));
    args.push('-filter_complex_script', scriptPath, '-map', '[video]');
    if (includeAudio) args.push('-map', '[audio]');
    args.push('-c:v', 'libx264', '-preset', options.preset || 'medium', '-crf', '18', '-pix_fmt', 'yuv420p');
    if (includeAudio) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    else args.push('-an');
    args.push('-r', String(fps), '-t', timeline.totalSeconds.toFixed(9), '-movflags', '+faststart', outputPath);
    await runProcess(options.ffmpegPath, args, {
      signal: options.signal,
      onStderr(chunk) {
        stderr = `${stderr}${chunk}`.slice(-24000);
        const seconds = parseFfmpegSeconds(stderr);
        if (seconds !== null && options.onProgress) {
          options.onProgress(Math.min(0.99, Math.max(0, seconds / timeline.totalSeconds)), seconds);
        }
      },
    });
    const stat = await fs.stat(outputPath);
    if (!stat.size) throw new Error('MP4 导出完成但文件为空');
    if (options.onProgress) options.onProgress(1, timeline.totalSeconds);
    return { outputPath, durationSeconds: timeline.totalSeconds, hasAudio: Boolean(includeAudio), size: stat.size };
  } catch (error) {
    await fs.rm(outputPath, { force: true }).catch(() => {});
    throw error;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = {
  buildFilterScript,
  buildFrameManifest,
  getAnimaticTimeline,
  parseFfmpegSeconds,
  renderAnimatic,
};
