/**
 * Regression for #90. Diagnosis and responsive-height proposal: @maryjeck.
 * Exercise the real generated-chart page and components without the private AI API.
 * SSR/CSS checks do not replace the multi-viewport browser scroll regression.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import ChartBoard from '../../components/ChartBoard';
import InsightPanel, { emptyPanel, type PanelState } from '../../components/InsightPanel';
import TimeNav from '../../components/TimeNav';
import { generateChart } from '../../lib/ziwei/algorithm';

Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);
const chart = generateChart({ year: 1990, month: 6, day: 15, hour: 4, gender: 'male' });
const source = readFileSync(new URL('../../app/chart/page.tsx', import.meta.url), 'utf8');
const output = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const exports: { default?: () => React.ReactElement } = {};
let stateIndex = 0;
let restoredPanel: PanelState | undefined;
const stubRequire = (name: string) => {
  if (name === 'react') return { ...React, useState: (initial: unknown) => {
    const i = stateIndex++;
    const saved = { panel: restoredPanel, context: { view: 'liunian', year: 1999 },
      report: { available: true, topics: { overview: '已保存的固定报告' } } };
    return React.useState(i === 0 ? { chart, saved } : initial);
  } };
  if (name === '@/components/ChartBoard') return { default: ChartBoard };
  if (name === '@/components/InsightPanel') return { default: InsightPanel, emptyPanel };
  if (name === '@/components/TimeNav') return { default: TimeNav };
  if (name === '@/components/BirthForm') return { default: () => null };
  if (name === '@/lib/ziwei/algorithm') return { generateChart };
  return require(name);
};
new Function('require', 'exports', output)(stubRequire, exports);
assert.ok(exports.default);
const html = renderToStaticMarkup(React.createElement(exports.default));
assert.equal((html.match(/>本命<\/button>/g) ?? []).length, 1,
  'generated chart must expose exactly one natal/time navigation, owned by ChartBoard');
const panelClass = html.match(/class="([^"]*card-glass[^"]*)"/g)?.find(x => x.includes('flex-col')) ?? '';
assert.ok(panelClass.includes('h-[min(44rem,80dvh)]'), 'panel must have a viewport-bounded height');
assert.ok(panelClass.includes('min-h-0') && panelClass.includes('min-w-0'));
assert.match(html, /class="[^"]*overflow-y-auto[^"]*overscroll-contain[^"]*min-h-0/,
  'report must remain the scrollable flex child');
assert.equal((html.match(/class="flex-shrink-0 /g) ?? []).length, 2,
  'report tabs and theme selector must remain visible');
assert.match(html, /已保存的固定报告/);
assert.match(html, /本机历史/);
assert.match(html, /<option value="parents">父母长辈/);

stateIndex = 0;
restoredPanel = { ...emptyPanel, tab: 'ai', messages: [{ role: 'assistant', content: '已保存的回答' }] };
const chat = renderToStaticMarkup(React.createElement(exports.default));
assert.match(chat, /已保存的回答/);
assert.match(chat, /1999 年流年/);
assert.match(chat, /向 AI 提问/);
assert.match(chat, /class="[^"]*overflow-y-auto[^"]*overscroll-contain[^"]*min-h-0/);
assert.equal((chat.match(/class="flex-shrink-0 /g) ?? []).length, 2,
  'chat tabs and composer remain outside the scrollable history');
console.log('Chart displays saved local reports, annual view and chat in bounded panels');
