'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')
const JSZip = require('jszip')
const { formatTimecode } = require('./timecode.cjs')

const PptxGenJsModule = require('pptxgenjs')
const PptxGenJS = PptxGenJsModule.default || PptxGenJsModule

function rate(project) {
  return {
    num: Math.round(Number(project?.media?.fpsNum) || 24),
    den: Math.round(Number(project?.media?.fpsDen) || 1),
  }
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function shotRows(project) {
  const shotRate = rate(project)
  return project.shots.map((shot, index) => ({
    index,
    number: String(index + 1).padStart(2, '0'),
    shot,
    startTimecode: formatTimecode(shot.startFrame, shotRate),
    endTimecode: formatTimecode(shot.endFrame, shotRate),
    durationFrames: shot.endFrame - shot.startFrame,
    durationTimecode: formatTimecode(
      shot.endFrame - shot.startFrame,
      shotRate,
    ),
  }))
}

function imageExtension(imagePath) {
  const extension = path.extname(imagePath || '').toLowerCase()
  if (extension === '.png') return 'png'
  if (['.jpg', '.jpeg'].includes(extension)) return 'jpeg'
  return ''
}

function pngSize(buffer) {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return null
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

function jpegSize(buffer) {
  let offset = 2
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = buffer[offset + 1]
    const length = buffer.readUInt16BE(offset + 2)
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 <= buffer.length) {
        return {
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
        }
      }
      return null
    }
    if (marker === 0xd8 || (marker >= 0xd9 && marker <= 0xda) || marker === 0x01) {
      offset += 2 + length
      continue
    }
    offset += 2 + length
  }
  return null
}

async function loadImage(framePaths, shot) {
  const imagePath = framePaths[shot.id]
  if (!imagePath) return null
  try {
    const buffer = await fs.readFile(imagePath)
    const extension = imageExtension(imagePath)
    if (!extension) return null
    const size = extension === 'png' ? pngSize(buffer) : jpegSize(buffer)
    return {
      path: path.resolve(imagePath),
      buffer,
      extension,
      width: size?.width || 1280,
      height: size?.height || 720,
    }
  } catch {
    return null
  }
}

function fitBox(imageWidth, imageHeight, boxWidth, boxHeight) {
  const scale = Math.min(boxWidth / imageWidth, boxHeight / imageHeight)
  return {
    width: Math.max(1, Math.round(imageWidth * scale)),
    height: Math.max(1, Math.round(imageHeight * scale)),
  }
}

async function buildPptx(project, framePaths = {}) {
  if (!project || !Array.isArray(project.shots) || project.shots.length === 0) {
    throw new Error('PPTX 导出需要至少一个镜头。')
  }
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_16x9'
  pptx.author = 'CineBoard'
  pptx.company = 'CineBoard'
  pptx.title = project.name
  pptx.subject = '分镜表'

  const rows = shotRows(project)
  const cardsPerSlide = 6
  const columns = 2
  const marginX = 0.28
  const marginY = 0.72
  const gapX = 0.16
  const gapY = 0.14
  const cardWidth = (10 - marginX * 2 - gapX) / columns
  const cardHeight = (7.5 - marginY - 0.24 - gapY * 2) / 3

  for (let start = 0; start < rows.length; start += cardsPerSlide) {
    const slide = pptx.addSlide()
    slide.background = { color: 'f7f7f8' }
    slide.addText(`${project.name} · 分镜 ${start + 1}–${Math.min(rows.length, start + cardsPerSlide)}`, {
      x: marginX,
      y: 0.17,
      w: 10 - marginX * 2,
      h: 0.34,
      fontSize: 12,
      bold: true,
      color: '27272a',
    })

    for (let offset = 0; offset < cardsPerSlide; offset += 1) {
      const row = rows[start + offset]
      if (!row) break
      const column = offset % columns
      const rowIndex = Math.floor(offset / columns)
      const x = marginX + column * (cardWidth + gapX)
      const y = marginY + rowIndex * (cardHeight + gapY)
      const image = await loadImage(framePaths, row.shot)
      const textX = x + 0.07
      let textY = y + cardHeight - 0.66
      if (image) {
        const fit = fitBox(image.width, image.height, cardWidth - 0.14, cardHeight - 0.68)
        slide.addImage({
          path: image.path,
          x: x + (cardWidth - fit.width) / 2,
          y: y + (cardHeight - 0.68 - fit.height) / 2,
          w: fit.width,
          h: fit.height,
        })
      } else {
        slide.addText('未设代表帧', {
          x: textX,
          y,
          w: cardWidth - 0.14,
          h: cardHeight - 0.68,
          align: 'center',
          valign: 'middle',
          fontSize: 9,
          color: 'a1a1aa',
          fill: { color: 'e4e4e7' },
        })
      }

      slide.addText([
        { text: `镜 ${row.number}`, options: { bold: true, color: '6d28d9' } },
        { text: `  ${row.startTimecode} – ${row.endTimecode} · ${row.durationFrames} 帧`, options: { color: '3f3f46' } },
      ], {
        x: textX,
        y: textY,
        w: cardWidth - 0.14,
        h: 0.17,
        fontSize: 7.5,
      })
      textY += 0.17
      slide.addText([
        row.shot.shotSize || '未标景别',
        row.shot.movement ? ` · ${row.shot.movement}` : '',
      ].join(''), {
        x: textX,
        y: textY,
        w: cardWidth - 0.14,
        h: 0.15,
        fontSize: 7,
        color: '52525b',
      })
      textY += 0.15
      slide.addText([
        row.shot.dialogue ? `台词：${row.shot.dialogue}` : '',
        row.shot.tags ? `\n标签：${row.shot.tags}` : '',
        row.shot.note ? `\n笔记：${row.shot.note}` : '',
      ].join('').trim(), {
        x: textX,
        y: textY,
        w: cardWidth - 0.14,
        h: cardHeight - (textY - y) - 0.04,
        fontSize: 6.8,
        color: '27272a',
        valign: 'top',
        shrinkText: true,
      })
    }
  }

  const output = await pptx.write({ outputType: 'nodebuffer' })
  if (!Buffer.isBuffer(output)) throw new Error('PPTX 生成结果不是有效文件。')
  return output
}

function columnLetter(index) {
  let value = index
  let result = ''
  while (value >= 0) {
    result = String.fromCharCode(65 + (value % 26)) + result
    value = Math.floor(value / 26) - 1
  }
  return result
}

function xlsxCell(reference, value, style = 0) {
  const text = String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  return `<c r="${reference}"${style ? ` s="${style}"` : ''} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`
}

function worksheetXml(rows, { columns, drawing, filterLastRow }) {
  const lastColumn = columnLetter(columns.length - 1)
  const lastRow = rows.length + 1
  const filterRow = Math.max(1, filterLastRow ?? lastRow)
  const columnNodes = columns.map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width}" customWidth="1"/>`).join('')
  const rowNodes = rows.map((row, rowIndex) => {
    const cells = row.cells.map((cell) =>
      xlsxCell(`${columnLetter(cell.column)}${rowIndex + 1}`, cell.value, cell.style || 0),
    ).join('')
    return `<row r="${rowIndex + 1}"${row.height ? ` ht="${row.height}" customHeight="1"` : ''}>${cells}</row>`
  }).join('')

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><outlinePr summaryBelow="1"/></sheetPr>
<dimension ref="A1:${lastColumn}${lastRow}"/>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${columnNodes}</cols>
<sheetData>${rowNodes}</sheetData>
<autoFilter ref="A1:${lastColumn}${filterRow}"/>
<mergeCells count="1"><mergeCell ref="A${rows.length + 1}:${lastColumn}${rows.length + 1}"/></mergeCells>
${drawing ? `<drawing r:id="rId1"/>` : ''}
</worksheet>`
}

async function buildXlsx(project, framePaths = {}) {
  if (!project || !Array.isArray(project.shots) || project.shots.length === 0) {
    throw new Error('XLSX 导出需要至少一个镜头。')
  }
  const rows = shotRows(project)
  const shotColumns = [
    { title: '镜号', width: 8 },
    { title: '代表帧', width: 20 },
    { title: '开始帧', width: 10 },
    { title: '结束帧', width: 10 },
    { title: '开始时间码', width: 14 },
    { title: '结束时间码', width: 14 },
    { title: '时长（帧）', width: 11 },
    { title: '时长时间码', width: 14 },
    { title: '景别', width: 9 },
    { title: '运镜', width: 10 },
    { title: '台词 / 字幕', width: 32 },
    { title: '标签', width: 22 },
    { title: '笔记', width: 48 },
  ]
  const sheetRows = [{
    cells: shotColumns.map((column, index) => ({ column: index, value: column.title, style: 1 })),
  }]
  rows.forEach((row) => {
    sheetRows.push({
      height: 76,
      cells: [
        { column: 0, value: row.number },
        { column: 1, value: '' },
        { column: 2, value: row.shot.startFrame },
        { column: 3, value: row.shot.endFrame },
        { column: 4, value: row.startTimecode },
        { column: 5, value: row.endTimecode },
        { column: 6, value: row.durationFrames },
        { column: 7, value: row.durationTimecode },
        { column: 8, value: row.shot.shotSize || '' },
        { column: 9, value: row.shot.movement || '' },
        { column: 10, value: row.shot.dialogue || '' },
        { column: 11, value: row.shot.tags || '' },
        { column: 12, value: row.shot.note || '' },
      ],
    })
  })
  sheetRows.push({
    cells: [{ column: 0, value: `工程：${project.name} · ${rows.length} 个镜头 · ${Number(project.media.fps).toFixed(3)} fps · ${Number(project.media.duration).toFixed(3)} 秒` }],
  })

  const images = []
  for (const row of rows) {
    const image = await loadImage(framePaths, row.shot)
    if (image) images.push({ row, image })
  }

  const zip = new JSZip()
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
${images.length ? '<Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>' : ''}
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
${images.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}
</Types>`)
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`)
  zip.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${xmlEscape(project.name)}</dc:title><dc:creator>CineBoard</dc:creator><cp:lastModifiedBy>CineBoard</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString()}</dcterms:created>
</cp:coreProperties>`)
  zip.file('docProps/app.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>CineBoard</Application></Properties>`)
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="镜头表" sheetId="1" r:id="rId1"/><sheet name="工程信息" sheetId="2" r:id="rId2"/></sheets>
</workbook>`)
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`)
  zip.file('xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="0"/>
<fonts count="2"><font><sz val="10"/><name val="Microsoft YaHei"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF6D28D9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>
</styleSheet>`)
  zip.file('xl/sharedStrings.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0" uniqueCount="0"/>`)

  const shotSheet = worksheetXml(sheetRows, {
    columns: shotColumns,
    drawing: images.length > 0,
    filterLastRow: rows.length + 1,
  })
  zip.file('xl/worksheets/sheet1.xml', shotSheet)
  const infoRows = [
    ['工程名称', project.name],
    ['工程 ID', project.id],
    ['分辨率', `${project.media.width} × ${project.media.height}`],
    ['帧率', `${Number(project.media.fps).toFixed(3)} fps (${project.media.fpsNum}/${project.media.fpsDen})`],
    ['时长（秒）', String(Number(project.media.duration).toFixed(3))],
    ['镜头数', String(rows.length)],
    ['容器 / 编码', `${project.media.container || '—'} / ${project.media.videoCodec || '—'}`],
    ['音频', project.media.hasAudio ? `${project.media.audioCodec || '有'}` : '无'],
    ['导出时间', new Date().toLocaleString('zh-CN', { hour12: false })],
  ]
  zip.file('xl/worksheets/sheet2.xml', worksheetXml(
    infoRows.map((row) => ({ cells: row.map((value, column) => ({ column, value, style: 0 })) })),
    { columns: [{ width: 18 }, { width: 58 }], drawing: false },
  ))

  if (images.length) {
    const anchors = []
    const relationships = []
    for (let index = 0; index < images.length; index += 1) {
      const { row, image } = images[index]
      const relId = `rId${index + 1}`
      relationships.push(`<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${index + 1}.${image.extension}"/>`)
      const fit = fitBox(image.width, image.height, 130, 68)
      anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>38100</xdr:colOff><xdr:row>${row.index + 1}</xdr:row><xdr:rowOff>19050</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(fit.width * 9525)}" cy="${Math.round(fit.height * 9525)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${index + 2}" name="Shot ${row.number}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(fit.width * 9525)}" cy="${Math.round(fit.height * 9525)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`)
      zip.file(`xl/media/image${index + 1}.${image.extension}`, image.buffer)
    }
    zip.file('xl/drawings/drawing1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchors.join('')}</xdr:wsDr>`)
    zip.file('xl/drawings/_rels/drawing1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships.join('')}</Relationships>`)
    zip.file('xl/worksheets/_rels/sheet1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`)
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

module.exports = {
  buildPptx,
  buildXlsx,
}
