import { randomUUID } from 'node:crypto';
import { missingReading, readingHistory } from '@/lib/server/reading-history';

export const dynamic = 'force-dynamic';

export function GET() {
  const records = readingHistory().prepare('SELECT id,kind,title,updatedAt FROM readings ORDER BY updatedAt DESC, id').all();
  return Response.json(records, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json({ error: '请提交 JSON' }, { status: 415 });
  }
  const body = await request.json().catch(() => null);
  if (!body || !['single', 'pair'].includes(body.kind) || typeof body.title !== 'string' ||
      !body.title.trim() || body.title.length > 300 || !body.snapshot ||
      typeof body.snapshot !== 'object' || Array.isArray(body.snapshot) ||
      (body.id !== undefined && typeof body.id !== 'string')) {
    return Response.json({ error: '保存内容无效' }, { status: 400 });
  }
  const snapshot = JSON.stringify(body.snapshot);
  if (Buffer.byteLength(snapshot) > 8 * 1024 * 1024) {
    return Response.json({ error: '这份对话超过 8 MB，暂时无法保存' }, { status: 413 });
  }
  const db = readingHistory();
  const updatedAt = Date.now();
  const id = body.id ?? randomUUID();
  if (body.id !== undefined) {
    const result = db.prepare('UPDATE readings SET title=?,snapshot=?,updatedAt=? WHERE id=? AND kind=?')
      .run(body.title.trim(), snapshot, updatedAt, id, body.kind);
    if (!result.changes) return missingReading();
  } else {
    db.prepare('INSERT INTO readings(id,kind,title,snapshot,updatedAt) VALUES(?,?,?,?,?)')
      .run(id, body.kind, body.title.trim(), snapshot, updatedAt);
  }
  return Response.json({ id, updatedAt }, { status: body.id === undefined ? 201 : 200 });
}
