'use client';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import BirthForm, { type BirthFormState } from '@/components/BirthForm';
import ModelSelect from '@/components/ModelSelect';
import { streamReading, saveReading, loadReading, preferredReadingProvider, type ChatMessage, type Provider } from '@/lib/reading-client';
import { pairRequest, RELATIONSHIPS, type Relationship, type PairSnapshot } from '@/lib/ziwei/pair-reading';
import { useTheme } from '@/components/ThemeProvider';

// ─── AiContent 渲染器（与 InsightPanel 一致）────────────────
function AiContent({ text, streaming }: { text: string; streaming?: boolean }) {
  const lines = text.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {lines.map((line, i) => {
        const sectionMatch = line.match(/^\*\*【(.+?)】\*\*$/);
        if (sectionMatch) {
          return (
            <div key={i} style={{ paddingTop: i === 0 ? 0 : '14px', paddingBottom: '4px' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ac)', letterSpacing: '0.04em' }}>
                【{sectionMatch[1]}】
              </span>
            </div>
          );
        }
        if (line.trim() === '') return <div key={i} style={{ height: '4px' }} />;
        const parts = line.split(/\*\*(.+?)\*\*/);
        return (
          <div key={i} style={{ fontSize: '13px', lineHeight: 1.75, color: 'var(--tx-2)' }}>
            {parts.map((part, j) =>
              j % 2 === 0
                ? part
                : <strong key={j} style={{ fontWeight: 500, color: 'var(--tx-0)' }}>{part}</strong>
            )}
          </div>
        );
      })}
      {streaming && (
        <span style={{
          display: 'inline-block', width: '7px', height: '13px',
          background: 'var(--ac)', opacity: 0.5, borderRadius: '2px',
          animation: 'pulse 1s ease-in-out infinite',
          verticalAlign: 'middle', marginLeft: '2px',
        }} />
      )}
    </div>
  );
}

export default function HemingPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [formA, setFormA] = useState<BirthFormState | null>(null);
  const [formB, setFormB] = useState<BirthFormState | null>(null);
  const [relationship, setRelationship] = useState<Relationship>('感情');
  const [provider, setProvider] = useState<Provider>('ollama');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState<{question: string; text: string} | null>(null);
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState<string>();
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [restoring, setRestoring] = useState(true);
  const active = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const followup = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    const id = new URLSearchParams(window.location.search).get('saved');
    if (id) {
      loadReading<PairSnapshot>(id, 'pair').then(data => {
        if (!mounted) return;
        if (!data.formA || !data.formB || !Array.isArray(data.messages)) throw new Error();
        setFormA(data.formA);
        setFormB(data.formB);
        setProvider(data.provider ?? preferredReadingProvider());
        setRelationship(data.relationship || '感情');
        setMessages(data.messages);
        setSavedId(id);
        setSaveState('saved');
      }).catch(() => { if (mounted) setError('无法打开这条合盘记录。'); })
        .finally(() => { if (mounted) setRestoring(false); });
    } else {
      setProvider(preferredReadingProvider());
      setRestoring(false);
    }
    return () => { mounted = false; active.current?.abort(); active.current = null; };
  }, []);

  function resetReading() {
    active.current?.abort();
    active.current = null;
    revision.current++;
    setPending(null);
    setQuestion('');
    setMessages([]);
    setError('');
    setSaveState('idle');
    setSavedId(undefined);
    if (window.location.search.includes('saved=')) window.history.replaceState(null, '', window.location.pathname);
  }

  function updateForm(side: 'A' | 'B', form: BirthFormState) {
    const before = side === 'A' ? formA : formB;
    if (before && (Object.keys(form) as (keyof BirthFormState)[]).some(key => before[key] !== form[key])) resetReading();
    (side === 'A' ? setFormA : setFormB)(form);
  }

  function cancel() {
    active.current?.abort();
    active.current = null;
    setQuestion(pending?.question || '');
    setPending(null);
    setError('已停止生成。你可以修改问题后重试。');
  }

  async function runAnalysis(ask = question.trim() || '请从' + relationship + '角度分析双方的相处特点、互补之处和容易遇到的问题。') {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError('');
    try {
      const request = pairRequest([formA, formB], relationship, messages, ask, provider);
      setPending({question: ask, text: ''});
      const text = await streamReading('/api/heming', request, controller.signal, text => {
        if (active.current === controller) setPending({question: ask, text});
      });
      if (active.current !== controller) return;
      setMessages([...request.messages, {role: 'assistant', content: text}]);
      setQuestion('');
      setSaveState('idle');
    } catch (err) {
      if (active.current === controller) {
        setError(err instanceof Error ? err.message : '合盘解读失败，请重试。');
        setQuestion(ask);
      }
    } finally {
      if (active.current === controller) { active.current = null; setPending(null); }
    }
  }

  async function save() {
    if (!formA || !formB || !messages.length || saveState === 'saving') return;
    const version = revision.current;
    setSaveState('saving');
    setError('');
    try {
      const title = (formA.name || '甲方') + '与' + (formB.name || '乙方') + ' · ' + relationship + '合盘';
      const snapshot: PairSnapshot = {formA, formB, relationship, provider, messages};
      const id = await saveReading('pair', title, snapshot, savedId);
      if (revision.current !== version) return;
      setSavedId(id);
      setSaveState('saved');
    } catch {
      if (revision.current !== version) return;
      setError('保存失败，请检查本机存储后重试。');
      setSaveState('idle');
    }
  }

  const cardStyle = {
    background: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.9)',
    border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(200,160,60,0.2)'}`,
    borderRadius: '16px',
    padding: '24px',
  };

  const labelStyle = {
    fontSize: '10px', letterSpacing: '0.4em', color: 'var(--ac)', opacity: 0.7,
    marginBottom: '16px', display: 'block',
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-0)' }}>
      {/* 顶栏 */}
      <header style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: isDark ? 'rgba(2,8,16,0.88)' : 'rgba(250,245,235,0.92)',
        backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
        borderBottom: '1px solid var(--bdr)',
        display: 'flex', alignItems: 'center', padding: '0 24px', height: '52px', gap: '16px',
      }}>
        <button
          onClick={() => router.push('/')}
          style={{
            display: 'flex', alignItems: 'center', gap: '4px', fontSize: '13px',
            color: 'var(--tx-3)', background: 'none', border: 'none', cursor: 'pointer',
          }}
        >
          <span style={{ fontSize: '16px' }}>‹</span>
          <span>返回</span>
        </button>
        <div style={{ width: '1px', height: '20px', background: 'var(--bdr-med)' }} />
        <span style={{ fontSize: '12px', color: 'var(--ac)', letterSpacing: '0.2em' }}>合盘分析</span>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: '11px', color: 'var(--tx-3)' }}>感情 · 合伙 · 亲子 · 朋友</span>
      </header>

      {/* 主体 */}
      <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '32px 24px 80px' }}>

        {/* 标题 */}
        <div style={{ textAlign: 'center', marginBottom: '36px' }}>
          <div style={{ fontSize: '28px', color: 'var(--ac)', opacity: 0.15, marginBottom: '12px' }}>☯</div>
          <h1 style={{ fontSize: '22px', fontWeight: 600, letterSpacing: '0.15em', color: 'var(--tx-0)', marginBottom: '8px' }}>
            紫微合盘
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--tx-3)', lineHeight: 1.6 }}>
            输入两个人的出生信息，选择关系类型，结合双方命盘查看相处特点与建议
          </p>
        </div>

        {/* 双栏表单 */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '24px' }}
          className="heming-grid">
          {/* 甲方 */}
          <div style={cardStyle}>
            <span style={labelStyle}>甲方 — A</span>
            {!restoring && <BirthForm
              hideSubmit
              onSubmit={() => {}}
              initialData={formA || undefined} onFormSave={form => updateForm('A', form)}
            />}
          </div>

          {/* 乙方 */}
          <div style={cardStyle}>
            <span style={labelStyle}>乙方 — B</span>
            {!restoring && <BirthForm
              hideSubmit
              onSubmit={() => {}}
              initialData={formB || undefined} onFormSave={form => updateForm('B', form)}
            />}
          </div>
        </div>

        <section className="pair-reading" style={cardStyle} aria-label="合盘解读">
          <div className="pair-options">
            <label>关系类型
              <select value={relationship} onChange={e => { resetReading(); setRelationship(e.target.value as Relationship); }}>
                {RELATIONSHIPS.map(kind => <option key={kind}>{kind}</option>)}
              </select>
            </label>
            <ModelSelect value={provider} onChange={value => {setProvider(value); setSaveState('idle');}} disabled={!!pending || saveState === 'saving'} />
            <a href="/history">历史记录</a>
          </div>
          {messages.map((turn, index) => (
            <article key={index} className="pair-turn">
              <h3>{turn.role === 'user' ? '你的问题' : 'AI 合盘解读'}</h3>
              <AiContent text={turn.content} />
            </article>
          ))}
          {pending && <article className="pair-turn" role="status">
            <h3>{pending.question}</h3>
            {pending.text ? <AiContent text={pending.text} streaming /> : <p>正在对比双方命盘…</p>}
          </article>}
          {error && <p role="alert" className="pair-error">{error}</p>}
          {messages.length > 0 && <div className="pair-suggestions">
            {['双方各自更看重什么？', '两人如何处理分歧？', '可以举一个沟通场景吗？'].map(q =>
              <button key={q} disabled={!!pending || saveState === 'saving'} onClick={() => {setQuestion(q); followup.current?.focus();}}>{q}</button>)}
          </div>}
          <label className="pair-question">
            {messages.length ? '继续追问' : '想了解的问题（选填）'}
            <input ref={followup} className="input-base" value={question} maxLength={6000}
              onChange={e => setQuestion(e.target.value)} disabled={!!pending || saveState === 'saving'}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !pending && (question.trim() || !messages.length)) void runAnalysis(); }}
              placeholder={messages.length ? '输入想继续讨论的问题' : '例如，两人相处时应注意什么？'} />
          </label>
          <div className="pair-actions">
            {pending ? <button onClick={cancel}>停止生成</button> :
              <button className="primary" disabled={restoring || saveState === 'saving' || (!!messages.length && !question.trim())}
                onClick={() => void runAnalysis()}>{messages.length ? '发送追问' : '开始合盘分析'}</button>}
            {!!messages.length && !pending && <button onClick={save} disabled={saveState !== 'idle'}>
              {saveState === 'saved' ? '已保存' : saveState === 'saving' ? '保存中…' : '保存合盘'}
            </button>}
          </div>
        </section>
      </div>

      <style>{`
        .pair-options, .pair-actions, .pair-suggestions { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
        .pair-options label { color: var(--tx-2); font-size: 14px; }
        .pair-options select { margin-left: 8px; padding: 7px; color: var(--tx-0); background: var(--bg-card); border: 1px solid var(--bdr); border-radius: 6px; }
        .pair-options a { color: var(--ac); margin-left: auto; }
        .pair-turn { margin-top: 20px; border-top: 1px solid var(--bdr); padding-top: 15px; overflow-wrap: anywhere; }
        .pair-turn h3 { color: var(--ac); font-size: 14px; margin-bottom: 7px; }
        .pair-turn p, .pair-question { color: var(--tx-2); font-size: 14px; }
        .pair-suggestions { margin-top: 18px; }
        .pair-question { display: grid; gap: 8px; margin: 20px 0 12px; }
        .pair-reading button { background: var(--bg-1); color: var(--tx-0); border: 1px solid var(--bdr); padding: 8px 12px; border-radius: 8px; }
        .pair-reading button.primary { color: white; background: #935b15; border-color: #935b15; }
        .pair-reading button:disabled { opacity: .55; }
        .pair-error { color: var(--tx-1); padding: 10px; margin-top: 12px; border-left: 3px solid #ba6542; }

        @media (max-width: 680px) {
          .heming-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>
    </div>
  );
}
