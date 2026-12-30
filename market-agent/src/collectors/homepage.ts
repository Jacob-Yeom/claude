import * as cheerio from 'cheerio';
import { fetchText, isHttpUrl } from '../util.js';
import { PEOPLE_RE, type CollectContext, type CollectResult, type RawItem } from './types.js';

/**
 * 고객 홈페이지·공지(보도자료) 페이지의 링크 목록을 읽는다.
 * 최초 수집분은 기준선으로만 저장되고, 이후 새로 생긴 링크만 리포트에 오른다.
 * (자바스크립트로 목록을 그리는 사이트는 읽지 못한다.)
 */
export async function collectHomepage(ctx: CollectContext): Promise<CollectResult> {
  const label = '홈페이지';
  const pages = [...new Set([ctx.customer.news_url, ctx.customer.homepage_url].filter(isHttpUrl))];
  if (!pages.length) return { label, items: [], skipped: '홈페이지 주소 미등록' };
  const items: RawItem[] = [];
  const errors: string[] = [];
  for (const page of pages) {
    try {
      const $ = cheerio.load(await fetchText(page));
      const host = new URL(page).hostname.replace(/^www\./, '');
      const seen = new Set<string>();
      $('a[href]').each((_, a) => {
        const title = $(a).text().replace(/\s+/g, ' ').trim();
        if (title.length < 10 || title.length > 150) return;
        let u: URL;
        try { u = new URL($(a).attr('href')!, page); } catch { return; }
        if (!['http:', 'https:'].includes(u.protocol)) return;
        if (u.hostname.replace(/^www\./, '') !== host) return;
        u.hash = '';
        if (u.href === page || seen.has(u.href)) return;
        seen.add(u.href);
        items.push({
          source: 'homepage', category: PEOPLE_RE.test(title) ? 'people' : 'news',
          title, url: u.href, snippet: '', publisher: ctx.customer.name, published_at: null,
        });
      });
    } catch (e: any) { errors.push(`${page}: ${e.message}`); }
  }
  return { label, items: items.slice(0, 200), error: errors[0] };
}
