const { BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { readProjectFile } = require('./project.cjs')
const {
  buildShotlistCsv,
  buildStoryboardHtml,
} = require('./export-format.cjs')
const { buildPptx, buildXlsx } = require('./office-format.cjs')
const { buildFcp7Xml, buildFcpXml } = require('./nle-format.cjs')
const { durationToFrames } = require('./timecode.cjs')

const fsp = fs.promises

const DEFAULT_FORMATS = {
  csv: true,
  pdf: true,
  pptx: true,
  xlsx: true,
  fcp7: true,
  fcpxml: true,
}

function exportStamp() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('')
}

async function fileExists(targetPath) {
  try {
    await fsp.access(targetPath)
    return true
  } catch {
    return false
  }
}

async function writeStoryboardPdf(project, outputPath) {
  const htmlPath = path.join(
    project.dir,
    `.export-storyboard-${Date.now()}.html`,
  )
  const html = buildStoryboardHtml(project, {
    imageExists: (targetPath) =>
      Boolean(targetPath) && fs.existsSync(targetPath),
    generatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
  })
  await fsp.writeFile(htmlPath, html, 'utf8')

  const win = new BrowserWindow({
    show: false,
    backgroundColor: '#ffffff',
    webPreferences: { sandbox: true },
  })

  try {
    await win.loadFile(htmlPath)
    await win.webContents.executeJavaScript(
      `Promise.all(
        Array.from(document.images).map((image) =>
          image.complete
            ? true
            : new Promise((resolve) => {
                image.addEventListener('load', () => resolve(true), { once: true })
                image.addEventListener('error', () => resolve(true), { once: true })
              })
        )
      ).then(() => true)`,
      true,
    )
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
    })
    await fsp.writeFile(outputPath, pdf)
  } finally {
    if (!win.isDestroyed()) win.destroy()
    await fsp.rm(htmlPath, { force: true })
  }
}

function nleProject(project) {
  const rate = {
    num: project.media.fpsNum,
    den: project.media.fpsDen,
  }
  return {
    name: project.name,
    sourcePath: project.media.originalPath || project.media.playbackPath,
    durationFrame: durationToFrames(project.media.duration, rate),
    fpsNum: rate.num,
    fpsDen: rate.den,
    shots: project.shots.map((shot) => ({
      id: shot.id,
      startFrame: shot.startFrame,
      endFrame: shot.endFrame,
      representativeFrame: shot.representativeFrame,
      shotSize: shot.shotSize,
      cameraMove: shot.movement,
      dialogue: shot.dialogue,
      tags: shot.tags,
      notes: shot.note,
    })),
  }
}

async function exportProject(dir, formats = DEFAULT_FORMATS) {
  const project = await readProjectFile(dir)
  if (project.shots.length === 0) {
    throw new Error('工程还没有镜头，无法导出。')
  }
  const selected = { ...DEFAULT_FORMATS, ...formats }
  const exportDir = path.join(dir, 'exports', exportStamp())
  await fsp.mkdir(exportDir, { recursive: true })
  const result = { dir: exportDir, shots: project.shots.length }

  if (selected.csv) {
    const csvPath = path.join(exportDir, 'shotlist.csv')
    await fsp.writeFile(csvPath, buildShotlistCsv(project), 'utf8')
    result.csvPath = csvPath
  }

  if (selected.pdf) {
    const pdfPath = path.join(exportDir, 'storyboard.pdf')
    await writeStoryboardPdf(project, pdfPath)
    result.pdfPath = pdfPath
  }

  if (selected.pptx || selected.xlsx) {
    const framePaths = {}
    for (const shot of project.shots) {
      if (shot.representativeFramePath && await fileExists(shot.representativeFramePath)) {
        framePaths[shot.id] = shot.representativeFramePath
      }
    }
    if (selected.pptx) {
      const pptxPath = path.join(exportDir, 'storyboard.pptx')
      await fsp.writeFile(pptxPath, await buildPptx(project, framePaths))
      result.pptxPath = pptxPath
    }
    if (selected.xlsx) {
      const xlsxPath = path.join(exportDir, 'shotlist.xlsx')
      await fsp.writeFile(xlsxPath, await buildXlsx(project, framePaths))
      result.xlsxPath = xlsxPath
    }
  }

  if (selected.fcp7 || selected.fcpxml) {
    const sourcePath = (await fileExists(project.media.originalPath))
      ? project.media.originalPath
      : project.media.playbackPath
    if (!sourcePath || !(await fileExists(sourcePath))) {
      throw new Error('FCP 导出需要可访问的原片或代理。')
    }
    const sourceUrl = pathToFileURL(sourcePath).href
    if (selected.fcp7) {
      const fcp7Path = path.join(exportDir, 'timeline-fcp7.xml')
      await fsp.writeFile(fcp7Path, buildFcp7Xml(nleProject(project), sourceUrl), 'utf8')
      result.fcp7Path = fcp7Path
    }
    if (selected.fcpxml) {
      const fcpxmlPath = path.join(exportDir, 'timeline.fcpxml')
      await fsp.writeFile(fcpxmlPath, buildFcpXml(nleProject(project), sourceUrl), 'utf8')
      result.fcpxmlPath = fcpxmlPath
    }
  }

  let missingFrames = 0
  for (const shot of project.shots) {
    if (
      !shot.representativeFramePath ||
      !(await fileExists(shot.representativeFramePath))
    ) {
      missingFrames += 1
    }
  }
  result.missingFrames = missingFrames
  if (!Object.keys(result).some((key) => key.endsWith('Path'))) {
    throw new Error('请至少选择一种导出格式。')
  }

  return result
}

module.exports = {
  exportProject,
}
