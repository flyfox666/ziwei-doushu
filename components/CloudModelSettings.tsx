'use client';

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { preferredReadingProvider, rememberReadingProvider, type Provider } from '@/lib/reading-client';

type CloudProvider = Exclude<Provider, 'ollama'>;
type PublicSetting = {
  baseUrl: string;
  model: string;
  hasKey: boolean;
  source: 'environment' | 'file';
  authType: 'apiKey' | 'bearer';
};
type Settings = Record<CloudProvider, PublicSetting>;

const endpoint = '/api/settings/models';

async function requestSettings(options: RequestInit): Promise<Settings> {
  const response = await fetch(endpoint, { ...options, cache: 'no-store', redirect: 'error' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '请稍后重试。');
  return data.providers;
}

export function CloudSettingsButton({ provider, disabled, className = 'cloud-settings-open', style, onSaved, onReset }: {
  provider?: Provider;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  onSaved: (provider: CloudProvider) => void;
  onReset: (provider: CloudProvider, ready: boolean) => void;
}) {
  const [local, setLocal] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setLocal(['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname));
  }, []);
  if (!local) return null;
  return <>
    <button type="button" aria-haspopup="dialog" disabled={disabled} className={className} style={style}
      onClick={() => setOpen(true)}>云端 API 设置</button>
    {open && <CloudModelSettings initialProvider={provider ?? preferredReadingProvider()} onClose={() => setOpen(false)}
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

function CloudModelSettings({ initialProvider, onClose, onSaved, onReset }: {
  initialProvider: Provider;
  onClose: () => void;
  onSaved: (provider: CloudProvider) => void;
  onReset: (provider: CloudProvider, ready: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [provider, setProvider] = useState<CloudProvider>(initialProvider === 'anthropic' ? 'anthropic' : 'openai');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = settings?.[provider];

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    const controller = new AbortController();
    requestSettings({ signal: controller.signal })
      .then(setSettings)
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message || '无法读取云端设置。'); });
    return () => { controller.abort(); element.close(); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const reset = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'reset';
    if (reset && !window.confirm('移除此服务通过页面保存的设置，并恢复环境配置？')) return;
    const payload = reset ? { provider } : {
      provider,
      baseUrl: fields.get('baseUrl'),
      model: fields.get('model'),
      apiKey: fields.get('apiKey'),
      authType: fields.get('authType') || 'apiKey',
    };
    setBusy(true);
    setError('');
    try {
      const next = await requestSettings({
        method: reset ? 'DELETE' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (reset) onReset(provider, !!(next[provider].hasKey && next[provider].model));
      else onSaved(provider);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法更新设置。');
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <dialog ref={dialog} className="cloud-model-settings" aria-labelledby="cloud-model-settings-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="cloud-settings-heading">
        <h2 id="cloud-model-settings-title">云端 API 设置</h2>
        <button type="button" disabled={busy} onClick={onClose} aria-label="关闭设置">关闭</button>
      </div>
      <label>接口协议
        <select value={provider} disabled={busy || !settings} onChange={event => {
          setProvider(event.target.value as CloudProvider);
          setError('');
        }}>
          <option value="openai">OpenAI 兼容</option>
          <option value="anthropic">Anthropic Messages</option>
        </select>
      </label>
      {current ? <form key={provider} autoComplete="off" onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>服务地址（Base URL）
            <input name="baseUrl" type="url" required defaultValue={current.baseUrl} spellCheck={false}
              placeholder={provider === 'openai' ? 'https://服务商域名/v1' : 'https://api.anthropic.com'} />
          </label>
          <small>项目会自动追加 {provider === 'openai' ? '/chat/completions' : '/v1/messages'}。</small>
          <label>模型名称（Model ID）
            <input name="model" required defaultValue={current.model} spellCheck={false} placeholder="填写服务商提供的模型 ID" />
          </label>
          {provider === 'anthropic' && <label>认证方式
            <select name="authType" defaultValue={current.authType}>
              <option value="apiKey">API Key（x-api-key）</option>
              <option value="bearer">Bearer Token</option>
            </select>
          </label>}
          <label>密钥（API Key / Token）
            <input type="password" name="apiKey" required={!current.hasKey} autoComplete="new-password" spellCheck={false}
              placeholder={current.hasKey ? '已配置，留空沿用' : '输入服务商提供的密钥'} />
          </label>
          <small>密钥保存在本机服务端。更换地址或认证方式时，请重新填写密钥。</small>
          <div className="cloud-settings-actions">
            <button className="cloud-settings-save" type="submit" value="save">{busy ? '正在更新…' : '保存并使用'}</button>
            {current.source === 'file' && <button type="submit" value="reset" formNoValidate>恢复环境配置</button>}
          </div>
        </fieldset>
      </form> : !error && <p role="status">正在读取设置…</p>}
      {error && <p role="alert">{error}</p>}
    </dialog>, document.body,
  );
}
