import { readingRequest } from '@/lib/server/reading-api';

export const runtime = 'nodejs';

export function POST(request: Request) { return readingRequest(request, false); }
