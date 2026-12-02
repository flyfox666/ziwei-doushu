import assert from 'node:assert/strict';
import { streamReading, type Provider } from '../../lib/reading-client';
import { discoverLocalModels, publicModels, streamModel } from '../../lib/server/reading-model';
import { withModelTestDirectory } from '../with-model-test-directory';

function byteStream(text: string, cut?: number) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (cut !== undefined) { controller.enqueue(bytes.slice(0, cut)); controller.enqueue(bytes.slice(cut)); }
      else for (const b of bytes) controller.enqueue(Uint8Array.of(b));
      controller.close();
    },
  });
}

async function main() {
  const original = globalThis.fetch;
  const payload = { chartA: {}, chartB: {}, question: '沟通方式？' };
  const chat = [{role: 'user' as const, content: '沟通方式？'}];
  try {
    for (const newline of ['\n', '\r\n']) {
      const sse = ['data: {"delta":{"text":"你好"}}', '', 'data: {"delta":{"text":"世界"}}', '', 'data: [DONE]', ''].join(newline);
      for (let split = 0; split <= Buffer.byteLength(sse); split++) {
        globalThis.fetch = async () => new Response(byteStream(sse, split));
        assert.equal(await streamReading('/api/heming', payload, new AbortController().signal, () => {}), '你好世界');
      }
    }
    // Map each provider's real wire format back to the UI without an external call.
    process.env.ZIWEI_OPENAI_MODEL = process.env.ZIWEI_ANTHROPIC_MODEL = 'fixture';
    process.env.ZIWEI_OPENAI_API_KEY = process.env.ZIWEI_ANTHROPIC_API_KEY = 'test';
    process.env.ZIWEI_OPENAI_BASE_URL = process.env.ZIWEI_ANTHROPIC_BASE_URL = process.env.OLLAMA_BASE_URL = 'http://test.invalid';
    process.env.OLLAMA_MODEL = 'another:local';
    process.env.ZIWEI_LOCAL_OPENAI_BASE_URL = 'http://test.invalid/v1';
    process.env.ZIWEI_LOCAL_OPENAI_MODEL = '';
    const tags = [{name:'demo:latest', digest:'a'}, {name:'family:cloud'}, {name:'proxy:latest', remote_host:'remote'},
      {name:'another:local', digest:'b'}, {name:'embed:latest', digest:'c'},
      {name:'broken', digest:'d', capabilities:['completion']}, {name:'remote-alias',digest:'e'}];
    const inspected: string[] = [];
    const modelList: typeof fetch = async (url, init) => {
      if (String(url).endsWith('/api/tags')) return Response.json({models: tags});
      assert.ok(String(url).endsWith('/api/show'));
      const name = JSON.parse(String(init?.body)).model;
      inspected.push(name);
      if (name === 'broken') return new Response(null, {status: 500});
      if (name === 'remote-alias') return Response.json({remote_model:'remote', capabilities:['completion']});
      return Response.json({capabilities: [name === 'embed:latest' ? 'embedding' : 'completion']});
    };
    globalThis.fetch = modelList;
    const list = await publicModels();
    assert.deepEqual(list.ollamaModels, ['demo:latest','another:local']);
    assert.equal(list.models.find(item => item.provider === 'ollama')?.model, 'another:local');
    assert.equal(list.models.find(item => item.provider === 'local-openai')?.configured, false);
    assert.deepEqual(inspected.sort(), ['another:local','broken','demo:latest','embed:latest','remote-alias']);
    await publicModels();
    assert.equal(inspected.length, 5, 'reuse metadata for unchanged digests');
    tags[0].digest = 'a2';
    tags.splice(3,1);
    const refreshed = await publicModels();
    assert.deepEqual(refreshed.ollamaModels, ['demo:latest']);
    assert.equal(refreshed.models.find(item => item.provider === 'ollama')?.model, 'demo:latest');
    assert.deepEqual((await discoverLocalModels('ollama', process.env.OLLAMA_BASE_URL)).models, refreshed.ollamaModels);
    assert.deepEqual(inspected.slice(5), ['demo:latest'], 'refresh changed digest even when name stays the same');
    await assert.rejects(() => streamModel('ollama', '', chat, new AbortController().signal, 'family:cloud'), /已安装/);
    process.env.ZIWEI_LOCAL_OPENAI_MODEL = 'local-fixture';
    const openaiStream = 'data: {"choices":[{"delta":{"content":"甲乙"}}]}\n\ndata: [DONE]\n\n';
    const upstream: Record<Provider,string> = {
      ollama: '{"message":{"content":"甲"},"done":false}\n{"message":{"content":"乙"},"done":true}\n',
      openai: openaiStream,
      'local-openai': openaiStream,
      anthropic: 'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"甲乙"}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n',
    };
    for (const provider of Object.keys(upstream) as Provider[]) {
      globalThis.fetch = async (url, init) => {
        if (url === '/api/heming') return streamModel(provider, '盘面证据', chat, new AbortController().signal);
        assert.match(String(url), /^http:\/\/test\.invalid\//);
        if (/\/api\/(tags|show)$/.test(String(url))) return modelList(url, init);
        assert.ok(JSON.parse(String(init?.body)).stream);
        return new Response(byteStream(upstream[provider]));
      };
      assert.equal(await streamReading('/api/heming', payload, new AbortController().signal, () => {}), '甲乙');
    }
    for (const failure of ['data: {"delta":{"text":"前半"}}\n\n', 'data: {"error":"服务中断"}\n\n','data: [DONE]\n\n']) {
      globalThis.fetch = async () => new Response(byteStream(failure));
      await assert.rejects(() => streamReading('/api/heming', payload, new AbortController().signal, () => {}));
    }
    globalThis.fetch = async () => new Response(null, {status: 401});
    await assert.rejects(() => streamModel('openai', '盘面证据', chat, new AbortController().signal), /认证/);
    console.log('三种模型协议、中文分片、空回答、断流与认证错误回归通过。');
  } finally { globalThis.fetch = original; }
}
withModelTestDirectory(main).catch(error => { console.error(error); process.exitCode = 1; });
