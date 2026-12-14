type ExportDialogProps = {
  formats: CineBoardExportFormats
  busy: boolean
  onChange: (formats: CineBoardExportFormats) => void
  onClose: () => void
  onExport: () => void
}

const OPTIONS: Array<{ key: keyof CineBoardExportFormats; title: string; detail: string }> = [
  { key: 'csv', title: '镜头表 CSV', detail: 'Excel 可直接打开，含完整标注' },
  { key: 'pdf', title: '分镜 PDF', detail: 'A4 六格分镜表' },
  { key: 'pptx', title: '分镜 PPTX', detail: '16:9 演示文稿，按页组织' },
  { key: 'xlsx', title: '镜头表 XLSX', detail: '带缩略图、冻结表头与筛选' },
  { key: 'fcp7', title: 'FCP7 XML', detail: 'Premiere / Resolve 时间线' },
  { key: 'fcpxml', title: 'FCPXML', detail: 'Final Cut Pro / DaVinci 时间线' },
]

export default function ExportDialog({
  formats,
  busy,
  onChange,
  onClose,
  onExport,
}: ExportDialogProps) {
  const selectedCount = OPTIONS.filter((option) => formats[option.key]).length
  return (
    <div className="dialog-overlay" onClick={onClose}>
      <section className="dialog-card export-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <div>
            <span className="eyebrow">EXPORT</span>
            <h2>导出工程</h2>
            <p>所有导出都基于工程目录内最新保存的数据。</p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭">×</button>
        </div>
        <div className="export-options">
          {OPTIONS.map((option) => (
            <label key={option.key} className={formats[option.key] ? 'selected' : ''}>
              <input
                type="checkbox"
                checked={Boolean(formats[option.key])}
                onChange={(event) =>
                  onChange({ ...formats, [option.key]: event.target.checked })
                }
              />
              <span><strong>{option.title}</strong><small>{option.detail}</small></span>
            </label>
          ))}
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="primary-button" onClick={onExport} disabled={busy || selectedCount === 0}>
            {busy ? '导出中…' : `导出 ${selectedCount} 项`}
          </button>
        </div>
      </section>
    </div>
  )
}
