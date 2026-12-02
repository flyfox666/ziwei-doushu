export type Provider = 'ollama' | 'local-openai' | 'openai' | 'anthropic';

export function isReadingProvider(value: unknown): value is Provider {
  return value === 'ollama' || value === 'local-openai' || value === 'openai' || value === 'anthropic';
}
export type ChatMessage = { role: 'user' | 'assistant'; content: string };
export type ReadingKind = 'single' | 'pair';
export type SavedSummary = { id: string; title: string; kind: ReadingKind; updatedAt: number };

const modelKey = 'ziwei-preferred-ollama-model';
let sessionModel = '';
const providerKey = 'ziwei-preferred-reading-provider';
let sessionProvider: Provider = 'ollama';

export function rememberReadingProvider(provider: Provider): void {
  if (typeof window === 'undefined') return;
  sessionProvider = provider;
  try { window.localStorage.setItem(providerKey, provider); } catch { /* Retain it for this tab. */ }
}

export function preferredReadingProvider(): Provider {
  if (typeof window === 'undefined') return 'ollama';
  try {
    const value = window.localStorage.getItem(providerKey) ?? sessionProvider;
    return isReadingProvider(value) ? value : 'ollama';
  } catch { return sessionProvider; }
}

export function pickOllamaModel(model: string) {
  sessionModel = model;
  try { localStorage.setItem(modelKey, model); } catch { /* The tab still remembers the selection. */ }
}

export function preferredOllamaModel() {
  try { return localStorage.getItem(modelKey) ?? sessionModel; } catch { return sessionModel; }
}

async function responseError(response: Response) {
  const body = await response.json().catch(() => null);
  return new Error(typeof body?.error === 'string' ? body.error : `请求失败（${response.status}）`);
}

export async function streamReading(
  path: string, payload: object, signal: AbortSignal, onText: (accumulated: string) => void,
): Promise<string> {
  const selected = 'provider' in payload && payload.provider === 'ollama' ? preferredOllamaModel() : '';
  const response = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(selected ? { ...payload, ollamaModel: selected } : payload), signal,
  });
  if (!response.ok) throw await responseError(response);
  if (!response.body) throw new Error('模型未返回数据流');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let answer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split('\n');
      pending = done ? '' : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') {
          if (!answer.trim()) throw new Error('模型返回了空回答，请重试');
          return answer;
        }
        const event = JSON.parse(data);
        if (event.error) throw new Error(String(event.error));
        if (typeof event.delta?.text === 'string') {
          answer += event.delta.text;
          onText(answer);
        }
      }
      if (done) throw new Error('回答传输中断，请重试');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function saveReading(kind: ReadingKind, title: string, snapshot: object, id?: string): Promise<string> {
  const response = await fetch('/api/history', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, title, snapshot, id }),
  });
  if (!response.ok) throw await responseError(response);
  return (await response.json()).id;
}

export async function loadReading<T>(id: string, kind: ReadingKind): Promise<T> {
  const response = await fetch('/api/history/' + encodeURIComponent(id), { cache: 'no-store' });
  if (!response.ok) throw await responseError(response);
  const record = await response.json();
  if (record.kind !== kind) throw new Error('历史记录类型不匹配，请从本机历史重新打开');
  return record.snapshot as T;
}
