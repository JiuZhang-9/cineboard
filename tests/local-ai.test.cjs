'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  analyzeShot,
  listLocalModels,
  normalizeEndpoint,
  parseAnalysis,
} = require('../electron/local-ai.cjs');

test('normalizeEndpoint accepts only local HTTP services and normalizes /v1', () => {
  assert.equal(normalizeEndpoint('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434');
  assert.equal(normalizeEndpoint('http://localhost:1234'), 'http://localhost:1234');
  assert.throws(() => normalizeEndpoint('https://example.com'), /回环地址/);
  assert.throws(() => normalizeEndpoint('http://192.168.1.20:11434'), /回环地址/);
  assert.throws(() => normalizeEndpoint('http://user:secret@localhost:11434'), /不能包含账号/);
});

test('normalizeEndpoint allows https cloud endpoints only with an API key', () => {
  assert.equal(
    normalizeEndpoint('https://api.example.com/v1/', { allowRemote: true, apiKey: 'sk-test' }),
    'https://api.example.com',
  );
  assert.throws(
    () => normalizeEndpoint('https://api.example.com', { allowRemote: true }),
    /API Key/,
  );
  assert.throws(
    () => normalizeEndpoint('https://api.example.com', { apiKey: 'sk-test' }),
    /云端接口/,
  );
});

test('cloud mode sends the API key as a Bearer header to OpenAI-compatible endpoints', async (t) => {
  const headersSeen = [];
  const server = http.createServer(async (req, res) => {
    headersSeen.push({ url: req.url, authorization: req.headers.authorization || '' });
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'vision-large' }] }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const endpoint = `http://127.0.0.1:${address.port}`;
  const rows = await listLocalModels(endpoint, { apiKey: 'sk-secret', allowRemote: true });
  assert.deepEqual(rows, ['vision-large']);
  assert.equal(headersSeen[0].authorization, 'Bearer sk-secret');
});

test('parseAnalysis extracts validated fields from fenced JSON', () => {
  assert.deepEqual(parseAnalysis('```json\n{"shotSize":"中景","cameraMove":"","tags":["室内","室内","人物"],"notes":"侧光。"}\n```'), {
    shotSize: '中景',
    tags: ['室内', '人物'],
    notes: '侧光。',
  });
  assert.throws(() => parseAnalysis('not json'), /有效 JSON/);
  assert.throws(() => parseAnalysis('{"unknown":1}'), /没有可用/);
});

test('local AI client lists models and analyzes a real PNG through an OpenAI-compatible loopback server', async (t) => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, body });
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'qwen3-vl:4b' }] }));
      return;
    }
    if (req.url === '/v1/chat/completions') {
      res.end(JSON.stringify({ choices: [{ message: { content: '{"shotSize":"近景","tags":["测试"],"notes":"本地分析"}' } }] }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const endpoint = `http://127.0.0.1:${address.port}`;
  assert.deepEqual(await listLocalModels(endpoint), ['qwen3-vl:4b']);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cineboard-ai-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const imagePath = path.join(dir, 'frame.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  await fs.writeFile(imagePath, png);
  const result = await analyzeShot({ endpoint, model: 'qwen3-vl:4b', imagePath, shot: {}, index: 2 });
  assert.deepEqual(result, { shotSize: '近景', tags: ['测试'], notes: '本地分析' });
  const request = JSON.parse(requests[1].body);
  assert.equal(request.model, 'qwen3-vl:4b');
  assert.match(request.messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
  assert.match(request.messages[0].content[0].text, /第 3 个镜头/);
});
