import { config } from '../config.js';
import { all, get, run, nowIso, type Customer, type Item } from '../db.js';
import { isHttpUrl, titleKey } from '../util.js';
import { collectGoogleNews } from './googleNews.js';
import { collectNaver } from './naver.js';
import { collectHomepage } from './homepage.js';
import type { CollectContext, RawItem } from './types.js';

export interface SourceStatus { label: string; found: number; added: number; note: string; ok: boolean }

/** 한 고객에 대해 모든 출처를 수집하고, 새로 저장된 자료와 출처별 상태를 돌려준다. */
export async function collectCustomer(customer: Customer): Promise<{ newItems: Item[]; statuses: SourceStatus[] }> {
  const ctx: CollectContext = {
    customer,
    names: [customer.name, ...customer.aliases.split(',').map((s) => s.trim()).filter(Boolean)],
    personNames: all<{ name: string }>(`SELECT name FROM people WHERE customer_id=? AND status='confirmed'`, customer.id).map((p) => p.name),
  };
  const results = await Promise.all([collectGoogleNews(ctx), collectNaver(ctx), collectHomepage(ctx)]);
  const cutoff = Date.now() - config.lookbackDays * 86400_000;
  const startId = get<{ m: number | null }>('SELECT MAX(id) m FROM items')?.m ?? 0;
  const statuses: SourceStatus[] = [];

  for (const r of results) {
    let added = 0;
    // 날짜 없는 출처(카페·홈페이지)는 첫 수집분을 기준선으로만 저장한다.
    const firstRun = new Map<string, boolean>();
    const isFirst = (src: string) => {
      if (!firstRun.has(src)) firstRun.set(src, !get('SELECT 1 FROM items WHERE customer_id=? AND source=? LIMIT 1', customer.id, src));
      return firstRun.get(src)!;
    };
    for (const it of r.items) {
      if (!it.title || !isHttpUrl(it.url)) continue;
      if (it.published_at && new Date(it.published_at).getTime() < cutoff) continue;
      const baseline = !it.published_at && isFirst(it.source) ? 1 : 0;
      const key = titleKey(it.title);
      if (!baseline && get('SELECT 1 FROM items WHERE customer_id=? AND title_key=? AND is_baseline=0 LIMIT 1', customer.id, key)) continue;
      const res = saveItem(customer.id, it, key, baseline);
      if (res && !baseline) added++;
    }
    statuses.push({
      label: r.label, found: r.items.length, added,
      note: r.skipped ?? r.error ?? '', ok: !r.error && !r.skipped,
    });
  }
  const newItems = all<Item>(
    'SELECT * FROM items WHERE customer_id=? AND id>? AND is_baseline=0 ORDER BY COALESCE(published_at, collected_at) DESC',
    customer.id, startId);
  return { newItems, statuses };
}

function saveItem(customerId: number, it: RawItem, key: string, baseline: number): boolean {
  const r = run(
    `INSERT OR IGNORE INTO items (customer_id, source, category, title, title_key, url, snippet, publisher, published_at, collected_at, is_baseline)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    customerId, it.source, it.category, it.title.slice(0, 300), key, it.url, it.snippet.slice(0, 500),
    it.publisher.slice(0, 100), it.published_at, nowIso(), baseline);
  return Number(r.changes) > 0;
}
