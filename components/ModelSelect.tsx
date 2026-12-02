'use client';
import { useEffect, useState } from 'react';
import { pickOllamaModel, preferredOllamaModel, type Provider } from '@/lib/reading-client';
import CloudModelSettings from './CloudModelSettings';

const labels: Record<Provider, string> = {
  ollama: '本机 Ollama', openai: '云端 · OpenAI 兼容', anthropic: '云端 · Anthropic',
};
type Model = { provider: Provider; model: string; configured: boolean; reason?: string };

export default function ModelSelect({ value, onChange, disabled }: {
  value: Provider; onChange: (value: Provider) => void; disabled?: boolean;
}) {
  const [models, setModels] = useState<Model[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tag, setTag] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [isLocal, setIsLocal] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setIsLocal(['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/models', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json() as { models: Model[]; ollamaModels?: string[] };
        const available = data.ollamaModels ?? [];
        const remembered = preferredOllamaModel();
        const selected = available.includes(remembered) ? remembered :
          data.models.find(m => m.provider === 'ollama' && m.configured)?.model || '';
        setModels(data.models);
        setTags(available);
        setTag(selected);
        pickOllamaModel(selected);
        setError('');
      }).catch(() => { if (!controller.signal.aborted) setError('无法读取模型配置'); });
    return () => controller.abort();
  }, [refresh]);
  return (
    <div className="reading-model">
      <div className="reading-model-controls">
        <label>解读模型
          <select aria-label="解读模型" disabled={disabled} value={value} onChange={e => {
            setNotice(''); onChange(e.target.value as Provider);
          }}>
            {(Object.keys(labels) as Provider[]).map(provider => {
              const item = models.find(m => m.provider === provider);
              return <option key={provider} value={provider} disabled={item?.configured === false}>
                {labels[provider]}{provider !== 'ollama' && item?.model ? ' · ' + item.model : ''}{item?.configured === false ? '（未就绪）' : ''}
              </option>;
            })}
          </select>
        </label>
        {isLocal && <button className="cloud-settings-open" type="button" disabled={disabled} aria-haspopup="dialog"
          onClick={() => { setNotice(''); setSettingsOpen(true); }}>云端 API 设置</button>}
      </div>
      {settingsOpen && <CloudModelSettings initialProvider={value} onClose={() => setSettingsOpen(false)}
        onSaved={provider => {
          setSettingsOpen(false);
          setRefresh(n => n + 1);
          onChange(provider);
          setNotice('云端设置已保存，将用于下一次解读。');
        }}
        onReset={(provider, ready) => {
          setSettingsOpen(false);
          setRefresh(n => n + 1);
          if (!ready && value === provider) onChange('ollama');
          setNotice('已恢复此服务的环境配置。');
        }} />}
      {value === 'ollama' && tags.length > 0 &&
        <label>本机模型
          <select aria-label="本机模型" disabled={disabled} value={tag} onChange={e => {
            setTag(e.target.value); pickOllamaModel(e.target.value);
          }}>{tags.map(name => <option key={name}>{name}</option>)}</select>
        </label>}
      {value === 'ollama' && models.some(m => m.provider === 'ollama' && !m.configured) &&
        <p>可选择已配置的云端服务，或启动你自己的 Ollama。
          <button type="button" disabled={disabled} onClick={() => setRefresh(n => n + 1)}>重新检测</button>
        </p>}
      {value !== 'ollama' && <p>发起解读时，会将盘面摘要及本次对话发送给所选云端服务。</p>}
      {models.some(model => model.provider !== 'ollama' && !model.configured) &&
        <details><summary>未就绪的云端服务</summary>
          {models.filter(model => model.provider !== 'ollama' && !model.configured).map(model =>
            <p key={model.provider}>{labels[model.provider]} · {model.reason || '请设置服务地址、模型名和密钥。'}</p>)}
        </details>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="status">{error}</p>}
    </div>
  );
}
