import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const host = request.headers.get('host') ?? '';
  let allowed = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
  const origin = request.headers.get('origin');
  if (origin) {
    try { allowed &&= new URL(origin).host === host; }
    catch { allowed = false; }
  }
  if (!allowed || request.headers.get('sec-fetch-site') === 'cross-site') {
    return NextResponse.json({ error: '请通过本机站点访问' }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: '/api/:path*' };
