import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GET, PUT, DELETE } from '../../app/api/settings/models/route';
import { modelConfig } from '../../lib/server/reading-model';
import { withModelTestDirectory } from '../with-model-test-directory';

const handlers = { GET, PUT, DELETE };
function call(method: keyof typeof handlers, body?: object, headers: Record<string, string> = {}) {
  return handlers[method](new Request('http://localhost:3000/api/settings/models', {
    method, headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
  }));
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
  console.log('本机模型设置的权限、密钥保留及恢复环境配置回归通过。');
}

withModelTestDirectory(main).catch(error => { console.error(error); process.exitCode = 1; });
