import { config } from '../config.js';
import { fetchRaw, stripHtml, toIso } from '../util.js';
import { PEOPLE_RE, type CollectContext, type CollectResult, type RawItem } from './types.js';

const KINDS = [
  { path: 'news', source: 'naver_news' },
  { path: 'blog', source: 'blog' },
  { path: 'cafearticle', source: 'cafe' },
] as const;

function blogDate(s: unknown): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(s ?? ''));
  return m ? toIso(`${m[1]}-${m[2]}-${m[3]}T00:00:00+09:00`) : null;
}

/** 네이버 검색 오픈API (무료, 키 필요) — 뉴스·블로그·카페 */
export async function collectNaver(ctx: CollectContext): Promise<CollectResult> {
  const label = '네이버 (뉴스·블로그·카페)';
  if (!config.naverId || !config.naverSecret) {
    return { label, items: [], skipped: 'API 키 미설정 — 블로그·카페 미수집' };
  }
  const headers = { 'X-Naver-Client-Id': config.naverId, 'X-Naver-Client-Secret': config.naverSecret };
  const norm = (s: string) => s.toLowerCase().replace(/\s/g, '');
  const needles = ctx.names.map(norm);
  const items: RawItem[] = [];
  const errors: string[] = [];
  let calls = 0;
  for (const name of ctx.names.slice(0, 3)) {
    for (const k of KINDS) {
      calls++;
      try {
        const url = `${config.naverApiBase}/v1/search/${k.path}.json?query=${encodeURIComponent(`"${name}"`)}&display=20&sort=date`;
        const json: any = await (await fetchRaw(url, headers)).json();
        for (const r of json.items ?? []) {
          const title = stripHtml(r.title);
          const snippet = stripHtml(r.description);
          // 블로그·카페는 동명이인·무관 글이 많아 제목/요약에 고객명이 있는 것만 받는다.
          if (k.source !== 'naver_news' && !needles.some((n) => norm(title + snippet).includes(n))) continue;
          items.push({
            source: k.source,
            category: PEOPLE_RE.test(title) ? 'people' : 'news',
            title, snippet,
            url: String(r.originallink || r.link || ''),
            publisher: stripHtml(r.bloggername ?? r.cafename ?? ''),
            published_at: k.source === 'blog' ? blogDate(r.postdate) : toIso(r.pubDate),
          });
        }
      } catch (e: any) { errors.push(`${k.path}: ${e.message}`); }
    }
  }
  return { label, items, error: errors.length ? `${errors.length}/${calls}건 실패 (${errors[0]})` : undefined };
}
