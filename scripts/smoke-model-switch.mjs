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
  await page.route('**/api/models', route => route.fulfill({ json: {
    models: [
      { provider: 'ollama', model: localTags[0], configured: true },
      { provider: 'openai', model: 'test-cloud', configured: true },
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

  await page.goto('/chart');
  const date = page.locator('form select[required]');
  assert.equal(await date.count(), 3);
  for (const [i, value] of ['1956', '6', '15'].entries()) await date.nth(i).selectOption(value);
  await page.getByRole('button', { name: /立即起盘/ }).click();
  await page.getByRole('link', { name: '紫微斗数开源解读数据集 v4.0' }).waitFor();
  assert.equal(await page.getByLabel('解读主题').locator('option').count(), 13);
  assert.equal(requests.length, 0);

  await page.getByRole('button', { name: 'AI 解读', exact: true }).click();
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
  console.log('通过：本地 13 主题报告、切换 Ollama 标签、切换云端解读。');
} finally {
  await browser.close();
}
