import type { ChatMessage, Provider } from '../reading-client';
import { providerSettings } from './cloud-settings';

type ModelConfig = {
  provider: Provider;
  model: string;
  base: string;
  headers: Record<string, string>;
  configured: boolean;
  reason?: string;
};

function endpointRestriction(base: string) {
  try {
    const host = new URL(base).hostname.toLowerCase();
    if (host === 'coding.dashscope.aliyuncs.com' || /^token-plan\.[^.]+\.maas\.aliyuncs\.com$/.test(host)) {
      return '百炼编程订阅端点仅面向编程工具，请配置应用后端可用的按量 API。';
    }
  } catch { return '模型服务地址无效。'; }
}

export function modelConfig(provider: Provider): ModelConfig {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const { baseUrl: base, model, apiKey: key, authType } = providerSettings(provider);
  if (provider === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
  }
  if (key) {
    if (provider === 'anthropic' && authType === 'apiKey') headers['x-api-key'] = key;
    else headers.Authorization = 'Bearer ' + key;
  }
  let reason = endpointRestriction(base);
  if (!reason && provider === 'local-openai' && !model) {
    reason = '请在模型设置中填写本地兼容服务的模型 ID。';
  } else if (!reason && (provider === 'openai' || provider === 'anthropic') && (!model || !key)) {
    reason = '请配置 ' + (provider === 'openai' ? 'OpenAI' : 'Anthropic') + ' 兼容服务的模型与密钥。';
  }
  return { provider, headers, model, base, configured: !reason, reason };
}

type Connection = Pick<ModelConfig, 'base' | 'headers'>;
const endpoint = (config: Connection, path: string) => config.base.replace(/\/+$/, '') + path;

type OllamaMetadata = { capabilities?: string[]; remote_model?: string; remote_host?: string };
type OllamaTag = OllamaMetadata & { name: string; digest?: string };
const modelChecks = new Map<string, { result: Promise<boolean>; expires: number }>();

async function inspectOllamaModel(config: Connection, name: string) {
  const response = await fetch(endpoint(config, '/api/show'), {
    method: 'POST', headers: config.headers, body: JSON.stringify({ model: name }),
    cache: 'no-store', signal: AbortSignal.timeout(5000), redirect: 'error',
  });
  if (!response.ok) { await response.body?.cancel(); throw new Error('无法读取模型元数据'); }
  const detail = await response.json() as OllamaMetadata;
  return !detail.remote_model && !detail.remote_host && detail.capabilities?.includes('completion') === true;
}

function supportsLocalChat(config: Connection, tag: OllamaTag): Promise<boolean> {
  const key = tag.digest && config.base + '\n' + tag.digest;
  const cached = key && modelChecks.get(key);
  if (cached && cached.expires > Date.now()) return cached.result;

  const check = { expires: Infinity, result: inspectOllamaModel(config, tag.name).catch(() => {
    // Retry transient metadata failures while keeping immutable successful digest checks.
    check.expires = Date.now() + 30000;
    return false;
  }) };
  if (key) modelChecks.set(key, check);
  return check.result;
}

async function installedOllamaModels(config: Connection) {
  try {
    const response = await fetch(endpoint(config, '/api/tags'), {
      headers: config.headers, cache: 'no-store', signal: AbortSignal.timeout(3000), redirect: 'error',
    });
    if (!response.ok) { await response.body?.cancel(); throw new Error(); }
    const tags = await response.json() as { models: OllamaTag[] };
    const active = new Set(tags.models.map(m => config.base + '\n' + m.digest));
    for (const key of modelChecks.keys()) if (!active.has(key)) modelChecks.delete(key);
    const candidates = tags.models.filter(m => typeof m.name === 'string' && m.name &&
      !m.remote_model && !m.remote_host && !/[:-]cloud(?::latest)?$/i.test(m.name) &&
      (!m.capabilities?.length || m.capabilities.includes('completion')));
    const allowed = await Promise.all(candidates.map(tag => supportsLocalChat(config, tag)));
    const models = candidates.filter((_, index) => allowed[index]).map(tag => tag.name);
    return { models, reason: models.length ? undefined : 'Ollama 中尚无可用的本地对话模型。' };
  } catch { return { models: [] as string[], reason: '无法读取 Ollama 模型列表，请检查服务地址和连接。' }; }
}

export async function discoverLocalModels(provider: 'ollama' | 'local-openai', baseUrl: string, apiKey?: string):
  Promise<{ models: string[]; reason?: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
  const connection = { base: baseUrl, headers };
  if (provider === 'ollama') return installedOllamaModels(connection);
  try {
    const response = await fetch(endpoint(connection, '/models'), {
      headers, cache: 'no-store', signal: AbortSignal.timeout(4000), redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { models: [], reason: response.status === 401 || response.status === 403
        ? '服务拒绝认证，请检查 API Key。'
        : '无法读取模型列表（HTTP ' + response.status + '），可手动填写模型 ID。' };
    }
    const list = await response.json() as { data: { id?: unknown; type?: string }[] };
    // Some services include model type, while standard OpenAI-compatible lists only expose an ID.
    const nonChatTypes = ['embedding', 'embeddings', 'rerank', 'reranker', 'decision'];
    const ids = list.data.filter(item => item && !nonChatTypes.includes(item.type || '')).map(item => item.id)
      .filter((id): id is string => typeof id === 'string' && /^[^\s\p{Cc}]{1,256}$/u.test(id));
    const models = [...new Set(ids)].sort();
    return { models, reason: models.length ? undefined : '服务未列出模型，请检查服务中可供调用的模型。' };
  } catch { return { models: [], reason: '无法读取模型列表，请检查服务是否已启动及 Base URL 是否正确。' }; }
}

function preferredLocal(models: string[], configured: string) {
  return models.find(name => name === configured || name === configured + ':latest') || models[0] || '';
}

export async function publicModels() {
  const local = modelConfig('ollama');
  const { models: ollamaModels, reason } = local.configured
    ? await installedOllamaModels(local) : { models: [], reason: local.reason };
  const models = [
    { provider: 'ollama', model: preferredLocal(ollamaModels, local.model), configured: !!ollamaModels.length, reason },
    ...(['local-openai', 'openai', 'anthropic'] as const).map(provider => {
      const { model, configured, reason } = modelConfig(provider);
      return { provider, model, configured, reason };
    }),
  ];
  return { models, ollamaModels };
}

export class ReadingError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

async function* responseLines(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let end: number;
      while ((end = pending.indexOf('\n')) >= 0) {
        yield pending.slice(0, end).trimEnd();
        pending = pending.slice(end + 1);
      }
      if (done) break;
    }
    if (pending) yield pending.trimEnd();
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function* modelChunks(provider: Provider, body: ReadableStream<Uint8Array>) {
  let finished = false;
  for await (const line of responseLines(body)) {
    if (!line || (provider !== 'ollama' && !line.startsWith('data:'))) continue;
    const data = provider === 'ollama' ? line : line.slice(5).trim();
    if ((provider === 'openai' || provider === 'local-openai') && data === '[DONE]') { finished = true; break; }
    const event = JSON.parse(data);
    if (event.error || event.type === 'error') throw new ReadingError('模型在生成过程中返回错误，可重试或切换模型。', 502);
    let content: unknown;
    if (provider === 'ollama') {
      content = event.message?.content;
      finished = event.done === true;
    } else if (provider === 'anthropic') {
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') content = event.delta.text;
      finished = event.type === 'message_stop';
    } else {
      content = event.choices?.[0]?.delta?.content;
    }
    if (typeof content === 'string' && content) yield content;
    if (finished) break;
  }
  if (!finished) throw new ReadingError('模型连接提前结束，请重试。', 502);
}

export async function streamModel(provider: Provider, system: string, messages: ChatMessage[], signal: AbortSignal, requestedModel?: unknown) {
  const config = modelConfig(provider);
  if (!config.configured) throw new ReadingError(config.reason || '模型尚未配置。', 503);
  const withSystem = [{ role: 'system', content: system }, ...messages];
  const controller = new AbortController();
  const combined = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(600000)]);
  let path: string;
  let params: object;
  if (provider === 'ollama') {
    const { models, reason } = await installedOllamaModels(config);
    if (!models.length) throw new ReadingError(reason || '缺少本地模型。', 503);
    if (requestedModel !== undefined && (typeof requestedModel !== 'string' || !models.includes(requestedModel))) {
      throw new ReadingError('选择的模型不在本机已安装列表，请刷新模型列表。');
    }
    const model = typeof requestedModel === 'string' ? requestedModel : preferredLocal(models, config.model);
    path = '/api/chat';
    params = { model, messages: withSystem, stream: true };
  } else if (provider === 'anthropic') {
    path = '/v1/messages';
    params = { model: config.model, system, messages, stream: true, max_tokens: 2200 };
  } else {
    path = '/chat/completions';
    params = { model: config.model, messages: withSystem, stream: true };
  }
  let upstream: Response;
  try {
    upstream = await fetch(endpoint(config, path), {
      method: 'POST', headers: config.headers, body: JSON.stringify(params),
      signal: combined, cache: 'no-store', redirect: 'error',
    });
  } catch {
    throw new ReadingError(signal.aborted ? '本次解读已取消。' : '连接模型失败或超时。请检查模型服务是否运行、服务地址是否可达。', 503);
  }
  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel();
    if (upstream.status === 401 || upstream.status === 403) throw new ReadingError('模型服务拒绝认证，请检查服务端密钥和模型权限。', 502);
    if (upstream.status === 429) throw new ReadingError('模型服务当前限流或额度不足，请稍后重试或切换模型。', 429);
    if (upstream.status === 404) throw new ReadingError('模型或接口不存在，请检查模型名称、下载状态和服务地址。', 503);
    throw new ReadingError('模型请求失败（HTTP ' + upstream.status + '），请重试或切换模型。', 502);
  }

  const chunks = modelChunks(provider, upstream.body);
  const encoder = new TextEncoder();
  let received = false;
  let cancelled = false;
  const event = (data: string) => encoder.encode('data: ' + data + '\n\n');
  const stream = new ReadableStream<Uint8Array>({
    async pull(output) {
      try {
        const part = await chunks.next();
        if (cancelled) return;
        if (part.done) {
          if (!received) throw new ReadingError('模型返回了空回答，请重试。', 502);
          output.enqueue(event('[DONE]'));
          output.close();
        } else {
          received = true;
          output.enqueue(event(JSON.stringify({ delta: { text: part.value } })));
        }
      } catch (error) {
        controller.abort();
        if (cancelled) return;
        const message = error instanceof ReadingError ? error.message : '模型输出中断，请重试。';
        output.enqueue(event(JSON.stringify({ error: message })));
        output.close();
      }
    },
    async cancel() {
      cancelled = true;
      controller.abort();
      await chunks.return(undefined).catch(() => undefined);
    },
  });
  return new Response(stream, { headers: {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no',
  } });
}
