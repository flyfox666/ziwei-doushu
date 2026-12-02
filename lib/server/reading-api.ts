import type { ChatMessage, Provider } from '../reading-client';
import { buildSystemPrompt, isObject, rebuildChart } from './reading-context';
import { ReadingError, streamModel } from './reading-model';

async function readBody(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== (request.headers.get('host') || new URL(request.url).host)) {
    throw new ReadingError('请从本地排盘页面发起解读。', 403);
  }
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    throw new ReadingError('请使用 JSON 请求。', 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ReadingError('缺少请求正文。');
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 512 * 1024) {
        await reader.cancel();
        throw new ReadingError('本次请求过大，请缩短问题并重试。', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
  let body: unknown;
  try { body = JSON.parse(text + decoder.decode()); } catch { throw new ReadingError('请求中的 JSON 无效。'); }
  if (!isObject(body)) throw new ReadingError('请求格式无效。');
  return body;
}

function conversation(input: unknown, pair: boolean, question: unknown): ChatMessage[] {
  if (input === undefined && pair) return conversation([{ role: 'user', content: question || '请分析双方命盘和相处方式。' }], false, null);
  if (!Array.isArray(input) || !input.length) throw new ReadingError('缺少解读问题。');
  const history: ChatMessage[] = [];
  for (const turn of input) {
    if (!isObject(turn) || (turn.role !== 'user' && turn.role !== 'assistant') || typeof turn.content !== 'string' || !turn.content.trim()) {
      throw new ReadingError('对话格式无效。');
    }
    history.push({ role: turn.role, content: turn.content.trim() });
  }
  const last = history[history.length - 1];
  if (last.role !== 'user' || last.content.length > 6000) throw new ReadingError('请提交一条 6000 字以内的问题。');
  let size = last.content.length;
  let start = history.length - 1;
  while (start > 0 && size + history[start - 1].content.length <= 8500) size += history[--start].content.length;
  if (history[start].role === 'assistant') start++;
  return history.slice(start);
}

export async function readingRequest(request: Request, pair: boolean): Promise<Response> {
  try {
    const body = await readBody(request);
    const provider: Provider = body.provider === undefined ? 'ollama' : body.provider as Provider;
    if (provider !== 'ollama' && provider !== 'anthropic' && provider !== 'openai') throw new ReadingError('未知模型服务。');
    const messages = conversation(body.messages, pair, body.question);
    const chart = rebuildChart(pair ? body.chartA : body.chart);
    const other = pair ? rebuildChart(body.chartB) : undefined;
    const prompt = await buildSystemPrompt(chart, body.context, other, body.relationship);
    return await streamModel(provider, prompt, messages, request.signal, body.ollamaModel);
  } catch (error) {
    return Response.json({ error: error instanceof ReadingError ? error.message : '解读服务暂时无法处理本次请求，请重试。' },
      { status: error instanceof ReadingError ? error.status : 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
