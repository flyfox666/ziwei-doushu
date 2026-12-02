'use client';
import { useEffect, useRef, useState } from 'react';
import { streamReading, type ChatMessage, type Provider } from '@/lib/reading-client';
import { TOPIC_LABEL, type TopicKey } from '@/lib/ziwei/db-analysis';
import type { ZiweiChart } from '@/lib/ziwei/types';
import ModelSelect from './ModelSelect';
import NatalReport, { ReadingText, type useNatalReport } from './NatalReport';
import type { TimeView } from './TimeNav';

export type ReadingContext = {
  view: TimeView; year: number; palace?: string; star?: string; siHua?: string; siHuaView?: TimeView;
};
export type PanelState = {
  tab: 'report' | 'ai'; reportTopic: TopicKey; aiTopic: TopicKey; provider: Provider; messages: ChatMessage[];
};
export const emptyPanel: PanelState = {
  tab: 'report', reportTopic: 'overview', aiTopic: 'overview', provider: 'ollama', messages: [],
};
const quickTopics: TopicKey[] = ['overview', 'personality', 'love', 'career', 'wealth', 'health'];
const tabClass = 'flex-1 rounded-md px-3 py-2 text-sm font-medium';
const smallButton = 'rounded-md border px-2 py-1 text-xs disabled:opacity-50';

function viewLabel(view: TimeView, year: number, chart: ZiweiChart) {
  if (view === 'liunian') return year + ' 年流年';
  if (view === 'mingpan') return '本命';
  const decade = chart.daXians[chart.currentDaXianIndex];
  return decade ? '大限 ' + decade.startAge + '–' + decade.endAge + ' 岁' : '大限';
}

export default function InsightPanel({ chart, context, panel, update, onBusyChange, reportState }: {
  chart: ZiweiChart; context: ReadingContext; panel: PanelState;
  update: (changes: Partial<PanelState>) => void; onBusyChange: (busy: boolean) => void;
  reportState: ReturnType<typeof useNatalReport>;
}) {
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<{ question: string; answer: string } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<{ question: string; topic: TopicKey; context: ReadingContext } | null>(null);
  const active = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const loading = !!pending;

  useEffect(() => () => {
    const controller = active.current;
    active.current = null;
    controller?.abort();
  }, []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [pending, panel.messages, panel.tab]);

  const period = viewLabel(context.view, context.year, chart);
  const chosenStar = context.star && (context.star + (context.siHua ? '化' + context.siHua : ''));
  const selected = [context.palace, chosenStar].filter(Boolean).join(' · ');
  const selectedPeriod = context.siHuaView && context.siHuaView !== context.view
    ? viewLabel(context.siHuaView, context.year, chart) + '四化' : '';
  const scope = [period, selected, selectedPeriod].filter(Boolean).join(' · ');

  async function ask(question: string, topic: TopicKey, selection: ReadingContext = context, isRetry = false) {
    if (!question.trim() || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const text = isRetry ? question : '【' + scope + '】' + question.trim();
    const history: ChatMessage[] = [...panel.messages, { role: 'user', content: text }];
    update({ aiTopic: topic });
    setPending({ question: text, answer: '' });
    setInput('');
    setRetry(null);
    setError('');
    onBusyChange(true);
    try {
      const answer = await streamReading('/api/interpret', {
        provider: panel.provider, chart, messages: history.slice(-31), context: { ...selection, topic },
      }, controller.signal, answer => {
        if (!controller.signal.aborted) setPending({ question: text, answer });
      });
      if (!controller.signal.aborted) update({ messages: [...history, { role: 'assistant', content: answer }] });
    } catch (cause) {
      if (active.current === controller) {
        setError(controller.signal.aborted ? '已停止生成。' : cause instanceof Error ? cause.message : '解读失败');
        setRetry({ question: text, topic, context: selection });
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(null);
        onBusyChange(false);
      }
    }
  }

  return <section aria-label="命盘解读" className="flex flex-col h-[min(44rem,80dvh)] min-h-0 min-w-0 rounded-xl border overflow-hidden card-glass"
    style={{ background: 'var(--bg-card)', color: 'var(--tx-1)', borderColor: 'var(--bdr-med)' }}>
    <div className="flex-shrink-0 flex gap-1 border-b p-2" style={{ borderColor: 'var(--bdr)' }}>
      {(['report', 'ai'] as const).map(tab => <button type="button" key={tab} className={tabClass} aria-pressed={panel.tab === tab}
        style={{ background: panel.tab === tab ? 'var(--ac-bg)' : undefined, color: panel.tab === tab ? 'var(--ac-dim)' : undefined }}
        onClick={() => update({ tab })}>{tab === 'report' ? '本命报告' : 'AI 解读'}</button>)}
    </div>
    {panel.tab === 'report' ? <NatalReport source={reportState} topic={panel.reportTopic} onTopic={reportTopic => update({ reportTopic })} /> : <>
      <div className="px-3 pt-2 space-y-2">
        <ModelSelect value={panel.provider} onChange={provider => update({ provider })} disabled={loading} />
        <div className="flex flex-wrap gap-1">
          {quickTopics.map(topic => <button key={topic} type="button" disabled={loading} className={smallButton}
            onClick={() => ask('请解读' + TOPIC_LABEL[topic] + '，说明相关宫位和星曜。', topic)}>{TOPIC_LABEL[topic]}</button>)}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-xs">
          <span>当前盘面 · {scope}</span>
          <button type="button" disabled={loading} className={smallButton}
            onClick={() => ask('请结合盘面解读' + (selected || period) + '。', panel.aiTopic)}>解读所选盘面</button>
        </div>
      </div>
      <div ref={log} className="flex-1 overflow-y-auto overscroll-contain min-h-0 space-y-4 px-4 py-3">
        {panel.messages.map((msg, i) => <div key={i}>
          <p className="text-xs font-semibold" style={{ color: 'var(--ac-dim)' }}>{msg.role === 'user' ? '提问' : 'AI 解读'}</p>
          <ReadingText text={msg.content} />
        </div>)}
        {pending && <div><p className="text-sm">{pending.question}</p><p className="my-1 text-xs" role="status">正在生成…</p>
          <ReadingText text={pending.answer} /></div>}
        {error && <div role="alert" className="text-sm">{error} {retry &&
          <button type="button" className={smallButton} onClick={() => ask(retry.question, retry.topic, retry.context, true)}>重试</button>}</div>}
      </div>
      <form className="flex-shrink-0 flex items-center gap-2 border-t p-3" onSubmit={event => {
        event.preventDefault();
        void ask(input, panel.aiTopic);
      }}>
        <input aria-label="向 AI 提问" className="min-w-0 flex-1 rounded border px-2 py-2 text-sm" type="text" maxLength={2000}
          placeholder="输入问题，或选择上方主题" disabled={loading} value={input} onChange={e => setInput(e.target.value)}
          style={{ background: 'var(--bg-1)' }} />
        {loading ? <button type="button" className={smallButton} onClick={() => active.current?.abort()}>停止</button>
          : <button type="submit" className={smallButton} disabled={!input.trim()}>发送</button>}
      </form>
    </>}
  </section>;
}
