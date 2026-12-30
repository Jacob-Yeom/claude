import { XMLParser } from 'fast-xml-parser';
import { config } from '../config.js';
import { fetchText, stripHtml, toIso } from '../util.js';
import { PEOPLE_WORDS, PEOPLE_RE, type CollectContext, type CollectResult, type RawItem } from './types.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RETRY_WAIT_MS = Number(process.env.GOOGLE_RETRY_WAIT_MS ?? 8000);
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text' });

async function search(q: string, personQuery: boolean): Promise<RawItem[]> {
  const url = `${config.googleNewsBase}/rss/search?q=${encodeURIComponent(q)}&hl=ko&gl=KR&ceid=KR:ko`;
  // 짧은 시간에 여러 번 부르면 HTTP 429(요청 과다)가 올 수 있어 한 번 기다렸다 다시 시도한다.
  const text = await fetchText(url).catch(async (e: Error) => {
    if (!e.message.includes('429')) throw e;
    await sleep(RETRY_WAIT_MS);
    return fetchText(url);
  });
  const xml = parser.parse(text);
  let rows = xml?.rss?.channel?.item ?? [];
  if (!Array.isArray(rows)) rows = [rows];
  return rows.slice(0, 30).map((r: any): RawItem => {
    const publisher = stripHtml(typeof r.source === 'object' ? r.source['#text'] : r.source);
    let title = stripHtml(r.title);
    if (publisher && title.endsWith(` - ${publisher}`)) title = title.slice(0, -publisher.length - 3);
    return {
      source: 'news',
      category: personQuery || PEOPLE_RE.test(title) ? 'people' : 'news',
      title, url: String(r.link ?? ''), snippet: '', publisher, published_at: toIso(r.pubDate),
    };
  });
}

/** Google 뉴스 RSS (무료, 키 불필요) */
export async function collectGoogleNews(ctx: CollectContext): Promise<CollectResult> {
  const label = 'Google 뉴스';
  const who = ctx.names.map((n) => `"${n}"`).join(' OR ');
  const when = `when:${config.lookbackDays}d`;
  // [검색어, 확정 인물 이름 검색 여부]
  const queries: [string, boolean][] = [
    [`${who} ${when}`, false],
    [`(${who}) (${PEOPLE_WORDS.slice(0, 6).join(' OR ')}) ${when}`, false],
    ...ctx.personNames.slice(0, 10).map((p): [string, boolean] => [`"${ctx.customer.name}" "${p}" ${when}`, true]),
  ];
  const items: RawItem[] = [];
  const errors: string[] = [];
  for (const [q, person] of queries) {
    if (q !== queries[0][0]) await sleep(RETRY_WAIT_MS / 16);   // 검색 사이 간격
    try { items.push(...(await search(q, person))); } catch (e: any) { errors.push(e.message); }
  }
  return { label, items, error: errors.length === queries.length ? errors[0] : undefined };
}
