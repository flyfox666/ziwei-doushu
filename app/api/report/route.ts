import { isReportBirth, readLocalReport } from '@/lib/server/local-report';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!isReportBirth(body?.birthInfo)) {
    return Response.json({ available: false, reason: '请提供有效的公历排盘日期、时辰序号和性别。' }, { status: 400 });
  }
  try {
    const report = await readLocalReport(body.birthInfo);
    return Response.json(report, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ available: false, reason: '读取本地解读失败，请检查数据文件和索引。' }, { status: 503 });
  }
}
