'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const JSZip = require('jszip')
const { buildPptx, buildXlsx } = require('../electron/office-format.cjs')

const project = {
  id: 'test-project',
  name: '测试工程 & <标题>',
  media: {
    fpsNum: 30000,
    fpsDen: 1001,
    fps: 29.97002997,
    duration: 3,
    width: 1280,
    height: 720,
    container: 'mp4',
    videoCodec: 'h264',
    audioCodec: 'aac',
    hasAudio: true,
  },
  shots: [
    {
      id: 'shot-1',
      startFrame: 0,
      endFrame: 45,
      representativeFrame: 20,
      shotSize: '近景',
      movement: '推镜',
      dialogue: '台词 & 引号',
      tags: '测试,标签',
      note: '笔记',
    },
    {
      id: 'shot-2',
      startFrame: 45,
      endFrame: 90,
      representativeFrame: 60,
      shotSize: '',
      movement: '',
      dialogue: '',
      tags: '',
      note: '',
    },
  ],
}

test('buildPptx makes a valid 16:9 OOXML presentation and preserves images', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cineboard-pptx-'))
  const imagePath = path.join(dir, 'frame.png')
  await fs.writeFile(imagePath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
  const buffer = await buildPptx(project, { 'shot-1': imagePath })
  assert.ok(buffer.length > 20000)
  const zip = await JSZip.loadAsync(buffer)
  assert.ok(zip.file('[Content_Types].xml'))
  assert.ok(zip.file('ppt/presentation.xml'))
  assert.ok(zip.file('ppt/slides/slide1.xml'))
  const slide1 = await zip.file('ppt/slides/slide1.xml').async('string')
  assert.match(slide1, /测试工程 &amp; &lt;标题&gt;/)
  assert.match(slide1, /镜 01/)
  const mediaNames = Object.keys(zip.files).filter((name) => /^ppt\/media\//.test(name))
  assert.ok(mediaNames.length >= 1)
})

test('buildXlsx writes a standards-based workbook with frozen header, filter and image drawing', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cineboard-xlsx-'))
  const imagePath = path.join(dir, 'frame.jpg')
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x48, 0x00, 0x80, 0x00, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]),
  ])
  await fs.writeFile(imagePath, jpeg)
  const buffer = await buildXlsx(project, { 'shot-1': imagePath })
  assert.ok(buffer.length > 5000)
  const zip = await JSZip.loadAsync(buffer)
  assert.ok(zip.file('xl/workbook.xml'))
  assert.ok(zip.file('xl/worksheets/sheet1.xml'))
  assert.ok(zip.file('xl/drawings/drawing1.xml'))
  assert.ok(zip.file('xl/media/image1.jpeg'))
  const workbook = await zip.file('xl/workbook.xml').async('string')
  assert.match(workbook, /<sheet name="镜头表"/)
  const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string')
  assert.match(sheet, /<pane ySplit="1"/)
  assert.match(sheet, /<autoFilter ref="A1:M3"\/>/)
  assert.match(sheet, /台词 &amp; 引号/)
  const drawing = await zip.file('xl/drawings/drawing1.xml').async('string')
  assert.match(drawing, /noChangeAspect="1"/)
  assert.match(drawing, /r:embed="rId1"/)
})
