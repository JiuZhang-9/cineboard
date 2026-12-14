'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const {
  buildFilterScript,
  buildFrameManifest,
  getAnimaticTimeline,
  parseFfmpegSeconds,
  renderAnimatic,
} = require('../electron/animatic.cjs');

const project = {
  fpsNum: 30000,
  fpsDen: 1001,
  shots: [
    { id: 'a', startFrame: 10, endFrame: 40 },
    { id: 'b', startFrame: 55, endFrame: 85 },
  ],
};

function writePpm(filePath, rgb) {
  const header = Buffer.from('P6\n8 8\n255\n');
  return fs.writeFile(filePath, Buffer.concat([header, Buffer.alloc(8 * 8 * 3).fill(0).map((_, index) => rgb[index % 3])]));
}

test('getAnimaticTimeline closes source gaps and preserves exact source ranges', () => {
  const timeline = getAnimaticTimeline(project);
  assert.equal(timeline.totalFrames, 60);
  assert.deepEqual(timeline.clips.map((clip) => [clip.timelineFrame, clip.startFrame, clip.endFrame]), [[0, 10, 40], [30, 55, 85]]);
  assert.ok(Math.abs(timeline.totalSeconds - 2.002) < 0.00001);
});

test('animatic manifests and filters escape paths and trim every source audio segment', () => {
  const timeline = getAnimaticTimeline(project);
  const manifest = buildFrameManifest(timeline.clips, { a: 'D:\\素材\\a.png' }, 'D:\\素材\\empty.ppm');
  assert.match(manifest, /file 'D:\/素材\/a.png'/);
  assert.match(manifest, /duration 1.001000000/);
  const filter = buildFilterScript(timeline, { width: 1280, height: 720, fps: 30 }, true);
  assert.match(filter, /atrim=start=0.333666667:end=1.334666667/);
  assert.match(filter, /\[a0\]\[a1\]concat=n=2:v=0:a=1\[audio\]/);
  assert.equal(parseFfmpegSeconds('frame=1 time=00:00:01.25'), 1.25);
});

test('renderAnimatic creates a playable H.264 MP4 with the source audio', { timeout: 120000 }, async (t) => {
  const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
  const ffprobePath = require('@ffprobe-installer/ffprobe').path;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cineboard-animatic-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const frameA = path.join(dir, 'a.ppm');
  const frameB = path.join(dir, 'b.ppm');
  await Promise.all([writePpm(frameA, [255, 0, 0]), writePpm(frameB, [0, 255, 0])]);
  const sourcePath = path.join(dir, 'source.mp4');
  execFileSync(ffmpegPath, [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:d=1:r=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-shortest', sourcePath,
  ], { timeout: 60000 });
  const outputPath = path.join(dir, 'animatic.mp4');
  const progress = [];
  const result = await renderAnimatic({
    project: { fpsNum: 24, fpsDen: 1, shots: [
      { id: 'a', startFrame: 0, endFrame: 12 },
      { id: 'b', startFrame: 12, endFrame: 24 },
    ] },
    framePaths: { a: frameA, b: frameB },
    mediaPath: sourcePath,
    ffmpegPath,
    ffprobePath,
    outputPath,
    width: 640,
    height: 360,
    fps: 24,
    onProgress: (value) => progress.push(value),
  });
  assert.equal(result.hasAudio, true);
  assert.equal(progress.at(-1), 1);
  const probe = JSON.parse(execFileSync(ffprobePath, [
    '-v', 'error', '-show_streams', '-show_format', '-of', 'json', outputPath,
  ], { encoding: 'utf8' }));
  const video = probe.streams.find((stream) => stream.codec_type === 'video');
  const audio = probe.streams.find((stream) => stream.codec_type === 'audio');
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.width, 640);
  assert.equal(video.height, 360);
  assert.equal(audio.codec_name, 'aac');
  assert.ok(Math.abs(Number(probe.format.duration) - 1) < 0.08);
});
