const { pathToFileURL } = require('node:url')
const { formatTimecode } = require('./timecode.cjs')

function csvCell(value) {
  const text = String(value ?? '')
  return `"${text.replace(/"/g, '""')}"`
}

function buildShotlistCsv(project) {
  const rate = {
    num: project.media.fpsNum,
    den: project.media.fpsDen,
  }
  const header = [
    '镜号',
    '开始帧',
    '结束帧',
    '开始时间码',
    '结束时间码',
    '时长（帧）',
    '时长时间码',
    '代表帧',
    '代表帧图片',
    '景别',
    '运镜',
    '台词 / 字幕',
    '标签',
    '笔记',
  ]

  const rows = project.shots.map((shot, index) => [
    String(index + 1).padStart(2, '0'),
    shot.startFrame,
    shot.endFrame,
    formatTimecode(shot.startFrame, rate),
    formatTimecode(shot.endFrame, rate),
    shot.endFrame - shot.startFrame,
    formatTimecode(shot.endFrame - shot.startFrame, rate),
    shot.representativeFrame,
    shot.representativeFramePath || '',
    shot.shotSize || '',
    shot.movement || '',
    shot.dialogue || '',
    shot.tags || '',
    shot.note || '',
  ])

  return (
    '\uFEFF' +
    [header, ...rows]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n') +
    '\r\n'
  )
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const CARDS_PER_PAGE = 6

function buildStoryboardHtml(project, { imageExists, generatedAt }) {
  const rate = {
    num: project.media.fpsNum,
    den: project.media.fpsDen,
  }
  const durationFrames = Math.max(
    1,
    Math.round(
      (Number(project.media.duration) || 0) * rate.num / rate.den,
    ),
  )
  const pageCount = Math.max(
    1,
    Math.ceil(project.shots.length / CARDS_PER_PAGE),
  )

  const pages = []
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const chunk = project.shots.slice(
      pageIndex * CARDS_PER_PAGE,
      (pageIndex + 1) * CARDS_PER_PAGE,
    )
    const cards = chunk
      .map((shot, cardIndex) => {
        const index = pageIndex * CARDS_PER_PAGE + cardIndex
        const hasImage =
          Boolean(shot.representativeFramePath) &&
          imageExists(shot.representativeFramePath)
        const frame = hasImage
          ? `<img src="${escapeHtml(
              pathToFileURL(shot.representativeFramePath).href,
            )}" alt="">`
          : '<div class="empty">未设代表帧</div>'
        return `
          <article class="card">
            <div class="frame">${frame}</div>
            <div class="info">
              <div class="row">
                <span class="index">镜 ${String(index + 1).padStart(2, '0')}</span>
                <span class="tc">${formatTimecode(shot.startFrame, rate)}</span>
              </div>
              <div class="row">
                <span class="tc">${formatTimecode(shot.endFrame, rate)}</span>
                <span>${shot.endFrame - shot.startFrame} 帧</span>
              </div>
              <div class="row meta-row">
                <span>${escapeHtml(shot.shotSize || '未标景别')}</span>
                <span>${escapeHtml(shot.movement || '')}</span>
              </div>
              ${
                shot.dialogue
                  ? `<div class="dialogue">${escapeHtml(shot.dialogue)}</div>`
                  : ''
              }
              ${
                shot.tags
                  ? `<div class="tags">${escapeHtml(shot.tags)}</div>`
                  : ''
              }
              ${
                shot.note
                  ? `<div class="note">${escapeHtml(shot.note)}</div>`
                  : ''
              }
            </div>
          </article>`
      })
      .join('')

    pages.push(`
      <section class="page">
        <div class="grid">${cards}</div>
        <div class="page-number">${pageIndex + 1} / ${pageCount}</div>
      </section>`)
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${escapeHtml(project.name)} · 分镜表</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif;
    color: #141414;
    font-size: 10pt;
  }
  .cover {
    height: 270mm;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 14mm;
    page-break-after: always;
  }
  .cover-kicker {
    font-size: 9pt;
    letter-spacing: 2.4pt;
    color: #6d28d9;
    margin-bottom: 8mm;
  }
  .cover h1 {
    margin: 0 0 10mm;
    font-size: 28pt;
    line-height: 1.2;
    letter-spacing: -0.5pt;
  }
  .cover dl {
    display: grid;
    grid-template-columns: 34mm 1fr;
    gap: 3mm 6mm;
    margin: 0;
    font-size: 10.5pt;
  }
  .cover dt { color: #777; }
  .cover dd { margin: 0; font-family: Consolas, "Cascadia Mono", monospace; }
  .cover-foot {
    margin-top: 18mm;
    color: #888;
    font-size: 9pt;
  }
  .page {
    position: relative;
    height: 270mm;
    page-break-after: always;
  }
  .page:last-child { page-break-after: auto; }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: repeat(3, 1fr);
    gap: 6mm;
    height: 100%;
  }
  .card {
    border: 1px solid #d4d4d8;
    border-radius: 2.5mm;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .frame {
    flex: 1 1 auto;
    min-height: 0;
    background: #f4f4f5;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .frame img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .frame .empty { color: #a1a1aa; font-size: 9pt; }
  .info {
    flex: 0 0 auto;
    padding: 2.4mm 3mm 2.8mm;
    border-top: 1px solid #e4e4e7;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4mm;
    font-size: 8.6pt;
    line-height: 1.5;
  }
  .index { font-weight: 700; color: #6d28d9; }
  .tc { font-family: Consolas, "Cascadia Mono", monospace; }
  .meta-row { color: #52525b; }
  .dialogue {
    margin-top: 1.2mm;
    font-size: 8.4pt;
    line-height: 1.45;
    color: #1d4ed8;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: pre-wrap;
  }
  .tags {
    margin-top: 0.8mm;
    font-size: 7.8pt;
    color: #71717a;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .note {
    margin-top: 1.2mm;
    font-size: 8.4pt;
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: pre-wrap;
    color: #3f3f46;
  }
  .page-number {
    position: absolute;
    right: 0;
    bottom: -5mm;
    font-size: 8pt;
    color: #999;
  }
</style>
</head>
<body>
  <section class="cover">
    <div class="cover-kicker">CINEBOARD · SHOT ANALYSIS</div>
    <h1>${escapeHtml(project.name)}</h1>
    <dl>
      <dt>分辨率</dt><dd>${project.media.width} × ${project.media.height}</dd>
      <dt>帧率</dt><dd>${Number(project.media.fps).toFixed(3)} fps</dd>
      <dt>时长</dt><dd>${formatTimecode(durationFrames, rate)}</dd>
      <dt>镜头数</dt><dd>${project.shots.length}</dd>
    </dl>
    <div class="cover-foot">导出时间：${escapeHtml(generatedAt)}</div>
  </section>
  ${pages.join('')}
</body>
</html>`
}

module.exports = {
  buildShotlistCsv,
  buildStoryboardHtml,
}
