import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import KnowledgeHomePage from '../../app/knowledge/page';
import KnowledgePage, { generateStaticParams } from '../../app/knowledge/[star]/[topic]/page';
import sitemap from '../../app/sitemap';
import { getChapter } from '../../lib/classics';
import { ALL_STARS, STAR_TO_SLUG } from '../../lib/seo/knowledge';

function hrefs(html: string) {
  return [...html.matchAll(/<a\b[^>]*?\bhref="([^"]+)"/g)].map(match => match[1]);
}

async function main() {
  const index = renderToStaticMarkup(<KnowledgeHomePage />);
  const params = generateStaticParams();
  const pages = new Set(params.map(({ star, topic }) => `/knowledge/${star}/${topic}`));
  const listed = new Set(hrefs(index).filter(href => href.startsWith('/knowledge/')));
  assert.deepEqual(listed, pages, 'every directory link must be generated, and every article must be discoverable');
  const indexed = sitemap().map(entry => new URL(entry.url).pathname).filter(path => path.startsWith('/knowledge/'));
  assert.deepEqual(new Set(indexed), pages);
  for (const star of ALL_STARS) {
    for (const topic of ['overview', 'love']) assert.ok(pages.has(`/knowledge/${STAR_TO_SLUG[star]}/${topic}`));
  }
  for (const route of params) {
    const html = renderToStaticMarkup(await KnowledgePage({ params: Promise.resolve(route) }));
    assert.ok(!html.includes('�') && !html.includes('宫宫'));
    const links = hrefs(html);
    if (route.topic === 'overview') assert.ok(links.some(href => href.startsWith('/library/') && href.includes('#')));
    for (const href of links) {
      if (href.startsWith('/knowledge/')) assert.ok(pages.has(href), href);
      const chapter = href.match(/^\/library\/([^/]+)\/(\d+)#(.+)$/);
      if (chapter) assert.ok(getChapter(chapter[1], Number(chapter[2]))?.chapter.paragraphs.some(p => p.id === chapter[3]), href);
    }
  }
  await assert.rejects(KnowledgePage({ params: Promise.resolve({ star: 'ziwei', topic: 'unknown' }) }),
    (error: { digest?: string }) => error.digest === 'NEXT_HTTP_ERROR_FALLBACK;404');
  console.log(`通过 ${pages.size} 篇知识库条目的目录、正文、相关链接、古籍锚点与站点地图校验。`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
