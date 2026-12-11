const { BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { readProjectFile } = require('./project.cjs')
const {
  buildShotlistCsv,
  buildStoryboardHtml,
} = require('./export-format.cjs')

const fsp = fs.promises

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

async function exportProject(dir) {
  const project = await readProjectFile(dir)
  if (project.shots.length === 0) {
    throw new Error('工程还没有镜头，无法导出。')
  }

  const exportDir = path.join(dir, 'exports', exportStamp())
  await fsp.mkdir(exportDir, { recursive: true })

  const csvPath = path.join(exportDir, 'shotlist.csv')
  await fsp.writeFile(csvPath, buildShotlistCsv(project), 'utf8')

  const pdfPath = path.join(exportDir, 'storyboard.pdf')
  await writeStoryboardPdf(project, pdfPath)

  let missingFrames = 0
  for (const shot of project.shots) {
    if (
      !shot.representativeFramePath ||
      !(await fileExists(shot.representativeFramePath))
    ) {
      missingFrames += 1
    }
  }

  return {
    dir: exportDir,
    csvPath,
    pdfPath,
    shots: project.shots.length,
    missingFrames,
  }
}

module.exports = {
  exportProject,
}
