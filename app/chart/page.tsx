'use client';
import { useEffect, useState } from 'react';
import BirthForm from '@/components/BirthForm';
import ChartBoard from '@/components/ChartBoard';
import InsightPanel, { emptyPanel, type PanelState, type ReadingContext } from '@/components/InsightPanel';
import { useNatalReport, type Report } from '@/components/NatalReport';
import { generateChart } from '@/lib/ziwei/algorithm';
import { BRANCHES } from '@/lib/ziwei/constants';
import { loadReading, preferredReadingProvider, saveReading } from '@/lib/reading-client';
import type { BirthInfo, ZiweiChart } from '@/lib/ziwei/types';

type Snapshot = {
  birthInfo: BirthInfo;
  chart?: ZiweiChart;
  panel?: PanelState;
  context?: ReadingContext;
  report?: Report;
};
type OpenChart = { chart: ZiweiChart; saved?: Snapshot; id?: string };
const action = 'rounded-md border px-3 py-1.5 text-sm disabled:opacity-50';

function ChartReader({ entry, close }: { entry: OpenChart; close: () => void }) {
  const { chart, saved } = entry;
  const [id, setId] = useState(entry.id);
  const [panel, setPanel] = useState<PanelState>(() => ({
    ...emptyPanel, ...saved?.panel, provider: saved?.panel?.provider ?? preferredReadingProvider(),
  }));
  const [context, setContext] = useState<ReadingContext>(saved?.context || {
    view: 'mingpan', year: new Date().getFullYear(),
  });
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const reportState = useNatalReport(chart.birthInfo, saved?.report);
  const birth = chart.birthInfo;
  const title = [birth.name, birth.year + '-' + birth.month + '-' + birth.day, BRANCHES[birth.hour] + '时', birth.gender === 'male' ? '男' : '女'].filter(Boolean).join(' · ');
  function update(changes: Partial<PanelState>) {
    setPanel(prev => ({ ...prev, ...changes }));
    setNotice('');
  }
  function select(changes: Partial<ReadingContext>) {
    setNotice('');
    setContext(prev => ({ ...prev, star: undefined, siHua: undefined, siHuaView: undefined, ...changes }));
  }

  async function save() {
    setSaving(true);
    setNotice('');
    try {
      const snapshot: Snapshot = { birthInfo: birth, chart, context, panel };
      if (reportState.report?.available) snapshot.report = reportState.report;
      const savedId = await saveReading('single', title, snapshot, id);
      setId(savedId);
      const url = new URL(window.location.href);
      url.searchParams.set('saved', savedId);
      window.history.replaceState(window.history.state, '', url);
      setNotice('已保存到本机档案。');
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return <main className="mx-auto max-w-7xl px-4 py-6">
    <nav className="mb-4 flex flex-wrap items-center gap-2">
      <button type="button" className={action} disabled={saving} onClick={close}>← 重新起盘</button>
      <button type="button" className={action} onClick={save}
        disabled={saving || generating || (!reportState.report && !reportState.error)}>
        {saving ? '正在保存…' : id ? '更新本机档案' : '保存到本机'}
      </button>
      <a href="/history" className={action}>本机历史</a>
      {notice && <span role="status" className="text-sm">{notice}</span>}
    </nav>
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
      <ChartBoard chart={chart} view={context.view} year={context.year}
        selectedPalaceBranch={chart.palaces.find(p => p.name === context.palace)?.branch ?? null}
        onTimeChange={(view, year) => select({ view, year: view === 'liunian' ? year : new Date().getFullYear() })}
        onPalaceSelect={p => select({ palace: p?.name })}
        onStarSelect={(star, p) => select({ palace: p.name, star: star.name })}
        onSiHuaClick={(star, siHua, siHuaView, p) => select({ palace: p.name, star, siHua, siHuaView })} />
      <InsightPanel chart={chart} context={context} panel={panel} update={update}
        reportState={reportState} onBusyChange={setGenerating} />
    </div>
  </main>;
}

export default function ChartPage() {
  const [entry, setEntry] = useState<OpenChart | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('saved');
    if (!id) return;
    let ignore = false;
    setRestoring(true);
    loadReading<Snapshot>(id, 'single').then(saved => {
      if (ignore) return;
      const chart = saved.chart?.palaces?.length === 12 && saved.chart.birthInfo
        ? saved.chart : generateChart(saved.birthInfo);
      setEntry({ id, chart, saved });
    }).catch(cause => {
      if (!ignore) setError(cause instanceof Error ? cause.message : '无法打开档案');
    }).finally(() => { if (!ignore) setRestoring(false); });
    return () => { ignore = true; };
  }, []);

  function newChart(info?: BirthInfo) {
    const url = new URL(window.location.href);
    url.searchParams.delete('saved');
    window.history.replaceState(window.history.state, '', url);
    setError('');
    setEntry(info ? { chart: generateChart(info) } : null);
  }
  if (entry) return <ChartReader entry={entry} close={() => newChart()} />;
  return <main className="mx-auto max-w-[720px] px-5 py-12">
    <nav className="mb-4 text-sm"><a href="/">首页</a><span aria-hidden="true"> / </span><a href="/history">本机历史</a></nav>
    <h1 className="mb-2 text-3xl font-semibold">紫微斗数排盘</h1>
    {restoring ? <p role="status">正在打开本机档案…</p> : <>
      {error && <p role="alert" className="my-3">{error}</p>}
      <p className="mb-6 text-sm">输入生辰生成命盘，查看本命报告或向 AI 提问。</p>
      <BirthForm onSubmit={newChart} />
    </>}
  </main>;
}
