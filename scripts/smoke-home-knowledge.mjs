// Usage: node scripts/smoke-home-knowledge.mjs [http://127.0.0.1:3000]
// Run against a production build. The knowledge pages work without a model or report dataset.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const baseURL = process.argv[2] || 'http://127.0.0.1:3000';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
    const page = await browser.newPage({ baseURL, viewport });
    const tab = name => page.getByRole('tab', { name, exact: true });
    const panel = page.getByRole('tabpanel');
    await page.goto('/');
    await tab('排盘工具').waitFor();
    await page.getByRole('button', { name: 'AI 模型设置' }).waitFor();
    await tab('排盘工具').focus();
    await page.keyboard.press('ArrowRight');
    await tab('学习资料').press('Enter');
    await panel.locator('a[href="/knowledge"]').first().waitFor();
    assert.equal(await tab('学习资料').getAttribute('aria-selected'), 'true');
    assert.equal(new URL(page.url()).hash, '#learn');
    await tab('使用说明').click();
    assert.equal(await tab('使用说明').getAttribute('aria-selected'), 'true');
    assert.equal(await panel.count(), 1);
    await tab('学习资料').click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Unexpected horizontal scroll');

    await panel.locator('a[href="/knowledge"]').first().click();
    await page.getByRole('heading', { name: '紫微斗数知识库' }).waitFor();
    const firstStar = page.locator('a[href="/knowledge/ziwei/overview"]').first();
    await firstStar.click();
    await page.getByRole('heading', { level: 1, name: /紫微/ }).waitFor();
    const passage = page.locator('article a[href^="/library/"][href*="#"]').first();
    const destination = new URL(await passage.getAttribute('href'), baseURL);
    await Promise.all([page.waitForURL(destination.href), passage.click()]);
    const paragraph = page.locator('[id=' + JSON.stringify(destination.hash.slice(1)) + ']');
    await paragraph.waitFor();
    assert.ok((await paragraph.innerText()).trim());
    await page.goBack();
    await page.locator('a[href="/knowledge/ziwei/love"]').first().click();
    await page.getByRole('heading', { level: 1, name: /夫妻/ }).waitFor();
    await page.goBack();
    await page.locator('a[href="/knowledge/ziwei/love"]').first().waitFor();
    await page.goBack();
    await firstStar.waitFor();
    await page.goBack();
    await panel.locator('a[href="/knowledge"]').first().waitFor();
    assert.equal(await tab('学习资料').getAttribute('aria-selected'), 'true');
    await page.reload();
    await panel.locator('a[href="/library"]').first().click();
    await page.locator('a[href="/#learn"]').first().click();
    await panel.locator('a[href="/knowledge"]').first().waitFor();
    assert.equal(await tab('学习资料').getAttribute('aria-selected'), 'true');
    await page.close();
  }
  console.log('通过：手机与桌面的首页标签、知识库主星和夫妻宫、古籍、刷新与返回。');
} finally {
  await browser.close();
}
