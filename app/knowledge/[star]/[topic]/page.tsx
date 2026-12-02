import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getParagraphById, searchClassics } from '@/lib/classics';
import { ALL_TOPICS, getKnowledge, getAllKnowledgeRoutes, SLUG_TO_STAR } from '@/lib/seo/knowledge';
import { SITE_URL } from '@/lib/site';
import { STAR_DESCRIPTIONS } from '@/lib/ziwei/constants';

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllKnowledgeRoutes().map(({ slug, topic }) => ({ star: slug, topic }));
}

type PageProps = { params: Promise<{ star: string; topic: string }> };

async function articleFromParams({ params }: PageProps) {
  const { star: slug, topic: topicId } = await params;
  const topic = ALL_TOPICS.find(key => key === topicId);
  if (!Object.hasOwn(SLUG_TO_STAR, slug) || !topic) notFound();
  const data = getKnowledge(SLUG_TO_STAR[slug], topic);
  if (!data.exists) notFound();
  return { slug, data };
}

export async function generateMetadata(props: PageProps) {
  const { slug, data } = await articleFromParams(props);
  const title = `${data.title} · ${data.topicLabel} · 紫微斗数知识库`;
  const description = (data.parsed.dingdiao || data.parsed.lundian).slice(0, 160);
  const url = `${SITE_URL}/knowledge/${slug}/${data.topic}`;
  return { title, description, openGraph: { title, description, type: 'article', url }, alternates: { canonical: url } };
}

export default async function KnowledgePage(props: PageProps) {
  const { slug, data } = await articleFromParams(props);
  const { title, star, topic, parsed, source } = data;
  const routes = getAllKnowledgeRoutes();
  const otherTopics = routes.filter(entry => entry.star === star && entry.topic !== topic);
  const otherStars = routes.filter(entry => entry.star !== star && entry.topic === topic);
  const attributes = STAR_DESCRIPTIONS[star];
  const passages = source === 'profile' ? searchClassics(star, 3).flatMap(hit => {
    const context = getParagraphById(hit.paragraphId);
    return context ? [context] : [];
  }) : [];
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'Article',
    headline: title, articleSection: data.topicLabel, description: (parsed.dingdiao || parsed.lundian).slice(0, 160),
    mainEntityOfPage: `${SITE_URL}/knowledge/${slug}/${topic}`,
  };

  return (
    <main className="min-h-screen bg-[var(--bg-page)] text-[var(--tx-0)]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <nav aria-label="知识库导航" className="flex flex-wrap justify-between gap-4 border-b border-[var(--bdr-med)] px-6 py-4 text-sm text-[var(--ac-dim)]">
        <div className="flex gap-3">
          <Link href="/#learn">首页 · 学习资料</Link><span aria-hidden="true">/</span><Link href="/knowledge">紫微斗数知识库</Link>
        </div>
        <Link href="/chart">起盘 →</Link>
      </nav>
      <article className="mx-auto max-w-3xl px-6 py-10 sm:py-14">
        <header className="mb-8">
          <p className="mb-2 text-sm text-[var(--ac-dim)]">{data.topicLabel}</p>
          <h1 className="text-3xl font-bold tracking-wide sm:text-4xl">{title}</h1>
          {source === 'profile' && <p className="mt-4 text-sm leading-7 text-[var(--tx-2)]">
            五行属{attributes.element} · {attributes.nature} · {attributes.keywords}
          </p>}
          {source === 'pair' && <p className="mt-4 text-sm text-[var(--tx-2)]">摘自本项目的紫微斗数合盘资料。</p>}
        </header>
        {parsed.dingdiao && <Section title={source === 'pair' ? '传统提要' : '一句话定调'}>{parsed.dingdiao}</Section>}
        {parsed.lundian && <Section title={source === 'profile' ? '星义' : source === 'pair' ? '配偶特征' : '核心论断'}>{parsed.lundian}</Section>}
        {parsed.yiju && <Section title="命盘依据">{parsed.yiju}</Section>}
        {parsed.chuchu && <Section title="经典出处">{parsed.chuchu}</Section>}
        {passages.length > 0 && <section className="my-8">
          <h2 className="mb-4 text-lg font-semibold">古籍库相关段落</h2>
          <ul className="space-y-4">
            {passages.map(({ paragraph, book, chapter, chapterIdx }) => (
              <li key={paragraph.id} className="rounded-xl border border-[var(--bdr-med)] bg-[var(--bg-card)] p-4">
                <p className="mb-2 leading-7">{paragraph.text}</p>
                <Link className="text-sm text-[var(--ac-dim)] underline underline-offset-4"
                  href={`/library/${book.slug}/${chapterIdx}#${paragraph.id}`}>
                  《{book.title}》{chapter.title} · 第 {paragraph.idx} 段 →
                </Link>
              </li>
            ))}
          </ul>
          <Link className="mt-4 inline-block text-sm text-[var(--ac-dim)] underline underline-offset-4"
            href={`/library/search?q=${encodeURIComponent(star)}`}>在古籍库搜索“{star}” →</Link>
        </section>}
        {otherTopics.length > 0 && <section className="my-8">
          <h2 className="mb-3 text-lg font-semibold">继续阅读{star}星</h2>
          <div className="flex flex-wrap gap-3">
            {otherTopics.map(entry => <ArticleLink key={entry.topic} href={`/knowledge/${slug}/${entry.topic}`}>
              {getKnowledge(star, entry.topic).topicLabel}
            </ArticleLink>)}
          </div>
        </section>}
        {otherStars.length > 0 && <section className="my-8">
          <h2 className="mb-3 text-lg font-semibold">其他主星的{data.topicLabel}</h2>
          <div className="flex flex-wrap gap-3">
            {otherStars.map(entry => <ArticleLink key={entry.slug} href={`/knowledge/${entry.slug}/${topic}`}>{entry.star}</ArticleLink>)}
          </div>
        </section>}
      </article>
    </main>
  );
}

function ArticleLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="rounded-full border border-[var(--bdr-med)] bg-[var(--bg-card)] px-3 py-1 text-sm text-[var(--ac-dim)] hover:underline">
    {children}
  </Link>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mb-6">
    <h2 className="mb-2 text-lg font-semibold">{title}</h2>
    <p className="whitespace-pre-wrap leading-8 text-[var(--tx-1)]">{children}</p>
  </section>;
}
