import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GET, POST, PUT, DELETE } from '../../app/api/settings/models/route';
import { modelConfig } from '../../lib/server/reading-model';
import { withModelTestDirectory } from '../with-model-test-directory';

const handlers = { GET, POST, PUT, DELETE };
function call(method: keyof typeof handlers, body?: object, headers: Record<string, string> = {}) {
  return handlers[method](new Request('http://localhost:3000/api/settings/models', {
    method, headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
  }));
}

async function checkLocalSettings() {
  delete process.env.OLLAMA_BASE_URL;
  delete process.env.OLLAMA_MODEL;
  delete process.env.ZIWEI_LOCAL_OPENAI_BASE_URL;
  delete process.env.ZIWEI_LOCAL_OPENAI_MODEL;
  delete process.env.ZIWEI_LOCAL_OPENAI_API_KEY;
  const defaults = (await (await call('GET')).json()).providers;
  assert.equal(defaults.ollama.baseUrl, 'http://127.0.0.1:11434');
  assert.equal(defaults['local-openai'].baseUrl, 'http://127.0.0.1:1234/v1');
  assert.equal(defaults['local-openai'].hasKey, false);
  process.env.OLLAMA_MODEL = 'env-ollama';
  const ollama = { provider: 'ollama', baseUrl: 'http://192.168.1.30:11434', model: '' };
  assert.equal((await call('PUT', ollama)).status, 200);
  assert.equal(modelConfig('ollama').base, ollama.baseUrl);
  assert.equal(modelConfig('ollama').model, '');
  for (const baseUrl of ['http://172.32.1.1', 'http://example.org', 'http://user@localhost', 'http://localhost?key=123']) {
    assert.equal((await call('PUT', { ...ollama, baseUrl })).status, 400);
  }
  assert.equal((await call('DELETE', { provider: 'ollama' })).status, 200);
  assert.equal(modelConfig('ollama').model, 'env-ollama');

  const lm = { provider: 'local-openai', baseUrl: defaults['local-openai'].baseUrl as string, model: 'local-chat' };
  assert.equal((await call('PUT', { ...lm, model: '' })).status, 400);
  assert.equal((await call('PUT', lm)).status, 200);
  assert.equal(modelConfig('local-openai').configured, true);
  assert.equal(modelConfig('local-openai').headers.Authorization, undefined);
  process.env.ZIWEI_LOCAL_OPENAI_API_KEY = 'fixture-local-env';
  const storedText = () => readFileSync(join('data', 'config', 'cloud-models.json'), 'utf8');
  const beforeProbe = storedText();
  const originalFetch = globalThis.fetch;
  const calls: { url: string; auth: string | null }[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), auth: new Headers(init?.headers).get('Authorization') });
    return Response.json({ data: [{ id: 'local-chat' }] });
  };
  try {
    const moved = { ...lm, baseUrl: 'http://model-host.local:1234/v1' };
    assert.equal((await call('POST', lm, { host: 'public.invalid', origin: 'http://public.invalid' })).status, 403);
    assert.equal((await call('POST', lm, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await call('POST', { ...lm, provider: 'openai' })).status, 400);
    assert.equal(calls.length, 0);
    assert.deepEqual(await (await call('POST', lm)).json(), { models: ['local-chat'] });
    assert.equal(calls.at(-1)?.auth, 'Bearer fixture-local-env');
    assert.equal((await call('POST', { ...lm, clearApiKey: true })).status, 200);
    assert.equal(calls.at(-1)?.auth, null);
    assert.equal((await call('POST', moved)).status, 200);
    assert.deepEqual(calls.at(-1), { url: moved.baseUrl + '/models', auth: null });
    assert.equal((await call('POST', { ...moved, apiKey: 'fixture-draft' })).status, 200);
    assert.equal(calls.at(-1)?.auth, 'Bearer fixture-draft');
    assert.equal(storedText(), beforeProbe);
  } finally { globalThis.fetch = originalFetch; }

  const keyed = await call('PUT', { ...lm, apiKey: 'fixture-local-file' });
  assert.equal(keyed.status, 200);
  assert.doesNotMatch(await keyed.text(), /fixture-local-(env|file)/);
  assert.equal((await call('PUT', { ...lm, model: 'manual-id' })).status, 200);
  assert.equal(modelConfig('local-openai').headers.Authorization, 'Bearer fixture-local-file');
  assert.equal((await call('PUT', { ...lm, clearApiKey: true })).status, 200);
  assert.equal(modelConfig('local-openai').headers.Authorization, undefined);
  assert.doesNotMatch(storedText(), /fixture-local-(env|file)/);
  assert.equal((await call('DELETE', { provider: lm.provider })).status, 200);
  assert.equal(modelConfig('local-openai').headers.Authorization, 'Bearer fixture-local-env');
  assert.equal((await call('PUT', { ...lm, baseUrl: lm.baseUrl + '/new' })).status, 200);
  assert.equal(modelConfig('local-openai').headers.Authorization, undefined);
  assert.doesNotMatch(storedText(), /fixture-local-env/);
}

async function main() {
  const config = { provider: 'openai', baseUrl: 'https://fixture.invalid/v1', model: 'page-model' };
  process.env.ZIWEI_OPENAI_BASE_URL = config.baseUrl;
  process.env.ZIWEI_OPENAI_MODEL = 'env-model';
  process.env.ZIWEI_OPENAI_API_KEY = 'fixture-env-secret';
  process.env.ZIWEI_ANTHROPIC_BASE_URL = 'https://anthropic.invalid';
  process.env.ZIWEI_ANTHROPIC_API_KEY = '';
  process.env.ZIWEI_ANTHROPIC_AUTH_TOKEN = 'fixture-auth-secret';

  const snapshot = await (await call('GET')).json();
  assert.equal(snapshot.providers.openai.source, 'environment');
  assert.equal(snapshot.providers.anthropic.authType, 'bearer');
  assert.doesNotMatch(JSON.stringify(snapshot), /fixture-(env|auth)-secret/);

  const remoteHeaders: Record<string, string>[] = [{ origin: 'https://other.invalid' }, { 'x-forwarded-for': '192.0.2.1' }];
  for (const headers of remoteHeaders) {
    assert.equal((await call('PUT', config, headers)).status, 403);
  }
  assert.equal((await call('PUT', config)).status, 200);
  assert.equal(modelConfig('openai').headers.Authorization, 'Bearer fixture-env-secret');
  assert.doesNotMatch(readFileSync(join('data', 'config', 'cloud-models.json'), 'utf8'), /fixture-env-secret/);

  const changed = { ...config, baseUrl: config.baseUrl + '/other-tenant' };
  assert.equal((await call('PUT', changed)).status, 400);
  // Rotating an environment URL must never move its key to the saved URL either.
  process.env.ZIWEI_OPENAI_BASE_URL = 'https://new-fixture.invalid/v1';
  assert.equal(modelConfig('openai').configured, false);
  const replacement = await call('PUT', { ...changed, apiKey: 'fixture-new-secret' });
  assert.equal(replacement.status, 200);
  assert.doesNotMatch(await replacement.text(), /fixture-new-secret/);
  assert.equal((await call('PUT', { ...changed, apiKey: '', model: 'another-model' })).status, 200);
  assert.equal(modelConfig('openai').headers.Authorization, 'Bearer fixture-new-secret');
  assert.equal((await call('PUT', config)).status, 400);

  const auth = { provider: 'anthropic', baseUrl: 'https://anthropic.invalid', model: 'a', authType: 'apiKey' };
  assert.equal((await call('PUT', auth)).status, 400);
  assert.equal((await call('PUT', { ...auth, apiKey: 'fixture-header-secret' })).status, 200);
  assert.equal(modelConfig('anthropic').headers['x-api-key'], 'fixture-header-secret');
  const restored = await call('DELETE', { provider: 'openai' });
  assert.equal(restored.status, 200);
  const result = await restored.json();
  assert.equal(result.providers.openai.source, 'environment');
  assert.equal(result.providers.anthropic.source, 'file');
  assert.equal(modelConfig('openai').model, 'env-model');
  assert.equal((await call('DELETE', { provider: 'anthropic' })).status, 200);
  assert.equal(modelConfig('anthropic').headers.Authorization, 'Bearer fixture-auth-secret');
  await checkLocalSettings();
  console.log('本机与云端模型设置、模型列表、密钥隔离及恢复环境配置回归通过。');
}

withModelTestDirectory(main).catch(error => { console.error(error); process.exitCode = 1; });
