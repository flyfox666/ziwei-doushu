import { open } from 'node:fs/promises';
import path from 'node:path';
import { TOPIC_LABEL, type TopicKey } from '@/lib/ziwei/db-analysis';
import type { BirthInfo } from '@/lib/ziwei/types';

type ReportBirth = Pick<BirthInfo, 'year' | 'month' | 'day' | 'hour' | 'gender'>;
export type LocalReport =
  | { available: true; topics: Record<TopicKey, string>; key: string; version: string }
  | { available: false; reason: string };

export function isReportBirth(value: unknown): value is ReportBirth {
  if (!value || typeof value !== 'object') return false;
  const { year, month, day, hour, gender } = value as ReportBirth;
  if (![year, month, day, hour].every(Number.isInteger) ||
      year < 1000 || year > 9999 || hour < 0 || hour > 11 ||
      (gender !== 'male' && gender !== 'female')) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

async function readBytes(file: string, offset: number, length: number): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const result = Buffer.allocUnsafe(length);
    let consumed = 0;
    while (consumed < length) {
      const { bytesRead } = await handle.read(result, consumed, length - consumed, offset + consumed);
      if (!bytesRead) throw new Error('本地解读文件不完整');
      consumed += bytesRead;
    }
    return result;
  } finally {
    await handle.close();
  }
}

// Use the actual date/hour that generated the chart, including any day rollover.
export async function readLocalReport(birth: ReportBirth): Promise<LocalReport> {
  if (!isReportBirth(birth)) throw new Error('无效的排盘日期、时辰或性别');
  const { year, month, day, hour, gender } = birth;
  if (year < 1950 || year > 2026) return { available: false, reason: 'v4.0 本命解读收录 1950–2026 年的排盘日期。' };
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayIndex = (date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000;
  const slot = dayIndex * 24 + hour * 2 + Number(gender === 'female');
  const key = date.toISOString().slice(0, 10) + '-' + hour + '-' + gender;
  const directory = path.join(process.cwd(), 'data', 'interpretations-v4', String(year));
  let location: Buffer;
  try {
    location = await readBytes(path.join(directory, 'offsets.bin'), slot * 8, 8);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { available: false, reason: year + ' 年的本地解读数据尚未安装。' };
    throw error;
  }
  const length = location.readUInt32LE(4);
  if (length === 0 || length > 2_000_000) throw new Error('本地解读索引异常');
  const bytes = await readBytes(path.join(directory, 'reports.jsonl'), location.readUInt32LE(0), length);
  const report = JSON.parse(bytes.toString('utf8'));
  if (report.k !== key || !Object.keys(TOPIC_LABEL).every(topic => typeof report.c?.[topic] === 'string')) {
    throw new Error('本地解读与索引不匹配');
  }
  return { available: true, key, version: 'v4.0', topics: report.c };
}
