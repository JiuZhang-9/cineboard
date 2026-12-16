import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Compass } from '@phosphor-icons/react'
import {
  aiRequestOptions,
  DEFAULT_CLOUD_ENDPOINT,
  DEFAULT_LOCAL_ENDPOINT,
  readAiSettings,
  writeAiSettings,
  type AiProviderKind,
  type AiSettings,
} from '../ai-settings'

type SettingsDialogProps = {
  open: boolean
  version: string
  theme: 'dark' | 'light'
  onThemeChange: (theme: 'dark' | 'light') => void
  showWorkflowBar: boolean
  onToggleWorkflowBar: (show: boolean) => void
  canStartTour: boolean
  onReplayTour: () => void
  projectDir?: string | null
  onShowProjectDir?: () => void
  onClose: () => void
}

export default function SettingsDialog({
  open,
  version,
  theme,
  onThemeChange,
  showWorkflowBar,
  onToggleWorkflowBar,
  canStartTour,
  onReplayTour,
  projectDir,
  onShowProjectDir,
  onClose,
}: SettingsDialogProps) {
  const api = window.cineboardApi
  const [ai, setAi] = useState<AiSettings>(() => readAiSettings())
  const [models, setModels] = useState<string[]>([])
  const [aiStatus, setAiStatus] = useState('')
  const [testing, setTesting] = useState(false)
  const [autoCheck, setAutoCheck] = useState<boolean | null>(null)
  const [updateMessage, setUpdateMessage] = useState('')
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    if (!open) return
    let disposed = false
    if (api) {
      api
        .getAutoCheckUpdates()
        .then((value) => {
          if (!disposed) setAutoCheck(value)
        })
        .catch(() => {
          if (!disposed) setAutoCheck(true)
        })
    }
    return () => {
      disposed = true
    }
  }, [open, api])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, onClose])

  const persistAi = (patch: Partial<AiSettings>) => {
    setAi(writeAiSettings(patch))
  }

  const testModels = async () => {
    if (!api || testing) return
    setTesting(true)
    setAiStatus(ai.provider === 'cloud' ? '正在请求云端接口…' : '正在连接本机模型服务…')
    try {
      const requestOptions = aiRequestOptions(ai)
      const rows = await api.listLocalAiModels(requestOptions.endpoint, {
        apiKey: requestOptions.apiKey,
        allowRemote: requestOptions.allowRemote,
      })
      setModels(rows)
      if (rows.length) {
        if (!rows.includes(ai.model)) {
          persistAi({ model: rows[0] })
        }
        setAiStatus(`连接成功，发现 ${rows.length} 个视觉模型。`)
      } else {
        setAiStatus(
          ai.provider === 'cloud'
            ? '接口已连通，但模型列表为空。请确认该 API 提供的是 OpenAI 兼容的视觉模型。'
            : '服务已连接，但没有可用视觉模型。试试 `ollama pull llava`。',
        )
      }
    } catch (reason) {
      setModels([])
      const message = reason instanceof Error ? reason.message : String(reason)
      setAiStatus(`连接失败：${message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')}`)
    } finally {
      setTesting(false)
    }
  }

  const checkNow = async () => {
    if (!api || checking) return
    setChecking(true)
    setUpdateMessage('正在检查更新…')
    try {
      const result = await api.checkForUpdates()
      setUpdateMessage(
        result.ok && result.version
          ? `发现新版本 v${result.version}，正在后台下载。`
          : result.message || '当前已是最新版本。',
      )
    } catch (reason) {
      setUpdateMessage(
        reason instanceof Error ? reason.message : '检查更新失败。',
      )
    } finally {
      setChecking(false)
    }
  }

  if (!open) return null

  return createPortal(
    <div
      className="dialog-overlay settings-overlay"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="dialog-card settings-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dialog-head">
          <div>
            <span className="eyebrow">SETTINGS / 设置</span>
            <h2 id="settings-title">设置</h2>
            <p>外观、引导、本地模型与更新偏好。全部保存在本机。</p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭设置">
            ×
          </button>
        </div>

        <section className="settings-section">
          <h3>外观</h3>
          <div className="settings-row">
            <span className="settings-label">主题</span>
            <div className="settings-segmented">
              <button
                type="button"
                className={theme === 'dark' ? 'is-active' : ''}
                onClick={() => onThemeChange('dark')}
              >
                深色
              </button>
              <button
                type="button"
                className={theme === 'light' ? 'is-active' : ''}
                onClick={() => onThemeChange('light')}
              >
                浅色
              </button>
            </div>
          </div>
        </section>

        <section className="settings-section">
          <h3>界面与引导</h3>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={showWorkflowBar}
              onChange={(event) => onToggleWorkflowBar(event.target.checked)}
            />
            <span>
              <strong>显示「拉片流程」条</strong>
              <small>工作区顶部的六步进度与「下一步」按钮</small>
            </span>
          </label>
          <div className="settings-row">
            <span className="settings-label">新手引导</span>
            <button
              type="button"
              className="secondary-button compact"
              onClick={() => {
                onClose()
                onReplayTour()
              }}
              disabled={!canStartTour}
              title={canStartTour ? '重新播放分区域高亮的界面引导' : '打开工程后可用'}
            >
              <Compass size={13} weight="regular" />
              重播界面引导
            </button>
          </div>
        </section>

        <section className="settings-section">
          <h3>视觉模型（AI 分析）</h3>
          <div className="settings-row settings-provider-row">
            <span className="settings-label">接口类型</span>
            <div className="settings-segmented">
              <button
                type="button"
                className={ai.provider === 'local' ? 'is-active' : ''}
                onClick={() => {
                  const nextProvider: AiProviderKind = 'local'
                  const swapEndpoint =
                    ai.endpoint === DEFAULT_CLOUD_ENDPOINT
                      ? DEFAULT_LOCAL_ENDPOINT
                      : ai.endpoint
                  persistAi({ provider: nextProvider, endpoint: swapEndpoint })
                  setModels([])
                  setAiStatus('')
                }}
              >
                本机服务
              </button>
              <button
                type="button"
                className={ai.provider === 'cloud' ? 'is-active' : ''}
                onClick={() => {
                  const nextProvider: AiProviderKind = 'cloud'
                  const swapEndpoint =
                    ai.endpoint === DEFAULT_LOCAL_ENDPOINT
                      ? DEFAULT_CLOUD_ENDPOINT
                      : ai.endpoint
                  persistAi({ provider: nextProvider, endpoint: swapEndpoint })
                  setModels([])
                  setAiStatus('')
                }}
              >
                云端接口（API Key）
              </button>
            </div>
          </div>
          <div className="settings-grid">
            <label className="settings-field">
              <span>服务地址</span>
              <input
                value={ai.endpoint}
                onChange={(event) => persistAi({ endpoint: event.target.value })}
                placeholder={
                  ai.provider === 'cloud'
                    ? 'https://api.openai.com/v1（或任意 OpenAI 兼容地址）'
                    : 'http://127.0.0.1:11434'
                }
              />
            </label>
            {ai.provider === 'cloud' ? (
              <label className="settings-field">
                <span>API Key</span>
                <input
                  type="password"
                  value={ai.apiKey}
                  onChange={(event) => persistAi({ apiKey: event.target.value })}
                  placeholder="sk-…（只保存在本机）"
                  autoComplete="off"
                />
              </label>
            ) : null}
            <label className="settings-field">
              <span>视觉模型</span>
              <select
                value={ai.model}
                onChange={(event) => persistAi({ model: event.target.value })}
              >
                <option value="">
                  {models.length ? '请选择' : '尚未读取'}
                </option>
                {models.map((row) => (
                  <option key={row} value={row}>
                    {row}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="secondary-button compact"
              onClick={() => void testModels()}
              disabled={testing}
            >
              {testing ? '连接中…' : '测试连接'}
            </button>
          </div>
          {aiStatus ? <p className="settings-status">{aiStatus}</p> : null}
          {ai.provider === 'cloud' ? (
            <p className="settings-warning">
              已选云端接口：分析时镜头代表帧会通过你的 API Key 发送给该服务商；请自行确认服务商的隐私条款。API Key 只保存在本机。
            </p>
          ) : (
            <p className="settings-help">
              本机模式素材不出电脑。以 Ollama 为例：安装后运行{' '}
              <code>ollama serve</code>，再拉一个支持图片输入的视觉模型（如{' '}
              <code>ollama pull llava</code>），地址保持默认即可。想要更强效果可切到「云端接口」填入你的 API Key。
            </p>
          )}
        </section>

        <section className="settings-section">
          <h3>更新</h3>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={autoCheck === true}
              disabled={autoCheck === null}
              onChange={async (event) => {
                const next = event.target.checked
                setAutoCheck(next)
                if (api) await api.setAutoCheckUpdates(next)
              }}
            />
            <span>
              <strong>启动时自动检查更新</strong>
              <small>发现新版本后按 blockmap 增量下载，完成前不打扰使用</small>
            </span>
          </label>
          <div className="settings-row">
            <span className="settings-label">当前版本</span>
            <span className="settings-value">v{version}</span>
            <button
              type="button"
              className="secondary-button compact"
              onClick={() => void checkNow()}
              disabled={checking}
            >
              {checking ? '检查中…' : '立即检查更新'}
            </button>
            <button
              type="button"
              className="ghost-button compact"
              onClick={() =>
                window.open(
                  'https://github.com/JiuZhang-9/cineboard/releases/latest',
                )
              }
            >
              打开 Release 页
            </button>
          </div>
          {updateMessage ? (
            <p className="settings-status">{updateMessage}</p>
          ) : null}
        </section>

        <section className="settings-section">
          <h3>工程数据</h3>
          <div className="settings-row">
            <span className="settings-label">当前工程</span>
            {projectDir ? (
              <>
                <span className="settings-value settings-path" title={projectDir}>
                  {projectDir}
                </span>
                {onShowProjectDir ? (
                  <button
                    type="button"
                    className="secondary-button compact"
                    onClick={onShowProjectDir}
                  >
                    打开文件夹
                  </button>
                ) : null}
              </>
            ) : (
              <span className="settings-value">未打开工程</span>
            )}
          </div>
          <p className="settings-help">
            工程目录内：<code>shots/</code> 代表帧、<code>captures/</code>{' '}
            截帧、<code>exports/</code> 导出结果。整个目录可以复制或移动。
          </p>
        </section>

        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
