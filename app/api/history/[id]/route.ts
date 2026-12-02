import { missingReading, readingHistory } from '@/lib/server/reading-history';

type Context = { params: Promise<{ id: string }> };
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  const row = readingHistory().prepare('SELECT * FROM readings WHERE id=?').get(id);
  if (!row) return missingReading();
  return Response.json({ ...row, snapshot: JSON.parse(String(row.snapshot)) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params;
  const result = readingHistory().prepare('DELETE FROM readings WHERE id=?').run(id);
  return result.changes ? new Response(null, { status: 204 }) : missingReading();
}
