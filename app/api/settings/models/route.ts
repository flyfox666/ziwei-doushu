import { localDiscoverySettings, SettingsError, settingsSnapshot, updateSettings } from '@/lib/server/cloud-settings';
import { discoverLocalModels } from '@/lib/server/reading-model';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };

// Next adds X-Forwarded-Host and X-Forwarded-For even for direct connections.
// Only the launcher bound to loopback is intended to administer these credentials.
function localRequest(request: Request) {
  const h = request.headers;
  const host = (h.get('host') || '').toLowerCase();
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
      h.has('forwarded') || h.has('cf-connecting-ip') || h.get('sec-fetch-site') === 'cross-site') return false;
  const forwardedHost = h.get('x-forwarded-host');
  if (forwardedHost && forwardedHost.toLowerCase() !== host) return false;
  for (const name of ['x-forwarded-for', 'x-real-ip']) {
    const address = h.get(name);
    if (address && !/^(?:127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/i.test(address.trim())) return false;
  }
  const origin = h.get('origin');
  return !origin || origin === new URL(request.url).protocol + '//' + host;
}

async function respond(request: Request) {
  if (!localRequest(request)) return Response.json({ error: '请通过本机地址管理模型设置。' }, { status: 403, headers });
  try {
    if (request.method === 'GET' || request.method === 'HEAD') return Response.json(settingsSnapshot(), { headers });
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return Response.json({ error: '请使用 JSON 提交模型设置。' }, { status: 415, headers });
    }
    if (Number(request.headers.get('content-length')) > 16384) throw new SettingsError('设置内容过长。');
    const body = await request.text();
    if (body.length > 16384) throw new SettingsError('设置内容过长。');
    let data: unknown;
    try { data = JSON.parse(body); } catch { throw new SettingsError('设置内容格式不正确。'); }
    if (request.method === 'POST') {
      const { provider, baseUrl, apiKey } = localDiscoverySettings(data);
      const { models, reason } = await discoverLocalModels(provider, baseUrl, apiKey);
      if (reason) return Response.json({ error: reason }, { status: 502, headers });
      return Response.json({ models }, { headers });
    }
    return Response.json(updateSettings(data, request.method === 'DELETE'), { headers });
  } catch (error) {
    return error instanceof SettingsError
      ? Response.json({ error: error.message }, { status: 400, headers })
      : Response.json({ error: '本机配置读写失败，请检查项目数据目录。' }, { status: 500, headers });
  }
}

export { respond as GET, respond as POST, respond as PUT, respond as DELETE };
