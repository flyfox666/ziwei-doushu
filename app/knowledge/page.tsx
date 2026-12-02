import Link from 'next/link';
import { ALL_STARS, getAllKnowledgeRoutes, getKnowledge, STAR_TO_SLUG } from '@/lib/seo/knowledge';
import { STAR_DESCRIPTIONS } from '@/lib/ziwei/constants';

export const metadata = {
  title: '紫微斗数知识库 · 十四主星',
  description: '按主星查阅星义、夫妻宫资料和古籍相关段落。',
};

export default function KnowledgeHomePage() {
  const routes = getAllKnowledgeRoutes();
  return (
    <main className="min-h-screen bg-[var(--bg-page)] text-[var(--tx-0)]">
      <nav aria-label="知识库导航" className="flex items-center justify-between border-b border-[var(--bdr-med)] px-6 py-4 text-sm text-[var(--ac-dim)]">
        <Link href="/#learn">← 首页 · 学习资料</Link>
        <Link href="/library">古籍库 →</Link>
      </nav>
      <div className="mx-auto max-w-5xl px-6 py-12">
        <header className="mb-8">
          <h1 className="text-3xl font-bold tracking-wide sm:text-4xl">紫微斗数知识库</h1>
          <p className="mt-3 text-sm leading-7 text-[var(--tx-2)]">
            选择一颗主星，查看星义、夫妻宫资料和相关古籍段落。共收录 {ALL_STARS.length} 颗主星、{routes.length} 篇条目。
          </p>
        </header>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ALL_STARS.map(star => (
            <li key={star} className="rounded-xl border border-[var(--bdr-med)] bg-[var(--bg-card)] p-5">
              <h2 className="text-xl font-semibold">
                <Link href={`/knowledge/${STAR_TO_SLUG[star]}/overview`} className="hover:underline">{star}</Link>
              </h2>
              <p className="mt-1 text-sm text-[var(--tx-2)]">{STAR_DESCRIPTIONS[star].keywords}</p>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-[var(--ac-dim)]">
                {routes.filter(entry => entry.star === star).map(({ slug, topic }) => {
                  const article = getKnowledge(star, topic);
                  return <Link key={topic} href={`/knowledge/${slug}/${topic}`} className="underline underline-offset-4">
                    {article.source === 'profile' ? article.topicLabel : article.palaceName + '宫 · ' + article.topicLabel}
                  </Link>;
                })}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
