import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type CloudProvider = 'openai' | 'anthropic';
type AuthType = 'apiKey' | 'bearer';
type Settings = { baseUrl: string; model: string; authType: AuthType; apiKey?: string };
type Store = Partial<Record<CloudProvider, Settings>>;

export class SettingsError extends Error {}

const defaults = { openai: 'https://api.openai.com/v1', anthropic: 'https://api.anthropic.com' };
const configFile = () => path.join(process.cwd(), 'data', 'config', 'cloud-models.json');

function environmentSettings(provider: CloudProvider): Settings {
  const prefix = provider.toUpperCase() + '_';
  const project = 'ZIWEI_' + prefix;
  const owner = ['BASE_URL', 'MODEL', 'API_KEY', 'AUTH_TOKEN'].some(key => process.env[project + key] !== undefined)
    ? project : prefix;
  const get = (key: string) => process.env[owner + key]?.trim();
  const key = get('API_KEY');
  const token = provider === 'anthropic' ? get('AUTH_TOKEN') : undefined;
  return { baseUrl: get('BASE_URL') || defaults[provider], model: get('MODEL') || '',
    authType: !key && token ? 'bearer' : 'apiKey', apiKey: key || token };
}

function readStore(): Store {
  try {
    const result = JSON.parse(readFileSync(configFile(), 'utf8'));
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error();
    for (const item of Object.values(result) as Settings[]) {
      if (!item || typeof item.baseUrl !== 'string' || typeof item.model !== 'string' ||
          !['apiKey', 'bearer'].includes(item.authType) ||
          (item.apiKey !== undefined && typeof item.apiKey !== 'string')) throw new Error();
    }
    return result;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error('无法读取本机模型设置文件。');
  }
}

function safeBase(raw: string): string {
  if (raw.length > 2048 || /[\s\\?#]/.test(raw)) throw new SettingsError('请输入纯 Base URL，不含空白、查询参数或片段。');
  let url: URL;
  try { url = new URL(raw); } catch { throw new SettingsError('请输入完整的 Base URL。'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback))) {
    throw new SettingsError('Base URL 请使用 HTTPS 或本机 HTTP 地址，且不要在地址中填写凭据。');
  }
  return url.href.replace(/\/+$/, '');
}

function sameDestination(a: Pick<Settings, 'baseUrl' | 'authType'>, b: Settings) {
  try { return a.authType === b.authType && safeBase(a.baseUrl) === safeBase(b.baseUrl); }
  catch { return false; }
}

export function cloudSettings(provider: CloudProvider, store = readStore()): Settings {
  const env = environmentSettings(provider);
  const saved = store[provider];
  if (!saved) return env;
  // An omitted key follows the environment only while it belongs to the same endpoint.
  return { ...saved, apiKey: saved.apiKey || (sameDestination(saved, env) ? env.apiKey : undefined) };
}

export function settingsSnapshot(store = readStore()) {
  const describe = (provider: CloudProvider) => {
    const { baseUrl, model, apiKey, authType } = cloudSettings(provider, store);
    let displayUrl = '';
    try { displayUrl = safeBase(baseUrl); } catch { /* Legacy env URLs may contain inline credentials. */ }
    return { baseUrl: displayUrl, model, authType, hasKey: Boolean(apiKey),
      source: store[provider] ? 'file' as const : 'environment' as const };
  };
  return { providers: { openai: describe('openai'), anthropic: describe('anthropic') } };
}

function applySettings(provider: CloudProvider, input: Record<string, unknown>, store: Store): Settings {
  if (typeof input.baseUrl !== 'string' || !input.baseUrl.trim()) throw new SettingsError('请填写 Base URL。');
  const baseUrl = safeBase(input.baseUrl.trim());
  if (typeof input.model !== 'string' || !/^[^\s\p{Cc}]{1,256}$/u.test(input.model.trim())) {
    throw new SettingsError('请填写有效的模型 ID。');
  }
  const previous = cloudSettings(provider, store);
  const authType = input.authType ?? previous.authType;
  if (authType !== 'apiKey' && !(provider === 'anthropic' && authType === 'bearer')) {
    throw new SettingsError('此服务不支持所选认证方式。');
  }
  if (input.apiKey !== undefined && typeof input.apiKey !== 'string') throw new SettingsError('密钥格式不正确。');
  const key = input.apiKey?.trim();
  if (key && !/^[\x21-\x7e]{1,8192}$/.test(key)) throw new SettingsError('密钥包含无效字符或长度超出限制。');
  const saved: Settings = { baseUrl, model: input.model.trim(), authType };
  if (key) return { ...saved, apiKey: key };
  if (!sameDestination(saved, previous) || !previous.apiKey) {
    throw new SettingsError('首次设置或更换服务地址、认证方式时，请填写对应的新密钥。');
  }
  return { ...saved, apiKey: store[provider]?.apiKey };
}

// Updates are small and synchronous: concurrent route handlers in the local server
// cannot interleave the read/modify/rename sequence or observe a partial write.
export function updateSettings(input: unknown, reset: boolean) {
  if (typeof input !== 'object' || !input || Array.isArray(input)) throw new SettingsError('模型设置格式不正确。');
  const values = input as Record<string, unknown>;
  const provider = values.provider;
  if (provider !== 'openai' && provider !== 'anthropic') throw new SettingsError('请选择支持的云端服务。');
  const store = readStore();
  if (reset && !store[provider]) return settingsSnapshot(store);
  if (reset) delete store[provider];
  else store[provider] = applySettings(provider, values, store);
  const target = configFile();
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const temporary = target + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, JSON.stringify(store), { flag: 'wx', mode: 0o600 });
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
  return settingsSnapshot(store);
}
