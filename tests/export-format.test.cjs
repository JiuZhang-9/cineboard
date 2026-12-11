const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildShotlistCsv,
  buildStoryboardHtml,
} = require('../electron/export-format.cjs')

const project = {
  name: '测试项目',
  media: {
    duration: 12,
    width: 640,
    height: 360,
    fps: 24,
    fpsNum: 24,
    fpsDen: 1,
  },
  shots: [
    {
      id: 'a',
      startFrame: 0,
      endFrame: 96,
      representativeFrame: 48,
      representativeFramePath: 'C:/tmp/a.jpg',
      shotSize: '近景',
      movement: '推镜',
      dialogue: '台词,示例',
      tags: '关键道具',
      note: '第一镜, 有"引号"',
    },
    {
      id: 'b',
      startFrame: 96,
      endFrame: 192,
      representativeFrame: 144,
      representativeFramePath: null,
      shotSize: '',
      movement: '',
      dialogue: '',
      tags: '',
      note: '',
    },
  ],
}

test('buildShotlistCsv writes a UTF-8 BOM and escapes cells', () => {
  const csv = buildShotlistCsv(project)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.match(csv, /"镜号","开始帧","结束帧"/)
  assert.match(csv, /"00:00:04:00"/)
  assert.match(csv, /"第一镜, 有""引号"""/)
  assert.match(csv, /"C:\/tmp\/a.jpg"/)
  assert.match(csv, /"近景","推镜","台词,示例","关键道具"/)
})

test('buildStoryboardHtml renders cards and missing-frame placeholders', () => {
  const html = buildStoryboardHtml(project, {
    imageExists: (targetPath) => Boolean(targetPath && targetPath.endsWith('a.jpg')),
    generatedAt: '2026-12-11 15:00:00',
  })

  assert.match(html, /测试项目/)
  assert.match(html, /镜 01/)
  assert.match(html, /镜 02/)
  assert.match(html, /未设代表帧/)
  assert.match(html, /file:\/\/\/C:\/tmp\/a.jpg/)
  assert.match(html, /近景/)
  assert.match(html, /推镜/)
  assert.match(html, /台词,示例/)
  assert.match(html, /关键道具/)
  assert.match(html, /1 \/ 1/)
})
