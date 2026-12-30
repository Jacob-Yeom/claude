import { all, get, run, nowIso, type Customer, type Item, type Person } from './db.js';
import { PEOPLE_RE } from './collectors/types.js';
import type { PersonFinding } from './analyze.js';

export interface PersonEvent { person: Person; type: string; summary: string; item: Item | undefined }

/**
 * 추출 결과를 인물 DB에 반영한다.
 * - 처음 보는 인물은 '후보'로만 등록한다(사용자가 확정).
 * - 이미 있는 인물의 직함이 달라 보이면 덮어쓰지 않고 '직함 변경 감지'로 알린다.
 */
export function applyFindings(customer: Customer, findings: PersonFinding[], items: Item[]): PersonEvent[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const events: PersonEvent[] = [];
  const record = (person: Person, type: string, summary: string, itemId: number) => {
    const r = run(`INSERT OR IGNORE INTO people_events (person_id, customer_id, item_id, event_type, summary, created_at) VALUES (?,?,?,?,?,?)`,
      person.id, customer.id, itemId, type, summary.slice(0, 300), nowIso());
    if (Number(r.changes) > 0) events.push({ person, type, summary, item: byId.get(itemId) });
  };

  for (const f of findings) {
    const item = byId.get(f.itemId);
    let p = get<Person>('SELECT * FROM people WHERE customer_id=? AND name=?', customer.id, f.name);
    if (!p) {
      run(`INSERT INTO people (customer_id, name, title, status, source_url, created_at, updated_at) VALUES (?,?,?,'candidate',?,?,?)`,
        customer.id, f.name, f.title, item?.url ?? '', nowIso(), nowIso());
      p = get<Person>('SELECT * FROM people WHERE customer_id=? AND name=?', customer.id, f.name)!;
      record(p, '신규 식별(미확인)', `${f.title ? f.title + ' — ' : ''}${f.event}`, f.itemId);
    } else if (f.title && p.title && f.title !== p.title && !p.title.includes(f.title) && !f.title.includes(p.title)) {
      record(p, '직함 변경 감지(확인 필요)', `등록: ${p.title} → 보도: ${f.title} — ${f.event}`, f.itemId);
    } else {
      record(p, '인사 동정', f.event || item?.title || '', f.itemId);
    }
  }

  // 확정 인물의 이름이 나온 자료는 '언급'으로 남긴다.
  const confirmed = all<Person>(`SELECT * FROM people WHERE customer_id=? AND status='confirmed'`, customer.id);
  const done = new Set(events.map((e) => `${e.person.id}:${e.item?.id}`));
  for (const p of confirmed) {
    for (const it of items) {
      if (it.relevant === 0 || done.has(`${p.id}:${it.id}`)) continue;
      if (!(it.title + ' ' + it.snippet).includes(p.name)) continue;
      record(p, PEOPLE_RE.test(it.title) ? '인사 동정' : '언급', it.title, it.id);
    }
  }
  return events;
}
