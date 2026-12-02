'use client';
import { useEffect, useState } from 'react';
import type { BirthInfo } from '@/lib/ziwei/types';
import { TOPIC_LABEL, type TopicKey } from '@/lib/ziwei/db-analysis';

export type Report = { available: boolean; reason?: string; topics?: Record<TopicKey, string>; version?: string; key?: string };

/** Both sources use plain Markdown. Render text nodes only, including any supplied HTML. */
export function ReadingText({ text }: { text: string }) {
  return <div className="space-y-2 break-words text-sm leading-7">
    {text.split(/\r?\n/).map((line, i) => {
      if (!line.trim()) return null;
      const heading = /^#{1,6}\s+|^\*\*【/.test(line);
      const content = line.replace(/^#{1,6}\s+/, '').replace(/^[-*]\s+/, '• ');
      return <p key={i} className={heading ? 'pt-2 font-semibold' : undefined}>
        {content.split(/\*\*(.+?)\*\*/).map((part, j) => j % 2 ? <strong key={j}>{part}</strong> : part)}
      </p>;
    })}
  </div>;
}

export function useNatalReport(birth: BirthInfo, saved?: Report) {
  const [report, setReport] = useState<Report | null>(saved || null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (saved?.available && saved.topics) return;
    const controller = new AbortController();
    const { year, month, day, hour, gender } = birth;
    setReport(null);
    setError('');
    fetch('/api/report', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify({ birthInfo: { year, month, day, hour, gender } }),
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.reason || result.error || '本地解读读取失败');
      if (!controller.signal.aborted) setReport(result);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '本地解读读取失败');
    });
    return () => controller.abort();
  }, [birth, saved, attempt]);
  return { report, error, retry: () => setAttempt(n => n + 1) };
}

export default function NatalReport({ source, topic, onTopic }: {
  source: ReturnType<typeof useNatalReport>; topic: TopicKey; onTopic: (key: TopicKey) => void;
}) {
  const { error, report, retry } = source;
  const topicText = report?.topics?.[topic];
  return <>
    <div className="flex-shrink-0 px-4 pt-2 pb-3">
      <label className="flex items-center gap-2 text-sm">解读主题
        <select className="min-w-0 flex-1 rounded border px-2 py-1" style={{ background: 'var(--bg-card)', borderColor: 'var(--bdr)' }}
          value={topic} onChange={e => onTopic(e.target.value as TopicKey)}>
          {(Object.keys(TOPIC_LABEL) as TopicKey[]).map(key => <option key={key} value={key}>{TOPIC_LABEL[key]}</option>)}
        </select>
      </label>
    </div>
    <div key={topic} className="flex-1 overflow-y-auto overscroll-contain min-h-0 px-4 pb-4">
      {error ? <div role="alert">{error} <button type="button" className="underline" onClick={retry}>重试</button></div>
        : !report ? <p role="status">正在读取本地解读…</p>
        : !report.available ? <p role="status">{report.reason || '本地数据集中暂无此盘的解读。'}</p>
        : topicText ? <ReadingText text={topicText} /> : <p>该主题暂无解读。</p>}
      {report?.available && <p className="mt-5 border-t pt-3 text-xs" style={{ color: 'var(--tx-2)', borderColor: 'var(--bdr)' }}>
        固定报告使用 v4.0 发布时的星曜亮度规则，个别描述可能与当前盘面不同。<br />
        <a className="underline" href="https://github.com/Renhuai123/ziwei-doushu/releases/tag/v4.0-13d" target="_blank" rel="noreferrer">紫微斗数开源解读数据集 v4.0</a> · 王多鱼AI
      </p>}
    </div>
  </>;
}
