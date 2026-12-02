import { publicModels } from '@/lib/server/reading-model';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return Response.json(await publicModels(), { headers: { 'Cache-Control': 'no-store' } });
}
