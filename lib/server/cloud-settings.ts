import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import path from 'node:path';
import { isReadingProvider, type Provider } from '../reading-client';

type LocalProvider = 'ollama' | 'local-openai';
type AuthType = 'apiKey' | 'bearer';
type Settings = { baseUrl: string; model: string; authType: AuthType; apiKey?: string };
type Connection = Omit<Settings, 'model'>;
type Store = Partial<Record<Provider, Settings>>;

export class SettingsError extends Error {}

const defaults = {
  ollama: 'http://127.0.0.1:11434',
  'local-openai': 'http://127.0.0.1:1234/v1',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
};
const configFile = () => path.join(process.cwd(), 'data', 'config', 'cloud-models.json');

function isLocal(provider: Provider): provider is LocalProvider {
  return provider === 'ollama' || provider === 'local-openai';
}

function environmentSettings(provider: Provider): Settings {
  if (isLocal(provider)) {
    const prefix = provider === 'ollama' ? 'OLLAMA_' : 'ZIWEI_LOCAL_OPENAI_';
    return {
      baseUrl: process.env[prefix + 'BASE_URL']?.trim() || defaults[provider],
      model: process.env[prefix + 'MODEL']?.trim() || '',
      authType: 'apiKey',
      apiKey: provider === 'local-openai' ? process.env[prefix + 'API_KEY']?.trim() || undefined : undefined,
    };
  }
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

function localNetworkHost(host: string) {
  if (isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (host.startsWith('[')) return host === '[::1]' || /^\[f[cd][0-9a-f]{2}:/.test(host);
  return /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/.test(host) ||
    /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+(?:local|localhost)$/.test(host);
}

function safeBase(raw: string, provider: Provider): string {
  if (raw.length > 2048 || /[\s\\?#]/.test(raw)) throw new SettingsError('请输入纯 Base URL，不含空白、查询参数或片段。');
  let url: URL;
  try { url = new URL(raw); } catch { throw new SettingsError('请输入完整的 Base URL。'); }
  const allowHttp = isLocal(provider) ? localNetworkHost(url.hostname) : ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || !(url.protocol === 'https:' || (url.protocol === 'http:' && allowHttp))) {
    if (isLocal(provider)) throw new SettingsError('请使用本机或局域网 HTTP 地址，或 HTTPS 地址，并单独填写密钥。');
    throw new SettingsError('Base URL 请使用 HTTPS 或本机 HTTP 地址，且不要在地址中填写凭据。');
  }
  return url.href.replace(/\/+$/, '');
}

function sameDestination(provider: Provider, a: Connection, b: Connection) {
  try { return a.authType === b.authType && safeBase(a.baseUrl, provider) === safeBase(b.baseUrl, provider); }
  catch { return false; }
}

function effectiveKey(provider: Provider, connection: Connection, env: Settings) {
  // A missing key follows the environment only for the same destination. Empty means explicitly cleared.
  return connection.apiKey ?? (sameDestination(provider, connection, env) ? env.apiKey : undefined);
}

export function providerSettings(provider: Provider, store = readStore()): Settings {
  const env = environmentSettings(provider);
  const saved = store[provider];
  if (!saved) return env;
  return { ...saved, apiKey: effectiveKey(provider, saved, env) };
}

export function settingsSnapshot(store = readStore()) {
  const describe = (provider: Provider) => {
    const { baseUrl, model, apiKey, authType } = providerSettings(provider, store);
    let displayUrl = '';
    try { displayUrl = safeBase(baseUrl, provider); } catch { /* Legacy env URLs may contain inline credentials. */ }
    return { baseUrl: displayUrl, model, authType, hasKey: Boolean(apiKey),
      source: store[provider] ? 'file' as const : 'environment' as const };
  };
  return { providers: {
    ollama: describe('ollama'), 'local-openai': describe('local-openai'),
    openai: describe('openai'), anthropic: describe('anthropic'),
  } };
}

function draftConnection(provider: Provider, input: Record<string, unknown>, store: Store): Connection {
  if (typeof input.baseUrl !== 'string' || !input.baseUrl.trim()) throw new SettingsError('请填写 Base URL。');
  const baseUrl = safeBase(input.baseUrl.trim(), provider);
  const previous = providerSettings(provider, store);
  const authType = input.authType ?? previous.authType;
  if (authType !== 'apiKey' && !(provider === 'anthropic' && authType === 'bearer')) {
    throw new SettingsError('此服务不支持所选认证方式。');
  }
  if (input.apiKey !== undefined && typeof input.apiKey !== 'string') throw new SettingsError('密钥格式不正确。');
  const key = input.apiKey?.trim();
  if (key && !/^[\x21-\x7e]{1,8192}$/.test(key)) throw new SettingsError('密钥包含无效字符或长度超出限制。');
  if (input.clearApiKey !== undefined && typeof input.clearApiKey !== 'boolean') throw new SettingsError('密钥设置格式不正确。');
  const saved: Connection = { baseUrl, authType };
  if (input.clearApiKey) {
    if (provider !== 'local-openai' || key) throw new SettingsError('清除密钥的设置与当前服务或输入的密钥冲突。');
    return { ...saved, apiKey: '' };
  }
  if (provider === 'ollama') {
    if (key) throw new SettingsError('Ollama 原生接口无需 API Key。');
    return saved;
  }
  if (key) return { ...saved, apiKey: key };
  const same = sameDestination(provider, saved, previous);
  if (provider === 'local-openai' && !same) return { ...saved, apiKey: '' };
  if (provider !== 'local-openai' && (!same || !previous.apiKey)) {
    throw new SettingsError('首次设置或更换服务地址、认证方式时，请填写对应的新密钥。');
  }
  return { ...saved, apiKey: store[provider]?.apiKey };
}

function parseInput(input: unknown) {
  if (typeof input !== 'object' || !input || Array.isArray(input)) throw new SettingsError('模型设置格式不正确。');
  const values = input as Record<string, unknown>;
  const provider = values.provider;
  if (!isReadingProvider(provider)) throw new SettingsError('请选择支持的模型服务。');
  return { provider, values } as const;
}

export function localDiscoverySettings(input: unknown) {
  const { provider, values } = parseInput(input);
  if (!isLocal(provider)) throw new SettingsError('请选择本地模型服务。');
  const draft = draftConnection(provider, values, readStore());
  return { provider, baseUrl: draft.baseUrl, apiKey: effectiveKey(provider, draft, environmentSettings(provider)) };
}

// Updates are small and synchronous: concurrent route handlers in the local server
// cannot interleave the read/modify/rename sequence or observe a partial write.
export function updateSettings(input: unknown, reset: boolean) {
  const { provider, values } = parseInput(input);
  const store = readStore();
  if (reset && !store[provider]) return settingsSnapshot(store);
  if (reset) delete store[provider];
  else {
    const model = typeof values.model === 'string' ? values.model.trim() : '';
    if ((values.model !== undefined && typeof values.model !== 'string') ||
        (!model && provider !== 'ollama') || (model && !/^[^\s\p{Cc}]{1,256}$/u.test(model))) {
      throw new SettingsError('请填写有效的模型 ID。');
    }
    store[provider] = { ...draftConnection(provider, values, store), model };
  }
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
