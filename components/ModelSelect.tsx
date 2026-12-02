'use client';
import { useEffect, useState } from 'react';
import { pickOllamaModel, preferredOllamaModel, rememberReadingProvider, type Provider } from '@/lib/reading-client';
import { ModelSettingsButton, providerLabels, settingsRevisionKey } from './ModelSettings';

type Model = { provider: Provider; model: string; configured: boolean; reason?: string };

export default function ModelSelect({ value, onChange, disabled }: {
  value: Provider; onChange: (value: Provider) => void; disabled?: boolean;
}) {
  const [models, setModels] = useState<Model[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tag, setTag] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const refreshPreferences = (event: StorageEvent) => {
      if (event.key === settingsRevisionKey || event.key === 'ziwei-preferred-ollama-model' || event.key === null) {
        setRefresh(n => n + 1);
      }
    };
    window.addEventListener('storage', refreshPreferences);
    return () => window.removeEventListener('storage', refreshPreferences);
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
          data.models.find(m => m.provider === 'ollama' && m.configured)?.model || available[0] || '';
        setModels(data.models);
        setTags(available);
        setTag(selected);
        if (remembered && available.length && !available.includes(remembered)) pickOllamaModel('');
        setError('');
      }).catch(() => { if (!controller.signal.aborted) setError('无法读取模型配置'); });
    return () => controller.abort();
  }, [refresh]);
  return (
    <div className="reading-model">
      <div className="reading-model-controls">
        <label>解读模型
          <select aria-label="解读模型" disabled={disabled} value={value} onChange={e => {
            const selected = e.target.value as Provider;
            setNotice(''); rememberReadingProvider(selected); onChange(selected);
          }}>
            {(Object.keys(providerLabels) as Provider[]).map(provider => {
              const item = models.find(m => m.provider === provider);
              return <option key={provider} value={provider} disabled={item?.configured === false}>
                {providerLabels[provider]}{provider !== 'ollama' && item?.model ? ' · ' + item.model : ''}{item?.configured === false ? '（未就绪）' : ''}
              </option>;
            })}
          </select>
        </label>
        <ModelSettingsButton provider={value} disabled={disabled}
          onSaved={provider => {
            setRefresh(n => n + 1);
            onChange(provider);
            setNotice('模型设置已保存，将用于下一次解读。');
          }}
          onReset={(provider, ready) => {
            setRefresh(n => n + 1);
            if (!ready && value === provider) onChange('ollama');
            setNotice('已恢复此服务的环境配置。');
          }} />
      </div>
      {value === 'ollama' && tags.length > 0 &&
        <label>本机模型
          <select aria-label="本机模型" disabled={disabled} value={tag} onChange={e => {
            setTag(e.target.value); pickOllamaModel(e.target.value);
          }}>{tags.map(name => <option key={name}>{name}</option>)}</select>
        </label>}
      {value === 'ollama' && models.some(m => m.provider === 'ollama' && !m.configured) &&
        <p>启动 Ollama 后可以重新检测，也可以选择其他已配置的模型服务。
          <button type="button" disabled={disabled} onClick={() => setRefresh(n => n + 1)}>重新检测</button>
        </p>}
      {(value === 'openai' || value === 'anthropic') && <p>发起解读时，会将盘面摘要及本次对话发送给所选云端服务。</p>}
      {models.some(model => model.provider !== 'ollama' && !model.configured) &&
        <details><summary>未就绪的模型服务</summary>
          {models.filter(model => model.provider !== 'ollama' && !model.configured).map(model =>
            <p key={model.provider}>{providerLabels[model.provider]} · {model.reason || '请检查模型服务配置。'}</p>)}
        </details>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="status">{error}</p>}
    </div>
  );
}
