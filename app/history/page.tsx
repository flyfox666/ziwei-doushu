'use client';
import { useEffect, useState } from 'react';
import type { SavedSummary } from '@/lib/reading-client';

export default function ReadingHistoryPage() {
  const [records, setRecords] = useState<SavedSummary[] | null>(null);
  const [error, setError] = useState('');
  const [confirmId, setConfirmId] = useState('');
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/history', { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      setRecords(await response.json());
    }).catch(() => { if (!controller.signal.aborted) setError('读取历史失败，请刷新重试'); });
    return () => controller.abort();
  }, []);
  async function remove(id: string) {
    setDeleting(true);
    setError('');
    try {
      const response = await fetch('/api/history/' + encodeURIComponent(id), { method: 'DELETE' });
      if (!response.ok && response.status !== 404) throw new Error();
      setRecords(items => items?.filter(item => item.id !== id) ?? []);
      setConfirmId('');
    } catch { setError('删除失败，请重试'); }
    finally { setDeleting(false); }
  }
  return (
    <main className="reading-history">
      <nav><a href="/">首页</a><a href="/chart">单人排盘</a><a href="/heming">双人合盘</a></nav>
      <h1>本机历史</h1>
      {error && <p role="alert">{error}</p>}
      {records === null && !error && <p>读取中…</p>}
      {records?.length === 0 && <p>暂无记录。在单人或双人解读页点击「保存」，即可在这里重新打开。</p>}
      <ul>{records?.map(record => (
        <li key={record.id}>
          <div><a className="history-title" href={`/${record.kind === 'single' ? 'chart' : 'heming'}?saved=${record.id}`}>{record.title}</a>
            <small>{record.kind === 'single' ? '单盘' : '合盘'} · {new Date(record.updatedAt).toLocaleString('zh-CN')}</small></div>
          {confirmId !== record.id ? <button onClick={() => setConfirmId(record.id)}>删除</button> :
            <div><button disabled={deleting} onClick={() => remove(record.id)}>确认删除</button>
              <button disabled={deleting} onClick={() => setConfirmId('')}>取消</button></div>}
        </li>
      ))}</ul>
    </main>
  );
}
