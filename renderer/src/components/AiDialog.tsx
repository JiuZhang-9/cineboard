import { useCallback, useEffect, useState } from 'react'
import type { Project, Shot } from '../types'
import {
  aiRequestOptions,
  readAiSettings,
  writeAiSettings,
  type AiSettings,
} from '../ai-settings'

type AiDialogProps = {
  project: Project
  shot: Shot
  shotIndex: number
  onClose: () => void
  onApply: (patch: Partial<Shot>) => void
  onNotice: (message: string) => void
  onOpenSettings?: () => void
}

function formatAiError(reason: unknown): string {
  const message = reason instanceof Error ? reason.message : String(reason)
  return message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
}

export default function AiDialog({
  project,
  shot,
  shotIndex,
  onClose,
  onApply,
  onNotice,
  onOpenSettings,
}: AiDialogProps) {
  const api = window.cineboardApi
  const [ai, setAi] = useState<AiSettings>(() => readAiSettings())
  const [models, setModels] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [mode, setMode] = useState<'fill' | 'replace'>('fill')
  const [result, setResult] = useState<CineBoardLocalAiAnalysis | null>(null)
  const [error, setError] = useState('')

  const refreshModels = useCallback(async () => {
    if (!api) return
    setLoadingModels(true)
    setError('')
    try {
      const requestOptions = aiRequestOptions(ai)
      const rows = await api.listLocalAiModels(requestOptions.endpoint, {
        apiKey: requestOptions.apiKey,
        allowRemote: requestOptions.allowRemote,
      })
      setModels(rows)
      if (rows.length && !rows.includes(ai.model)) {
        setAi(writeAiSettings({ model: rows[0] }))
      }
      if (!rows.length) {
        setError(
          ai.provider === 'cloud'
            ? '云端接口已连通，但没有返回可用模型。'
            : '本机模型服务已连接，但没有可用视觉模型。',
        )
      }
    } catch (reason) {
      setModels([])
      setError(formatAiError(reason))
    } finally {
      setLoadingModels(false)
    }
  }, [api, ai])

  useEffect(() => {
    void refreshModels()
    // 只在打开面板时探测一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    writeAiSettings(ai)
  }, [ai])

  const analyze = async () => {
    if (!api || analyzing) return
    setAnalyzing(true)
    setError('')
    setResult(null)
    try {
      const requestOptions = aiRequestOptions(ai)
      const analysis = await api.analyzeShotWithLocalAi({
        endpoint: requestOptions.endpoint,
        model: ai.model,
        dir: project.dir,
        shotId: shot.id,
        index: shotIndex,
        apiKey: requestOptions.apiKey,
        allowRemote: requestOptions.allowRemote,
      })
      setResult(analysis)
      onNotice('模型分析完成，请确认后再写入标注。')
    } catch (reason) {
      setError(formatAiError(reason))
    } finally {
      setAnalyzing(false)
    }
  }

  const apply = () => {
    if (!result) return
    const patch: Partial<Shot> = {}
    if (result.shotSize && (mode === 'replace' || !shot.shotSize)) {
      patch.shotSize = result.shotSize
    }
    if (result.cameraMove && (mode === 'replace' || !shot.movement)) {
      patch.movement = result.cameraMove
    }
    if (result.tags?.length) {
      const nextTags = mode === 'replace'
        ? result.tags
        : [
            ...shot.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
            ...result.tags,
          ]
      patch.tags = [...new Set(nextTags)].join(',')
    }
    if (result.notes) {
      patch.note = mode === 'replace' || !shot.note
        ? result.notes
        : `${shot.note}\n${result.notes}`
    }
    if (!Object.keys(patch).length) {
      onNotice('模型结果没有需要写入的新标注。')
      return
    }
    onApply(patch)
    onClose()
  }

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <section className="dialog-card ai-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <div>
            <span className="eyebrow">AI ANALYSIS</span>
            <h2>AI 镜头分析</h2>
            <p>
              {ai.provider === 'cloud'
                ? '云端接口：代表帧会通过你的 API Key 发送给该服务商。'
                : '本机模式：代表帧不会离开这台电脑。'}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭">×</button>
        </div>

        <div className="ai-form">
          <label>
            <span>服务地址</span>
            <input
              value={ai.endpoint}
              onChange={(event) => setAi(writeAiSettings({ endpoint: event.target.value }))}
              placeholder={ai.provider === 'cloud' ? 'https://api.openai.com/v1' : 'http://127.0.0.1:11434'}
            />
          </label>
          <label>
            <span>视觉模型</span>
            <select value={ai.model} onChange={(event) => setAi(writeAiSettings({ model: event.target.value }))}>
              <option value="">{loadingModels ? '读取中…' : models.length ? '请选择' : '没有可用模型'}</option>
              {models.map((row) => <option key={row} value={row}>{row}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => void refreshModels()} disabled={loadingModels}>
            {loadingModels ? '读取中…' : '重新读取'}
          </button>
          <button type="button" className="primary-button" onClick={() => void analyze()} disabled={analyzing || !ai.model}>
            {analyzing ? '分析中…' : '分析当前镜头'}
          </button>
        </div>

        <div className="ai-hint">
          <span>
            {ai.provider === 'cloud'
              ? '想换更强的模型？到「设置」换服务地址、API Key 或模型。'
              : '本地模型慢？切「设置 → 接口类型 → 云端接口」，填入你的 API Key 调用更强的模型。'}
          </span>
          {onOpenSettings ? (
            <button type="button" onClick={onOpenSettings}>
              打开设置
            </button>
          ) : null}
        </div>

        {result ? (
          <div className="ai-result">
            <div className="ai-result-meta">
              <span>景别</span><strong>{result.shotSize || '—'}</strong>
              <span>运镜</span><strong>{result.cameraMove || '—'}</strong>
              <span>标签</span><strong>{result.tags?.join('、') || '—'}</strong>
            </div>
            <p>{result.notes || '—'}</p>
            <div className="ai-mode">
              <label><input type="radio" checked={mode === 'fill'} onChange={() => setMode('fill')} /> 只填补空白</label>
              <label><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> 覆盖现有字段</label>
            </div>
            <button type="button" className="primary-button" onClick={apply}>写入标注</button>
          </div>
        ) : (
          <p className="muted-copy">分析结果会先在这里预览；可以反复重试，不会自动改写工程。</p>
        )}

        {error ? <div className="dialog-error" role="alert">{error}</div> : null}
      </section>
    </div>
  )
}
