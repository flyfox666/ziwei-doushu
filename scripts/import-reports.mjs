// Run with Node 24+ from the project folder: node scripts/import-reports.mjs
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { constants, createZstdDecompress } from 'node:zlib';

const release = 'https://github.com/Renhuai123/ziwei-doushu/releases/download/v4.0-13d/';
const manifestHash = '770c64da335edfe01f9ca6a7536cc083e416a1b481782c662b6b1dcebf4fa866';
const root = path.resolve('data/interpretations-v4');
const source = path.join(root, 'source');
const dayMs = 86_400_000;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// The source files are about 2 MB per year. Verify before publishing each one.
async function verifiedFile(name, expected) {
  const dest = path.join(source, name);
  try {
    const bytes = await readFile(dest);
    if (sha256(bytes) === expected) return bytes;
    throw new Error('校验失败，请检查或重新下载 ' + dest);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const response = await fetch(release + name, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(name + ': HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error('下载文件校验失败 ' + name);
  const temporary = dest + '.' + process.pid + '.part';
  await writeFile(temporary, bytes);
  await rename(temporary, dest);
  return bytes;
}

async function importYear(entry, topics) {
  const { year, charts, rawBytes, sha256: hash } = entry;
  const name = 'year-' + year + '.jsonl.zst';
  await verifiedFile(name, hash);
  const target = path.join(root, String(year));
  try {
    const meta = JSON.parse(await readFile(path.join(target, 'meta.json'), 'utf8'));
    const data = await stat(path.join(target, 'reports.jsonl'));
    const index = await readFile(path.join(target, 'offsets.bin'));
    if (meta.sourceSha256 === hash && data.size === rawBytes && index.length === charts * 8 && sha256(index) === meta.indexSha256) return;
    throw new Error('已安装的数据校验失败 ' + target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const stage = await mkdtemp(path.join(root, '.import-' + year + '-'));
  const index = Buffer.alloc(charts * 8);
  const dataHash = createHash('sha256');
  const firstDay = Date.UTC(year, 0, 1);
  let remaining = Buffer.alloc(0);
  let offset = 0;
  let count = 0;

  function record(bytes) {
    const { k, y, m, d, h, g, c } = JSON.parse(bytes.toString('utf8'));
    const date = new Date(Date.UTC(y, m - 1, d));
    const key = date.toISOString().slice(0, 10) + '-' + h + '-' + g;
    if (y !== year || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d || k !== key ||
        !Number.isInteger(h) || h < 0 || h > 11 || !['male', 'female'].includes(g) ||
        Object.keys(c).length !== topics.length || !topics.every(topic => typeof c[topic] === 'string' && c[topic].length)) {
      throw new Error('数据字段或日期键异常 ' + k);
    }
    const slot = (date.getTime() - firstDay) / dayMs * 24 + h * 2 + Number(g === 'female');
    if (index.readUInt32LE(slot * 8 + 4)) throw new Error('重复键 ' + k);
    index.writeUInt32LE(offset, slot * 8);
    index.writeUInt32LE(bytes.length, slot * 8 + 4);
    offset += bytes.length + 1;
    count++;
  }

  const indexing = new Transform({
    transform(chunk, _encoding, done) {
      try {
        dataHash.update(chunk);
        const data = remaining.length ? Buffer.concat([remaining, chunk]) : chunk;
        let start = 0;
        for (let end = data.indexOf(10); end !== -1; end = data.indexOf(10, start)) {
          record(data.subarray(start, end));
          start = end + 1;
        }
        remaining = data.subarray(start);
        done(null, chunk);
      } catch (error) { done(error); }
    },
  });
  try {
    await pipeline(
      createReadStream(path.join(source, name)),
      createZstdDecompress({ chunkSize: 1 << 20, params: { [constants.ZSTD_d_windowLogMax]: 27 } }),
      indexing, createWriteStream(path.join(stage, 'reports.jsonl')),
    );
    if (remaining.length) { record(remaining); offset--; }
    if (count !== charts || offset !== rawBytes || count * topics.length !== entry.readings) {
      throw new Error('命盘数量或字节数不匹配 ' + year);
    }
    await writeFile(path.join(stage, 'offsets.bin'), index);
    await writeFile(path.join(stage, 'meta.json'), JSON.stringify({
      year, charts, readings: entry.readings, sourceSha256: hash,
      rawBytes, rawSha256: dataHash.digest('hex'), indexSha256: sha256(index),
    }));
    await rename(stage, target);
    console.log(year + ' 年已验证并安装 ' + count + ' 张命盘');
  } finally {
    // stage is a unique directory created just above, scoped under the dataset root.
    if (path.dirname(path.resolve(stage)) === root && path.basename(stage).startsWith('.import-' + year + '-')) {
      await rm(stage, { recursive: true, force: true });
    }
  }
}

await mkdir(source, { recursive: true });
const manifest = JSON.parse((await verifiedFile('MANIFEST.json', manifestHash)).toString('utf8'));
for (const entry of manifest.files) await importYear(entry, manifest.topics);
console.log(manifest.files.length + ' 年 / ' + manifest.totalCharts + ' 张命盘 / ' + manifest.totalReadings + ' 篇解读');
