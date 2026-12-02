// Verify the real installed release: npx tsx scripts/verify-reports.ts
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { POST } from '../app/api/report/route';
import { readLocalReport } from '../lib/server/local-report';
import { formToBirthInfo } from '../lib/ziwei/share';

async function hashFile(file: string) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file, { highWaterMark: 1024 * 1024 })) hash.update(bytes);
  return hash.digest('hex');
}

async function verify() {
  const root = path.resolve('data/interpretations-v4');
  const source = path.join(root, 'source');
  const manifestFile = path.join(source, 'MANIFEST.json');
  assert.equal(await hashFile(manifestFile), '770c64da335edfe01f9ca6a7536cc083e416a1b481782c662b6b1dcebf4fa866');
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  let charts = 0, readings = 0, rawBytes = 0;
  for (const { year, sha256, rawBytes: expectedBytes, charts: expectedCharts } of manifest.files) {
    const dir = path.join(root, String(year));
    const meta = JSON.parse(await readFile(path.join(dir, 'meta.json'), 'utf8'));
    assert.equal(await hashFile(path.join(source, 'year-' + year + '.jsonl.zst')), sha256);
    assert.equal(meta.sourceSha256, sha256);
    assert.equal(await hashFile(path.join(dir, 'offsets.bin')), meta.indexSha256);
    assert.equal(await hashFile(path.join(dir, 'reports.jsonl')), meta.rawSha256);
    assert.equal((await stat(path.join(dir, 'reports.jsonl'))).size, expectedBytes);
    assert.equal((await stat(path.join(dir, 'offsets.bin'))).size, expectedCharts * 8);
    charts += meta.charts; readings += meta.readings; rawBytes += expectedBytes;
    for (const [month, day, hour, gender] of [[1, 1, 0, 'male'], [2, new Date(Date.UTC(year, 2, 0)).getUTCDate(), 6, 'female'], [12, 31, 11, 'female']] as const) {
      const report = await readLocalReport({ year, month, day, hour, gender });
      assert.ok(report.available);
      const key = [year, String(month).padStart(2, '0'), String(day).padStart(2, '0'), hour, gender].join('-');
      assert.equal(report.key, key);
      assert.deepEqual(Object.keys(report.topics).sort(), [...manifest.topics].sort());
    }
  }
  assert.deepEqual([manifest.files.length, charts, readings, rawBytes], [77, 674976, 8774688, 56577041818]);

  const birthInfo = formToBirthInfo({ year: '2000', month: '1', day: '31', clockHour: '23', clockMinute: '30', longitude: 120,
    province: '', city: '', gender: 'male', name: '', unknownTime: false });
  const post = (birth: unknown) => POST(new Request('http://localhost/api/report', { method: 'POST', body: JSON.stringify({ birthInfo: birth }) }));
  assert.equal((await (await post(birthInfo)).json()).key, '2000-02-01-0-male');
  assert.equal((await post({ ...birthInfo, day: 30, month: 2 })).status, 400);
  assert.equal((await (await post({ ...birthInfo, year: 1949 })).json()).available, false);
  console.log('77 年磁盘文件与索引 SHA-256 检查通过，674,976 张盘、8,774,688 段解读、231 个实查样本及跨日和范围边界均通过。');
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
