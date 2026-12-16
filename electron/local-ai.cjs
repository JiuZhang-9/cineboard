'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const DEFAULT_ENDPOINT = 'http://127.0.0.1:11434';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ANALYSIS_FIELDS = ['shotSize', 'cameraMove', 'tags', 'notes'];

function normalizeEndpoint(value = DEFAULT_ENDPOINT, options = {}) {
  let url;
  try {
    url = new URL(String(value || DEFAULT_ENDPOINT).trim());
  } catch {
    throw new Error('模型服务地址无效，请输入例如 http://127.0.0.1:11434');
  }
  const hostname = url.hostname.toLowerCase();
  const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('模型服务地址只支持 http / https');
  }
  if (!loopback && !options.allowRemote) {
    throw new Error('为保护素材，本机模式只允许连接回环地址；要使用云端接口，请在设置里切换到「云端接口」并填写 API Key');
  }
  if (!loopback && !String(options.apiKey || '').trim()) {
    throw new Error('连接云端接口需要先填写 API Key');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('模型服务地址不能包含账号、查询参数或锚点');
  }
  const pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  return `${url.origin}${pathname}`;
}

function authHeaders(apiKey) {
  const key = String(apiKey || '').trim();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

function cleanText(value, maxLength) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, maxLength)
    : '';
}

function parseAnalysis(content) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('模型没有返回分析内容');
  }
  const text = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('模型返回的不是有效 JSON');
  let value;
  try {
    value = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error('模型返回的 JSON 无法解析，请重试');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('模型分析结果必须是 JSON 对象');
  }
  const result = {};
  const shotSize = cleanText(value.shotSize, 80);
  const cameraMove = cleanText(value.cameraMove, 80);
  const notes = cleanText(value.notes, 4000);
  if (shotSize) result.shotSize = shotSize;
  if (cameraMove) result.cameraMove = cameraMove;
  if (notes) result.notes = notes;
  if (Array.isArray(value.tags)) {
    const tags = [...new Set(value.tags.map((tag) => cleanText(tag, 40)).filter(Boolean))].slice(0, 20);
    if (tags.length) result.tags = tags;
  }
  if (!Object.keys(result).length) throw new Error('模型结果中没有可用的拉片字段');
  return result;
}

function buildAnalysisPrompt(shot, index) {
  const known = {
    shotSize: cleanText(shot.shotSize, 80),
    cameraMove: cleanText(shot.cameraMove, 80),
    tags: Array.isArray(shot.tags) ? shot.tags.slice(0, 20) : [],
  };
  return `你是专业电影拉片助手。只根据这张镜头代表帧分析第 ${index + 1} 个镜头，不要编造画面外情节或人物身份。
已有标注：${JSON.stringify(known)}
请返回且只返回一个 JSON 对象，格式：
{"shotSize":"远景/全景/中景/近景/特写等","cameraMove":"固定/推/拉/摇/移/跟/升降/手持等；单帧不能确定时留空","tags":["不超过8个画面内容标签"],"notes":"简洁描述构图、主体、光线、色彩与可见动作，不超过250字"}
不要推测运镜，不要输出 Markdown，不要增加其他字段。`;
}

async function fetchWithTimeout(url, options, timeoutMs, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('模型响应超时，请确认服务正在运行');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readError(response) {
  let detail = '';
  try {
    const body = await response.text();
    try {
      const parsed = JSON.parse(body);
      detail = parsed.error?.message || parsed.error || parsed.message || '';
    } catch {
      detail = body;
    }
  } catch {
    // The HTTP status is still actionable when the response has no readable body.
  }
  return cleanText(String(detail), 300);
}

async function listLocalModels(endpoint = DEFAULT_ENDPOINT, options = {}) {
  const base = normalizeEndpoint(endpoint, options);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('当前运行环境不支持模型请求');
  const response = await fetchWithTimeout(`${base}/v1/models`, {
    headers: { Accept: 'application/json', ...authHeaders(options.apiKey) },
  }, 8000, fetchImpl);
  if (!response.ok) {
    const detail = await readError(response);
    throw new Error(`无法读取模型列表（HTTP ${response.status}）${detail ? `：${detail}` : ''}`);
  }
  const body = await response.json();
  const rows = Array.isArray(body) ? body : body.data || body.models || [];
  return rows.map((row) => typeof row === 'string' ? row : row?.id || row?.name || row?.model)
    .filter((name) => typeof name === 'string' && name.trim())
    .map((name) => name.trim());
}

function imageMime(filePath, buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (['.jpg', '.jpeg'].includes(ext)) return 'image/jpeg';
  throw new Error('视觉分析仅支持 PNG 或 JPEG 代表帧');
}

async function analyzeShot(options) {
  const base = normalizeEndpoint(options.endpoint || DEFAULT_ENDPOINT, options);
  const model = cleanText(options.model, 200);
  if (!model) throw new Error('请先在设置里选择视觉模型');
  if (!options.imagePath) throw new Error('请先为当前镜头设置代表帧');
  const stat = await fs.stat(options.imagePath);
  if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_IMAGE_BYTES) {
    throw new Error('代表帧不存在、为空或超过 20 MB');
  }
  const image = await fs.readFile(options.imagePath);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('当前运行环境不支持模型请求');
  const response = await fetchWithTimeout(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...authHeaders(options.apiKey),
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      stream: false,
      max_tokens: 1000,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: buildAnalysisPrompt(options.shot || {}, options.index || 0) },
          { type: 'image_url', image_url: { url: `data:${imageMime(options.imagePath, image)};base64,${image.toString('base64')}` } },
        ],
      }],
    }),
  }, options.timeoutMs || 180000, fetchImpl);
  if (!response.ok) {
    const detail = await readError(response);
    throw new Error(`视觉模型分析失败（HTTP ${response.status}）${detail ? `：${detail}` : ''}`);
  }
  const body = await response.json();
  const message = body.choices?.[0]?.message || body.message;
  const content = Array.isArray(message?.content)
    ? message.content.map((part) => part?.text || '').join('')
    : message?.content;
  return parseAnalysis(content);
}

module.exports = {
  ANALYSIS_FIELDS,
  DEFAULT_ENDPOINT,
  analyzeShot,
  buildAnalysisPrompt,
  listLocalModels,
  normalizeEndpoint,
  parseAnalysis,
};
