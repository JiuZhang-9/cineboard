const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildFcp7Xml,
  buildFcpXml,
} = require('../electron/nle-format.cjs')

const SOURCE_URL = 'file:///D:/media/source%20clip.mp4?token=a&next=b'

function makeProject() {
  return {
    name: 'NTSC order',
    sourcePath: 'D:\\media\\source clip.mp4',
    fpsNum: 24000,
    fpsDen: 1001,
    durationFrame: 480,
    shots: [
      {
        id: 'later-source-first',
        startFrame: 240,
        endFrame: 360,
        representativeFrame: 300,
        shotSize: 'Close up',
        cameraMove: 'Push in',
        dialogue: 'First on the timeline',
        tags: ['opening', 'dialogue'],
        notes: 'Keep this shot first',
      },
      {
        id: 'earlier-source-second',
        startFrame: 0,
        endFrame: 120,
        representativeFrame: 60,
        shotSize: 'Wide',
        cameraMove: 'Static',
        dialogue: 'Second on the timeline',
        tags: ['cutaway'],
        notes: 'Do not sort by source time',
      },
    ],
  }
}

function attribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`))
  assert.ok(match, `Missing ${name} attribute in ${tag}`)
  return match[1]
}

test('buildFcp7Xml preserves exact NTSC rate and emits xmeml structure', () => {
  const xml = buildFcp7Xml(makeProject(), SOURCE_URL)

  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>'))
  assert.match(xml, /<xmeml version="4">/)
  assert.match(xml, /<timebase>24<\/timebase>\s*<ntsc>TRUE<\/ntsc>/)
  assert.match(xml, /<displayformat>NDF<\/displayformat>/)
  assert.doesNotMatch(xml, /23\.976/)
  assert.match(xml, /<sequence id="sequence-1">[\s\S]*?<duration>240<\/duration>/)
  assert.match(xml, /<pathurl>file:\/\/\/D:\/media\/source%20clip\.mp4\?token=a&amp;next=b<\/pathurl>/)
  assert.match(xml, /<file id="file-1"\/>/)
})

test('buildFcpXml emits reduced rational NTSC times and fcpxml structure', () => {
  const xml = buildFcpXml(makeProject(), SOURCE_URL)

  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>'))
  assert.match(xml, /<fcpxml version="1\.8">/)
  assert.match(xml, /<format[^>]*frameDuration="1001\/24000s"/)
  assert.match(xml, /<asset[^>]*duration="1001\/50s"/)
  assert.match(xml, /<sequence[^>]*duration="1001\/100s"/)
  assert.match(xml, /<media-rep[^>]*src="file:\/\/\/D:\/media\/source%20clip\.mp4\?token=a&amp;next=b"/)
})

test('both formats keep shot order and make the timeline continuous', () => {
  const project = makeProject()
  const fcp7 = buildFcp7Xml(project, SOURCE_URL)
  const fcpXml = buildFcpXml(project, SOURCE_URL)
  const clipItems = [...fcp7.matchAll(/<clipitem\b[\s\S]*?<\/clipitem>/g)].map(
    (match) => match[0],
  )

  assert.equal(clipItems.length, 2)
  assert.match(clipItems[0], /later-source-first/)
  assert.match(clipItems[0], /<start>0<\/start>/)
  assert.match(clipItems[0], /<end>120<\/end>/)
  assert.match(clipItems[0], /<in>240<\/in>/)
  assert.match(clipItems[0], /<out>360<\/out>/)
  assert.match(clipItems[0], /<duration>120<\/duration>/)
  assert.match(clipItems[1], /earlier-source-second/)
  assert.match(clipItems[1], /<start>120<\/start>/)
  assert.match(clipItems[1], /<end>240<\/end>/)
  assert.match(clipItems[1], /<in>0<\/in>/)
  assert.match(clipItems[1], /<out>120<\/out>/)

  const assetClips = [...fcpXml.matchAll(/<asset-clip\b[^>]*>/g)].map(
    (match) => match[0],
  )
  assert.equal(assetClips.length, 2)
  assert.equal(attribute(assetClips[0], 'ref'), 'r1')
  assert.equal(attribute(assetClips[0], 'start'), '1001/100s')
  assert.equal(attribute(assetClips[0], 'offset'), '0s')
  assert.equal(attribute(assetClips[0], 'duration'), '1001/200s')
  assert.match(attribute(assetClips[0], 'name'), /later-source-first/)
  assert.equal(attribute(assetClips[1], 'ref'), 'r1')
  assert.equal(attribute(assetClips[1], 'start'), '0s')
  assert.equal(attribute(assetClips[1], 'offset'), '1001/200s')
  assert.equal(attribute(assetClips[1], 'duration'), '1001/200s')
  assert.match(attribute(assetClips[1], 'name'), /earlier-source-second/)
})

test('integer rates reduce whole seconds and totalFrames can supply source duration', () => {
  const xml = buildFcpXml(
    {
      name: 'Whole seconds',
      sourcePath: 'D:\\source.mp4',
      fpsNum: 25,
      fpsDen: 1,
      totalFrames: 100,
      shots: [{ id: 'one', startFrame: 0, endFrame: 50 }],
    },
    'file:///D:/source.mp4',
  )

  assert.match(xml, /frameDuration="1\/25s"/)
  assert.match(xml, /<asset[^>]*duration="4s"/)
  assert.match(xml, /<sequence[^>]*duration="2s"/)
  assert.match(xml, /<asset-clip[^>]*duration="2s"/)
})

test('both formats escape XML and retain shot metadata in markers or metadata', () => {
  const project = {
    name: 'Project & <One> "Q" \'Single\'',
    sourcePath: 'D:\\media\\A&B <raw> "quote".mp4',
    fpsNum: 24,
    fpsDen: 1,
    shots: [
      {
        id: 'shot & <1>',
        startFrame: 0,
        endFrame: 48,
        representativeFrame: 24,
        shotSize: 'Close & <wide>',
        cameraMove: 'Push & "in"',
        dialogue: "Tom's line <whisper> & reply",
        tags: ['alpha&beta', '<two>'],
        notes: 'Use "this" & \'that\' <note>',
      },
    ],
  }
  const url = 'file:///D:/media/A&B.mp4?x=1&y=2'

  for (const xml of [buildFcp7Xml(project, url), buildFcpXml(project, url)]) {
    assert.match(xml, /Project &amp; &lt;One&gt; &quot;Q&quot; &#39;Single&#39;/)
    assert.match(xml, /shot &amp; &lt;1&gt;/)
    assert.match(xml, /Close &amp; &lt;wide&gt;/)
    assert.match(xml, /Push &amp; &quot;in&quot;/)
    assert.match(xml, /Tom&#39;s line &lt;whisper&gt; &amp; reply/)
    assert.match(xml, /alpha&amp;beta, &lt;two&gt;/)
    assert.match(xml, /Use &quot;this&quot; &amp; &#39;that&#39; &lt;note&gt;/)
    assert.match(xml, /file:\/\/\/D:\/media\/A&amp;B\.mp4\?x=1&amp;y=2/)
    assert.doesNotMatch(xml, /A&B\.mp4\?x=1&y=2/)
    assert.doesNotMatch(xml, /<whisper>|<wide>/)
  }

  assert.match(buildFcp7Xml(project, url), /<marker>[\s\S]*?<comment>/)
  assert.match(buildFcpXml(project, url), /<metadata>[\s\S]*?<md key="cineboard\.notes">/)
})

test('representative frames become markers without changing clip durations', () => {
  const fcp7 = buildFcp7Xml(makeProject(), SOURCE_URL)
  const fcpXml = buildFcpXml(makeProject(), SOURCE_URL)

  const firstMarker = fcp7.match(/<clipitem\b[\s\S]*?<marker>([\s\S]*?)<\/marker>/)[1]
  assert.match(firstMarker, /<in>60<\/in>/)
  assert.match(firstMarker, /<out>-1<\/out>/)
  assert.match(
    fcpXml,
    /<asset-clip[^>]*>[\s\S]*?<marker start="1001\/400s" duration="1001\/24000s"/,
  )
})

test('empty shots and invalid frame ranges throw clear errors', () => {
  for (const build of [buildFcp7Xml, buildFcpXml]) {
    assert.throws(
      () => build({ name: 'Empty', fpsNum: 24, fpsDen: 1, shots: [] }, SOURCE_URL),
      /project\.shots must be a non-empty array/,
    )
    assert.throws(
      () =>
        build(
          {
            name: 'Invalid',
            fpsNum: 24,
            fpsDen: 1,
            shots: [{ id: 'bad', startFrame: 10, endFrame: 10 }],
          },
          SOURCE_URL,
        ),
      /endFrame must be greater than startFrame/,
    )
  }
})
