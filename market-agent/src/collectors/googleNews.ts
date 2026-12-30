import { XMLParser } from 'fast-xml-parser';
import { config } from '../config.js';
import { fetchText, stripHtml, toIso } from '../util.js';
import { PEOPLE_WORDS, PEOPLE_RE, type CollectContext, type CollectResult, type RawItem } from './types.js';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text' });

async function search(q: string, category: RawItem['category']): Promise<RawItem[]> {
  const url = `${config.googleNewsBase}/rss/search?q=${encodeURIComponent(q)}&hl=ko&gl=KR&ceid=KR:ko`;
  const xml = parser.parse(await fetchText(url));
  let rows = xml?.rss?.channel?.item ?? [];
  if (!Array.isArray(rows)) rows = [rows];
  return rows.slice(0, 30).map((r: any): RawItem => {
    const publisher = stripHtml(typeof r.source === 'object' ? r.source['#text'] : r.source);
    let title = stripHtml(r.title);
    if (publisher && title.endsWith(` - ${publisher}`)) title = title.slice(0, -publisher.length - 3);
    return {
      source: 'news',
      category: category === 'people' || PEOPLE_RE.test(title) ? 'people' : 'news',
      title, url: String(r.link ?? ''), snippet: '', publisher, published_at: toIso(r.pubDate),
    };
  });
}

/** Google 뉴스 RSS (무료, 키 불필요) */
export async function collectGoogleNews(ctx: CollectContext): Promise<CollectResult> {
  const label = 'Google 뉴스';
  const who = ctx.names.map((n) => `"${n}"`).join(' OR ');
  const when = `when:${config.lookbackDays}d`;
  const queries: [string, RawItem['category']][] = [
    [`${who} ${when}`, 'news'],
    [`(${who}) (${PEOPLE_WORDS.slice(0, 6).join(' OR ')}) ${when}`, 'people'],
    ...ctx.personNames.slice(0, 10).map((p): [string, RawItem['category']] => [`"${ctx.customer.name}" "${p}" ${when}`, 'people']),
  ];
  const items: RawItem[] = [];
  const errors: string[] = [];
  for (const [q, cat] of queries) {
    try { items.push(...(await search(q, cat))); } catch (e: any) { errors.push(e.message); }
  }
  return { label, items, error: errors.length === queries.length ? errors[0] : undefined };
}
