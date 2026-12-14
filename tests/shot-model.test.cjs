const test = require('node:test')
const assert = require('node:assert/strict')
const {
  migrateProject,
  normalizeShots,
  mapShotIdsByOverlap,
  remapBoardShotIds,
  buildShotsFromCuts,
} = require('../electron/shot-model.cjs')

const RATE_24 = { num: 24, den: 1, fps: 24 }

test('migrates a v1 project from seconds to frames', () => {
  const project = migrateProject({
    version: 1,
    id: 'p1',
    name: 'demo',
    media: {
      duration: 120,
      fps: 23.976,
      playbackPath: 'C:\\films\\demo.mp4',
      hasAudio: true,
    },
    shots: [
      {
        id: 'a',
        start: 10,
        end: 12.5,
        representativeTime: 11.2,
        note: '开场',
      },
    ],
  })

  assert.equal(project.schemaVersion, 3)
  assert.equal(project.version, undefined)
  assert.equal(project.media.fpsNum, 24000)
  assert.equal(project.media.fpsDen, 1001)
  assert.equal(project.shots.length, 1)
  assert.deepEqual(project.board, {
    cards: [],
    groups: [],
    connections: [],
    annotations: [],
    zoom: 1,
    panX: 0,
    panY: 0,
  })

  const shot = project.shots[0]
  assert.equal(shot.id, 'a')
  assert.equal(shot.startFrame, 240)
  assert.equal(shot.endFrame, 300)
  assert.equal(shot.representativeFrame, 269)
  assert.equal(shot.note, '开场')
  assert.equal(shot.representativeFramePath, null)
  assert.equal(shot.shotSize, '')
  assert.equal(shot.movement, '')
  assert.equal(shot.dialogue, '')
  assert.equal(shot.tags, '')
  assert.equal(shot.start, undefined)
  assert.equal(shot.representativeTime, undefined)
})

test('migrates a v2 project without changing frame values', () => {
  const project = migrateProject({
    schemaVersion: 2,
    media: { duration: 10, fpsNum: 25, fpsDen: 1 },
    shots: [
      {
        id: 'b',
        startFrame: 0,
        endFrame: 25,
        representativeFrame: 12,
        representativeFramePath: 'shots/b.jpg',
        note: '',
      },
    ],
  })

  assert.equal(project.schemaVersion, 3)
  assert.equal(project.media.fpsNum, 25)
  assert.equal(project.media.fpsDen, 1)
  assert.equal(project.shots[0].startFrame, 0)
  assert.equal(project.shots[0].endFrame, 25)
  assert.equal(project.shots[0].representativeFrame, 12)
  assert.equal(project.shots[0].representativeFramePath, 'shots/b.jpg')
  assert.deepEqual(project.board.cards, [])
})

test('normalizeBoard drops cards for missing shots and clamps the view', () => {
  const project = migrateProject({
    schemaVersion: 2,
    media: { duration: 10, fps: 24 },
    shots: [
      {
        id: 'a',
        startFrame: 0,
        endFrame: 240,
        representativeFrame: 120,
        representativeFramePath: null,
        note: '',
      },
    ],
    board: {
      cards: [
        { id: 'c1', shotId: 'a', x: 10, y: 20 },
        { id: 'c2', shotId: 'missing', x: 0, y: 0 },
      ],
      connections: [
        { id: 'k1', fromCardId: 'c1', toCardId: 'c2' },
        { id: 'k2', fromCardId: 'c1', toCardId: 'c1' },
      ],
      groups: [
        {
          id: 'g1',
          title: '场景 1',
          color: '#22d3ee',
          x: 0,
          y: 0,
          width: 600,
          height: 400,
        },
      ],
      annotations: [
        { id: 'n1', x: 5, y: 5, text: '注意转场', color: '#fbbf24' },
        { id: 'n2', x: 0, y: 0, text: '   ', color: '#fbbf24' },
      ],
      zoom: 9,
      panX: 12,
      panY: -8,
    },
  })

  assert.equal(project.board.cards.length, 1)
  assert.equal(project.board.cards[0].id, 'c1')
  assert.equal(project.board.connections.length, 0)
  assert.equal(project.board.groups.length, 1)
  assert.equal(project.board.annotations.length, 1)
  assert.equal(project.board.annotations[0].text, '注意转场')
  assert.equal(project.board.zoom, 2.5)
  assert.equal(project.board.panX, 12)
  assert.equal(project.board.panY, -8)
})

test('normalizeShots clamps overlaps and out-of-range frames', () => {
  const shots = normalizeShots(
    [
      { id: 'a', startFrame: -10, endFrame: 0, representativeFrame: -3 },
      { id: 'b', startFrame: 20, endFrame: 30, representativeFrame: 99 },
      { id: 'c', startFrame: 25, endFrame: 40, representativeFrame: 30 },
      { id: 'd', startFrame: 40, endFrame: 60, representativeFrame: 50 },
    ],
    { durationFrames: 35 },
  )

  assert.deepEqual(
    shots.map((shot) => [shot.id, shot.startFrame, shot.endFrame]),
    [
      ['b', 20, 30],
      ['c', 30, 35],
    ],
  )
  assert.equal(shots[0].representativeFrame, 29)
  assert.equal(shots[1].representativeFrame, 30)
})

test('buildShotsFromCuts preserves ids and notes on exact boundaries', () => {
  const previous = [
    {
      id: 'a',
      startFrame: 0,
      endFrame: 240,
      representativeFrame: 120,
      representativeFramePath: 'shots/a.jpg',
      shotSize: '全景',
      movement: '固定',
      dialogue: '台词 A',
      tags: '建立镜头',
      note: '开场',
    },
    {
      id: 'b',
      startFrame: 240,
      endFrame: 480,
      representativeFrame: 360,
      representativeFramePath: null,
      note: '第二镜',
    },
  ]

  const shots = buildShotsFromCuts({
    cutFrames: [240, 480],
    durationFrames: 720,
    rate: RATE_24,
    previousShots: previous,
  })

  assert.equal(shots.length, 3)
  assert.equal(shots[0].id, 'a')
  assert.equal(shots[0].note, '开场')
  assert.equal(shots[0].representativeFrame, 120)
  assert.equal(shots[0].representativeFramePath, 'shots/a.jpg')
  assert.equal(shots[0].shotSize, '全景')
  assert.equal(shots[0].movement, '固定')
  assert.equal(shots[0].dialogue, '台词 A')
  assert.equal(shots[0].tags, '建立镜头')
  assert.equal(shots[1].id, 'b')
  assert.equal(shots[1].note, '第二镜')
  assert.ok(shots[2].id !== 'a' && shots[2].id !== 'b')
})

test('buildShotsFromCuts keeps the id when a cut shifts by one frame', () => {
  const previous = [
    {
      id: 'a',
      startFrame: 241,
      endFrame: 480,
      representativeFrame: 360,
      representativeFramePath: null,
      note: '近似切点',
    },
  ]

  const shots = buildShotsFromCuts({
    cutFrames: [240, 480],
    durationFrames: 720,
    rate: RATE_24,
    previousShots: previous,
  })

  assert.equal(shots[1].id, 'a')
  assert.equal(shots[1].note, '近似切点')
})

test('buildShotsFromCuts copies notes by overlap when the boundary moved', () => {
  const previous = [
    {
      id: 'old',
      startFrame: 10,
      endFrame: 100,
      representativeFrame: 50,
      representativeFramePath: null,
      note: '重叠保留',
    },
  ]

  const shots = buildShotsFromCuts({
    cutFrames: [100, 200],
    durationFrames: 240,
    rate: RATE_24,
    previousShots: previous,
  })

  assert.equal(shots[0].note, '重叠保留')
  assert.notEqual(shots[0].id, 'old')
  assert.equal(shots[0].representativeFrame, 50)
  assert.equal(shots[1].note, '')
})

test('buildShotsFromCuts dedupes cuts closer than 0.4 seconds', () => {
  const shots = buildShotsFromCuts({
    cutFrames: [0, 100, 105, 200, 240, 300],
    durationFrames: 240,
    rate: RATE_24,
    previousShots: [],
  })

  assert.deepEqual(
    shots.map((shot) => [shot.startFrame, shot.endFrame]),
    [
      [0, 100],
      [100, 200],
      [200, 240],
    ],
  )
})

test('shot overlap mapping moves board cards to their closest new shot', () => {
  const previous = [
    { id: 'old-a', startFrame: 0, endFrame: 100 },
    { id: 'old-b', startFrame: 100, endFrame: 220 },
  ]
  const next = [
    { id: 'new-a', startFrame: 0, endFrame: 100 },
    { id: 'new-b', startFrame: 100, endFrame: 180 },
    { id: 'new-c', startFrame: 180, endFrame: 220 },
  ]
  const mapping = mapShotIdsByOverlap(previous, next)
  assert.equal(mapping.get('old-a'), 'new-a')
  assert.equal(mapping.get('old-b'), 'new-b')

  const board = remapBoardShotIds(
    {
      cards: [
        { id: 'card-a', shotId: 'old-a', x: 20, y: 30 },
        { id: 'card-b', shotId: 'old-b', x: 40, y: 50 },
      ],
      connections: [
        { id: 'link', fromCardId: 'card-a', toCardId: 'card-b', label: '' },
      ],
    },
    mapping,
  )
  assert.deepEqual(board.cards.map((card) => card.shotId), ['new-a', 'new-b'])
  assert.equal(board.connections.length, 1)
})