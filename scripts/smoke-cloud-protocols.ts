// Run offline with: node --import tsx scripts/smoke-cloud-protocols.ts
// The real route handlers and browser stream reader communicate over two loopback HTTP servers.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { addHookAliases } from 'next/dist/server/require-hook';
import { GET as models } from '../app/api/models/route';
import { streamReading } from '../lib/reading-client';
import { discoverLocalModels } from '../lib/server/reading-model';
import { withModelTestDirectory } from './with-model-test-directory';

type Protocol = 'openai' | 'anthropic' | 'local-openai';
type Scenario = 'success' | 'truncated' | 'unauthorized';
const secrets = { openai: 'fixture-only-key-openai', anthropic: 'fixture-only-key-anthropic', 'local-openai': 'fixture-only-key-local' };
const question = '请说明两句话之间的关系。';
const pieces = ['中文分片', '与补充🪐'];
const chart = { birthInfo: { year: 1992, month: 2, day: 29, hour: 3, gender: 'male', name: 'fixture-private-name' } };
const chartB = { birthInfo: { year: 1995, month: 1, day: 31, hour: 11, gender: 'female' } };

async function readRequest(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>) {
  const server = createServer((req, res) => {
    handler(req, res).catch(error => { res.destroy(error); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}

async function sendText(res: ServerResponse, protocol: Protocol, text: string) {
  const body = protocol !== 'anthropic' ? { choices: [{ delta: { content: text } }] }
    : { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } };
  const frame = Buffer.from((protocol === 'anthropic' ? 'event: content_block_delta\r\n' : '') +
    'data: ' + JSON.stringify(body) + '\r\n\r\n');
  const boundary = frame.indexOf(Buffer.from(text)) + 1; // inside the first multibyte character
  res.write(frame.subarray(0, boundary));
  await delay(8);
  res.write(frame.subarray(boundary));
}

async function smoke() {
  // Resolve Next's boundary marker to the same module its server compiler uses.
  addHookAliases([['server-only', require.resolve('next/dist/compiled/server-only/empty.js')]]);
  const { POST: singleReading } = await import('../app/api/interpret/route');
  const { POST: pairReading } = await import('../app/api/heming/route');
  let scenario: Scenario = 'success';
  let expected: Protocol = 'openai';
  let pair = false;
  let upstreamCalls = 0;
  let serverAssertion: unknown;
  const upstream = await listen(async (req, res) => {
    if (req.url === '/api/tags') { res.end('{"models":[]}'); return; }
    if (req.method === 'GET' && req.url === '/lm/v1/models') {
      if (req.headers.authorization !== 'Bearer ' + secrets['local-openai']) { res.writeHead(401); res.end(); return; }
      res.end(JSON.stringify({ data: [
        { id: 'fixture-local-openai' }, { id: null }, { id: 'fixture-local-openai' }, { id: 'embed', type: 'embedding' },
      ] }));
      return;
    }
    upstreamCalls++;
    try {
      const body = JSON.parse(await readRequest(req));
      assert.equal(req.method, 'POST');
      const routes = { 'local-openai': '/lm/v1/chat/completions', openai: '/v1/chat/completions', anthropic: '/v1/messages' };
      assert.equal(req.url, routes[expected]);
      assert.equal(body.model, 'fixture-' + expected);
      assert.equal(body.stream, true);
      const prompt = expected === 'anthropic' ? body.system : body.messages[0].content;
      if (expected !== 'anthropic') {
        const token = expected === 'local-openai' && !pair ? undefined : 'Bearer ' + secrets[expected];
        assert.equal(req.headers.authorization, token);
        assert.equal(body.messages[0].role, 'system');
      } else {
        assert.equal(req.headers['x-api-key'], secrets.anthropic);
        assert.equal(req.headers['anthropic-version'], '2023-06-01');
        assert.ok(body.max_tokens > 0);
        assert.equal(body.messages[0].role, 'user');
      }
      assert.deepEqual(body.messages.slice(-3).map((m: { role: string }) => m.role), ['user', 'assistant', 'user']);
      assert.equal(body.messages.at(-1).content, question);
      assert.ok(prompt.includes(pair ? '乙方' : '本盘'));
      assert.ok(!prompt.includes(chart.birthInfo.name));
    } catch (error) { serverAssertion = error; throw error; }
    if (scenario === 'unauthorized') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: secrets[expected] }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    for (const text of pieces) await sendText(res, expected, text);
    if (scenario === 'success') res.write(expected !== 'anthropic' ? 'data: [DONE]\r\n\r\n'
      : 'event: message_stop\r\ndata: {"type":"message_stop"}\r\n\r\n');
    res.end();
  });

  Object.assign(process.env, {
    ZIWEI_OPENAI_BASE_URL: upstream.url + '/v1', ZIWEI_OPENAI_API_KEY: secrets.openai, ZIWEI_OPENAI_MODEL: 'fixture-openai',
    ZIWEI_LOCAL_OPENAI_BASE_URL: upstream.url + '/lm/v1', ZIWEI_LOCAL_OPENAI_API_KEY: '', ZIWEI_LOCAL_OPENAI_MODEL: 'fixture-local-openai',
    ZIWEI_ANTHROPIC_BASE_URL: upstream.url, ZIWEI_ANTHROPIC_API_KEY: secrets.anthropic, ZIWEI_ANTHROPIC_AUTH_TOKEN: '', ZIWEI_ANTHROPIC_MODEL: 'fixture-anthropic',
    OLLAMA_BASE_URL: upstream.url, OLLAMA_MODEL: 'fixture-ollama',
  });
  const outward: string[] = [];
  const application = await listen(async (req, res) => {
    const url = 'http://' + req.headers.host + req.url;
    const post = req.url === '/api/interpret' ? singleReading : pairReading;
    const result = req.url === '/api/models' ? await models() : await post(new Request(url, {
      method: 'POST', headers: { 'Content-Type': req.headers['content-type'] || '' }, body: await readRequest(req),
    }));
    const headers = Object.fromEntries(result.headers);
    outward.push(JSON.stringify(headers));
    res.writeHead(result.status, headers);
    if (result.body) {
      const reader = result.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        outward.push(decoder.decode(value, { stream: true }));
        res.write(value);
      }
      outward.push(decoder.decode());
    }
    res.end();
  });
  try {
    const list = await discoverLocalModels('local-openai', upstream.url + '/lm/v1', secrets['local-openai']);
    assert.deepEqual(list.models, ['fixture-local-openai']);
    assert.match((await discoverLocalModels('local-openai', upstream.url + '/lm/v1')).reason || '', /认证/);
    const config = await (await fetch(application.url + '/api/models')).json();
    for (const protocol of ['openai', 'anthropic', 'local-openai'] as const) {
      expected = protocol;
      assert.equal(config.models.find((row: { provider: string }) => row.provider === protocol).configured, true);
      for (const isPair of [false, true]) {
        pair = isPair;
        if (expected === 'local-openai') process.env.ZIWEI_LOCAL_OPENAI_API_KEY = pair ? secrets['local-openai'] : '';
        const payload = {
          ...(pair ? { chartA: chart, chartB, relationship: '朋友' } : { chart }),
          provider: protocol, messages: [{ role: 'user', content: '命宫怎么看？' }, { role: 'assistant', content: '可先看星曜组合。' }, { role: 'user', content: question }],
        };
        const endpoint = application.url + (pair ? '/api/heming' : '/api/interpret');
        for (const test of ['success', 'truncated', 'unauthorized'] as const) {
          scenario = test;
          const snapshots: string[] = [];
          const result = streamReading(endpoint, payload, AbortSignal.timeout(10_000), t => snapshots.push(t));
          if (test === 'success') {
            assert.equal(await result, pieces.join(''));
            assert.deepEqual(snapshots, [pieces[0], pieces.join('')]);
          } else {
            await assert.rejects(result, test === 'truncated' ? /提前结束|中断/ : /认证/);
            assert.deepEqual(snapshots, test === 'truncated' ? [pieces[0], pieces.join('')] : []);
          }
        }
      }
    }
    assert.equal(upstreamCalls, 18);
    for (const secret of Object.values(secrets)) assert.ok(!outward.join('').includes(secret), '服务端测试密钥出现在浏览器响应中');
    console.log('通过两种云端服务及本地兼容服务的单盘、合盘流式测试，已验证读取模型列表、可选密钥、中文分片、提前断流与 401。');
  } finally {
    await Promise.all([application.close(), upstream.close()]);
    if (serverAssertion) throw serverAssertion;
  }
}

withModelTestDirectory(smoke).catch(error => { console.error(error); process.exitCode = 1; });
