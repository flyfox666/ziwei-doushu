// Usage: node scripts/smoke-model-switch.mjs [http://127.0.0.1:3000]
// Requires an installed Chrome and a running site with the v4.0 report data.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const baseURL = process.argv[2] || 'http://127.0.0.1:3000';
const localTags = ['test-first:latest', 'test-second:latest'];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ baseURL });
  const requests = [];
  const settings = {
    openai: { baseUrl: 'https://example.invalid/v1', model: '', hasKey: false, source: 'environment', authType: 'apiKey' },
    anthropic: { baseUrl: 'https://example.invalid', model: '', hasKey: false, source: 'environment', authType: 'apiKey' },
  };
  const settingsWrites = [];
  await page.route('**/api/settings/models', route => {
    if (route.request().method() === 'PUT') {
      const input = route.request().postDataJSON();
      settingsWrites.push(input);
      settings.openai = { baseUrl: input.baseUrl, model: input.model, hasKey: true, source: 'file', authType: 'apiKey' };
    }
    return route.fulfill({ json: { providers: settings } });
  });
  await page.route('**/api/models', route => route.fulfill({ json: {
    models: [
      { provider: 'ollama', model: localTags[0], configured: true },
      { provider: 'openai', model: settings.openai.model, configured: settings.openai.hasKey },
      { provider: 'anthropic', model: '', configured: false },
    ],
    ollamaModels: localTags,
  } }));
  await page.route('**/api/interpret', async route => {
    const payload = route.request().postDataJSON();
    requests.push(payload);
    const text = payload.provider === 'ollama' ? '本机测试回答' : '云端测试回答';
    await route.fulfill({ contentType: 'text/event-stream',
      body: 'data: ' + JSON.stringify({ delta: { text } }) + '\n\ndata: [DONE]\n\n' });
  });

  const settingsButton = page.getByRole('button', { name: '云端 API 设置', exact: true });
  const dialog = page.getByRole('dialog', { name: '云端 API 设置' });
  for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await settingsButton.waitFor();
    const box = await settingsButton.boundingBox();
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height,
      `Homepage settings must be accessible without scrolling at ${viewport.width}×${viewport.height}`);
    await settingsButton.click();
    await dialog.getByLabel(/Base URL/).waitFor();
    await dialog.getByRole('button', { name: '关闭设置' }).click();
  }
  await settingsButton.click();
  await dialog.getByLabel(/Base URL/).fill('https://fixture.invalid/v1');
  await dialog.getByLabel(/Model ID/).fill('test-cloud');
  await dialog.getByLabel(/API Key \/ Token/).fill('fixture-only');
  await dialog.getByRole('button', { name: '保存并使用' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(settingsWrites, [{ provider: 'openai', baseUrl: 'https://fixture.invalid/v1', model: 'test-cloud',
    apiKey: 'fixture-only', authType: 'apiKey' }]);

  const model = page.getByLabel('解读模型');
  await page.getByRole('navigation').getByRole('button', { name: '合盘', exact: true }).click();
  await model.locator('option', { hasText: 'test-cloud' }).waitFor({ state: 'attached' });
  assert.equal(await model.inputValue(), 'openai');
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: '立即起盘' }).click();
  const date = page.locator('form select[required]');
  await date.first().waitFor();
  assert.equal(await date.count(), 3);
  for (const [i, value] of ['1956', '6', '15'].entries()) await date.nth(i).selectOption(value);
  await page.getByRole('button', { name: /立即起盘/ }).click();
  await page.getByRole('link', { name: '紫微斗数开源解读数据集 v4.0' }).waitFor();
  assert.equal(await page.getByLabel('解读主题').locator('option').count(), 13);
  assert.equal(requests.length, 0);

  await page.getByRole('button', { name: 'AI 解读', exact: true }).click();
  await model.locator('option', { hasText: 'test-cloud' }).waitFor({ state: 'attached' });
  assert.equal(await model.inputValue(), 'openai');
  await model.selectOption('ollama');
  const local = page.getByLabel('本机模型');
  await local.waitFor();
  assert.deepEqual(await local.locator('option').allTextContents(), localTags);
  assert.equal(await local.inputValue(), localTags[0]);
  await local.selectOption(localTags[1]);
  await page.getByRole('button', { name: '解读所选盘面' }).click();
  await page.getByText('本机测试回答', { exact: true }).waitFor();
  assert.equal(requests[0].provider, 'ollama');
  assert.equal(requests[0].ollamaModel, localTags[1]);

  await page.getByLabel('解读模型').selectOption('openai');
  await local.waitFor({ state: 'detached' });
  await page.getByLabel('向 AI 提问').fill('请继续解读。');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await page.getByText('云端测试回答', { exact: true }).waitFor();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].provider, 'openai');
  assert.equal(Object.hasOwn(requests[1], 'ollamaModel'), false);
  console.log('通过：首页首屏设置、单人和合盘首选服务、本地 13 主题报告、Ollama 与云端切换。');
} finally {
  await browser.close();
}
