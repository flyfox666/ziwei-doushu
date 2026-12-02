'use client';

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  pickOllamaModel, preferredReadingProvider, rememberReadingProvider, type Provider,
} from '@/lib/reading-client';

type PublicSetting = {
  baseUrl: string;
  model: string;
  hasKey: boolean;
  source: 'environment' | 'file';
  authType: 'apiKey' | 'bearer';
};
type Settings = Record<Provider, PublicSetting>;
type Callbacks = {
  onSaved: (provider: Provider) => void;
  onReset: (provider: Provider, ready: boolean) => void;
};

const endpoint = '/api/settings/models';
export const settingsRevisionKey = 'ziwei-model-settings-revision';
export const providerLabels: Record<Provider, string> = {
  ollama: '本地 · Ollama',
  'local-openai': '本地 · LM Studio / 其他 OpenAI 兼容服务',
  openai: '云端 · OpenAI 兼容',
  anthropic: '云端 · Anthropic Messages',
};

const addressHints: Record<Provider, string> = {
  ollama: '填写 Ollama 的服务地址，例如 http://127.0.0.1:11434。',
  'local-openai': '在 LM Studio 中启动本地服务器，填写 API 地址（通常是 http://127.0.0.1:1234/v1）。',
  openai: '填写服务商的 API 地址，项目会自动追加 /chat/completions。',
  anthropic: '填写服务商的 API 地址，项目会自动追加 /v1/messages。',
};

async function request<T>(options: RequestInit): Promise<T> {
  const response = await fetch(endpoint, { ...options, cache: 'no-store', redirect: 'error' });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || '模型设置服务暂时无法响应。');
  return data;
}

export function ModelSettingsButton({ provider, disabled, className = 'cloud-settings-open', style, onSaved, onReset }: {
  provider?: Provider;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
} & Callbacks) {
  const [local, setLocal] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setLocal(['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname));
  }, []);
  if (!local) return null;
  return <>
    <button type="button" aria-haspopup="dialog" disabled={disabled} className={className} style={style}
      onClick={() => setOpen(true)}>AI 模型设置</button>
    {open && <ModelSettings initialProvider={provider ?? preferredReadingProvider()} onClose={() => setOpen(false)}
      onSaved={selected => {
        rememberReadingProvider(selected);
        setOpen(false);
        onSaved(selected);
      }}
      onReset={(selected, ready) => {
        if (!ready && preferredReadingProvider() === selected) rememberReadingProvider('ollama');
        setOpen(false);
        onReset(selected, ready);
      }} />}
  </>;
}

function ModelSettings({ initialProvider, onClose, onSaved, onReset }: {
  initialProvider: Provider;
  onClose: () => void;
} & Callbacks) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [provider, setProvider] = useState<Provider>(initialProvider);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    const controller = new AbortController();
    request<{ providers: Settings }>({ signal: controller.signal })
      .then(data => setSettings(data.providers))
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message || '无法读取模型设置。'); });
    return () => { controller.abort(); element.close(); };
  }, []);

  return createPortal(
    <dialog ref={dialog} className="cloud-model-settings" aria-labelledby="model-settings-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <div className="cloud-settings-heading">
        <h2 id="model-settings-title">AI 模型设置</h2>
        <button type="button" disabled={saving} onClick={onClose} aria-label="关闭设置">关闭</button>
      </div>
      <label>模型服务
        <select aria-label="模型服务" value={provider} disabled={saving || !settings} onChange={event => setProvider(event.target.value as Provider)}>
          {Object.entries(providerLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {settings && <SettingsForm key={provider} provider={provider} current={settings[provider]}
        saving={saving} setSaving={setSaving} onSaved={onSaved} onReset={onReset} />}
      {!settings && (error ? <p role="alert">{error}</p> : <p role="status">正在读取设置…</p>)}
    </dialog>, document.body,
  );
}

function SettingsForm({ provider, current, saving, setSaving, onSaved, onReset }: {
  provider: Provider;
  current: PublicSetting;
  saving: boolean;
  setSaving: (saving: boolean) => void;
} & Callbacks) {
  const form = useRef<HTMLFormElement>(null);
  const probe = useRef<AbortController | null>(null);
  const [model, setModel] = useState(current.model);
  const [clearKey, setClearKey] = useState(false);
  const [probing, setProbing] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const local = provider === 'ollama' || provider === 'local-openai';
  const localCompatible = provider === 'local-openai';
  useEffect(() => () => { probe.current?.abort(); }, []);

  function clearList() {
    setModels([]);
    setFeedback('');
    setError('');
  }

  async function readModels() {
    const baseUrl = form.current!.elements.namedItem('baseUrl') as HTMLInputElement;
    if (!baseUrl.reportValidity()) return;
    const fields = new FormData(form.current!);
    const controller = new AbortController();
    probe.current = controller;
    clearList();
    setProbing(true);
    try {
      const data = await request<{ models: string[] }>({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider, baseUrl: baseUrl.value,
          ...(localCompatible && { apiKey: fields.get('apiKey') || '', clearApiKey: clearKey }),
        }),
        signal: controller.signal,
      });
      setModels(data.models);
      setFeedback(data.models.length ? `已读取 ${data.models.length} 个模型。` : '服务未列出模型，可以手动填写模型名称。');
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause instanceof Error ? cause.message : '模型列表读取失败。') + ' 可以手动填写模型名称。');
    } finally {
      if (!controller.signal.aborted) setProbing(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const reset = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'reset';
    if (reset && !window.confirm('移除此服务通过页面保存的设置，并恢复环境配置？')) return;
    const payload = reset ? { provider } : {
      provider, baseUrl: fields.get('baseUrl'), model,
      ...(provider !== 'ollama' && { apiKey: fields.get('apiKey') || '', authType: fields.get('authType') || 'apiKey' }),
      ...(clearKey && { clearApiKey: true }),
    };
    setSaving(true);
    setError('');
    try {
      const { providers } = await request<{ providers: Settings }>({
        method: reset ? 'DELETE' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      // A browser override belongs to the previous settings. Let the server resolve the new default.
      if (provider === 'ollama') pickOllamaModel('');
      try { window.localStorage.setItem(settingsRevisionKey, String(Date.now())); } catch { /* Storage is optional. */ }
      if (reset) {
        const restored = providers[provider];
        onReset(provider, provider === 'ollama' || (!!restored.model && (localCompatible || restored.hasKey)));
      } else {
        onSaved(provider);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法更新模型设置。');
    } finally {
      setSaving(false);
    }
  }

  return <form ref={form} autoComplete="off" onSubmit={submit}>
    <fieldset disabled={saving || probing}>
      <label>服务地址（Base URL）
        <input name="baseUrl" type="url" required defaultValue={current.baseUrl} spellCheck={false} onChange={clearList} />
      </label>
      <small>{addressHints[provider]}</small>
      {provider === 'anthropic' && <label>认证方式
        <select name="authType" defaultValue={current.authType}>
          <option value="apiKey">API Key（x-api-key）</option>
          <option value="bearer">Bearer Token</option>
        </select>
      </label>}
      {provider !== 'ollama' && <>
        <label>{localCompatible ? '密钥（API Key，可选）' : '密钥（API Key / Token）'}
          <input type="password" name="apiKey" required={!current.hasKey && !localCompatible} disabled={clearKey}
            autoComplete="new-password" spellCheck={false} onChange={clearList}
            placeholder={clearKey ? '保存后移除密钥' : current.hasKey ? '已配置，留空沿用' : localCompatible ? '服务开启认证时填写' : '输入服务商提供的密钥'} />
        </label>
        {localCompatible && current.hasKey && <label className="model-settings-check">
          <input type="checkbox" checked={clearKey} onChange={event => { setClearKey(event.target.checked); clearList(); }} />
          清除已保存的密钥
        </label>}
        <small>{localCompatible ? '密钥保存在本机服务端。' : '密钥保存在本机服务端。更换地址或认证方式时，请重新填写密钥。'}</small>
      </>}
      {local && <div className="model-settings-lookup">
        <button type="button" onClick={readModels}>{probing ? '正在读取…' : '读取模型列表'}</button>
        {feedback && <small role="status">{feedback}</small>}
        {models.length > 0 && <label>可用模型
          <select aria-label="可用模型" value={models.includes(model) ? model : ''} onChange={event => setModel(event.target.value)}>
            <option value="" disabled>从列表中选择模型</option>
            {models.map(id => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>}
      </div>}
      <label>{provider === 'ollama' ? '默认模型（Model ID，可选）' : '模型名称（Model ID）'}
        <input name="model" required={provider !== 'ollama'} value={model} onChange={event => setModel(event.target.value)}
          spellCheck={false} placeholder={provider === 'ollama' ? '留空时自动选择已安装的模型' : localCompatible ? '输入本地服务提供的模型 ID' : '填写服务商提供的模型 ID'} />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="cloud-settings-actions">
        <button className="cloud-settings-save" type="submit" value="save">{saving ? '正在更新…' : '保存并使用'}</button>
        {current.source === 'file' && <button type="submit" value="reset" formNoValidate>恢复环境配置</button>}
      </div>
    </fieldset>
  </form>;
}
