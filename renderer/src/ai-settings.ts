export type AiProviderKind = 'local' | 'cloud'

export type AiSettings = {
  provider: AiProviderKind
  endpoint: string
  apiKey: string
  model: string
}

export const AI_PROVIDER_KEY = 'cineboard.localAi.provider'
export const AI_ENDPOINT_KEY = 'cineboard.localAi.endpoint'
export const AI_API_KEY_STORAGE = 'cineboard.localAi.apiKey'
export const AI_MODEL_KEY = 'cineboard.localAi.model'

export const DEFAULT_LOCAL_ENDPOINT = 'http://127.0.0.1:11434'
export const DEFAULT_CLOUD_ENDPOINT = 'https://api.openai.com/v1'

const PROVIDERS: AiProviderKind[] = ['local', 'cloud']

export function readAiSettings(): AiSettings {
  let provider = (localStorage.getItem(AI_PROVIDER_KEY) || '') as AiProviderKind
  if (!PROVIDERS.includes(provider)) provider = 'local'
  return {
    provider,
    endpoint: localStorage.getItem(AI_ENDPOINT_KEY) || DEFAULT_LOCAL_ENDPOINT,
    apiKey: localStorage.getItem(AI_API_KEY_STORAGE) || '',
    model: localStorage.getItem(AI_MODEL_KEY) || '',
  }
}

export function writeAiSettings(patch: Partial<AiSettings>): AiSettings {
  const next = { ...readAiSettings(), ...patch }
  if (!PROVIDERS.includes(next.provider)) next.provider = 'local'
  localStorage.setItem(AI_PROVIDER_KEY, next.provider)
  localStorage.setItem(AI_ENDPOINT_KEY, next.endpoint)
  localStorage.setItem(AI_API_KEY_STORAGE, next.apiKey)
  localStorage.setItem(AI_MODEL_KEY, next.model)
  return next
}

/**
 * 传给主进程的请求参数：云端接口要求携带 API Key，
 * 本机（回环）服务则不需要，也保持素材不出本机。
 */
export function aiRequestOptions(settings: AiSettings): {
  endpoint: string
  apiKey: string
  allowRemote: boolean
} {
  const cloud = settings.provider === 'cloud'
  return {
    endpoint: settings.endpoint,
    apiKey: cloud ? settings.apiKey : '',
    allowRemote: cloud,
  }
}
