import { kstDateTime } from './config.js';
import type { Customer, Item } from './db.js';
import type { Analysis } from './analyze.js';
import type { PersonEvent } from './people.js';
import type { SourceStatus } from './collectors/index.js';
import type { Group } from './cluster.js';
import { esc } from './util.js';

export interface CustomerSection {
  customer: Customer; items: Item[]; groups: Group[]; analysis: Analysis; events: PersonEvent[]; statuses: SourceStatus[];
}
export interface ReportData {
  date: string; createdAt: string; trigger: string; llmNote: string; llmOk: boolean; sections: CustomerSection[];
}

/** 분류 표시. 경쟁사만 색을 달리해 고객과 구분되게 한다. */
export const relTag = (relation: string) => `<span class="tag rel${relation === '경쟁사' ? ' rival' : ''}">${esc(relation || '고객')}</span>`;

export const SOURCE_LABEL: Record<string, string> = {
  news: '뉴스', naver_news: '뉴스(네이버)', blog: '블로그', cafe: '카페', homepage: '홈페이지',
};

export const CSS = `
:root{--bg:#0b1626;--panel:#122138;--line:#22365a;--text:#dbe4f0;--muted:#8a9bb5;--accent:#6fb1ff;--warn:#e0b25a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.65 "Malgun Gothic","맑은 고딕",system-ui,sans-serif}
.wrap{max-width:980px;margin:0 auto;padding:28px 20px 60px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:18px;margin:0 0 10px}h3{font-size:14px;color:var(--muted);margin:18px 0 6px;font-weight:600}
.meta{color:var(--muted);font-size:13px}.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:18px 20px;margin-top:18px}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
ul{margin:4px 0;padding-left:20px}li{margin:4px 0}
.ref{font-size:12px;color:var(--muted);margin-left:4px}.tag{display:inline-block;font-size:11px;border:1px solid var(--line);border-radius:4px;padding:0 6px;color:var(--muted);margin-right:6px;white-space:nowrap}
.warn{color:var(--warn)}.dim{color:var(--muted)}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:6px 8px;border-top:1px solid var(--line);text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600;border-top:0}
.kpi{display:flex;gap:24px;flex-wrap:wrap;margin-top:10px}.kpi b{font-size:20px;display:block}
.toc a{margin-right:14px;white-space:nowrap}.toc b{color:var(--muted);font-weight:600;font-size:12px;margin-right:8px}.toc div{margin:3px 0}
.tag.rel{color:var(--accent);border-color:var(--accent)}.tag.rel.rival{color:var(--warn);border-color:var(--warn)}
details{margin-top:4px;font-size:12px}summary{cursor:pointer;color:var(--muted)}details ul{margin:4px 0 2px;padding-left:18px}details li{margin:2px 0}
.follow{display:inline-block;font-size:11px;border:1px solid var(--warn);color:var(--warn);border-radius:4px;padding:0 6px;margin-left:6px;white-space:nowrap}
.prior{font-size:12px;color:var(--muted);margin-top:3px}
.more{display:inline-block;font-size:11px;border:1px solid var(--accent);color:var(--accent);border-radius:4px;padding:0 6px;margin-left:6px;white-space:nowrap}
`;

/** 리포트 1건을 단독으로 열 수 있는 HTML로 만든다. */
export function renderReport(d: ReportData): string {
  const total = d.sections.reduce((n, s) => n + s.items.length, 0);
  const groupTotal = d.sections.reduce((n, s) => n + s.groups.length, 0);
  const followTotal = d.sections.reduce((n, s) => n + s.groups.filter((g) => g.prior).length, 0);
  const evTotal = d.sections.reduce((n, s) => n + s.events.length, 0);
  const active = d.sections.filter((s) => s.items.length || s.events.length);
  const quiet = d.sections.filter((s) => !s.items.length && !s.events.length);

  const section = (s: CustomerSection, idx: number) => {
    // 번호는 묶음 단위로 매긴다. 묶음에 속한 모든 자료가 같은 번호를 가리킨다.
    const num = new Map<number, number>();
    s.groups.forEach((g, i) => g.members.forEach((m) => num.set(m.id, i + 1)));
    const refs = (r: number[]) => r.map((n) => `<a class="ref" href="#c${idx}-i${n}">[${n}]</a>`).join('');
    const a = s.analysis;
    const hl = a.highlights.length
      ? `<ul>${a.highlights.map((h) => `<li>${esc(h.text)}${refs(h.refs)}</li>`).join('')}</ul>`
      : `<p class="dim">${a.llmUsed ? '요약할 만한 주요 동정이 식별되지 않았습니다.' : 'AI 요약 미사용 — 아래 수집 자료 목록을 직접 확인하세요.'}</p>`;
    const imp = a.implication ? `<h3>시사점 (AI 초안 — 담당자 확인 필요)</h3><p>${esc(a.implication.text)}${refs(a.implication.refs)}</p>` : '';
    const ev = s.events.length
      ? `<h3>인물 동정</h3><ul>${s.events.map((e) => {
          const n = e.item ? num.get(e.item.id) : undefined;
          return `<li><span class="tag${e.type.includes('확인') ? ' warn' : ''}">${esc(e.type)}</span><b>${esc(e.person.name)}</b>${e.person.title ? ' ' + esc(e.person.title) : ''}${e.person.status !== 'confirmed' ? ' <span class="dim">(후보)</span>' : ''} — ${esc(e.summary)}${n ? refs([n]) : ''}</li>`;
        }).join('')}</ul>` : '';
    const rows = s.groups.map((g, i) => {
      const it = g.rep;
      const others = g.members.filter((m) => m !== it);
      const when = (x: Item) => esc(kstDateTime(x.published_at ?? x.collected_at).slice(0, 10));
      const prior = g.prior ? `<div class="prior">↳ 최초 보도 ${when(g.prior.rep)}: <a href="${esc(g.prior.rep.url)}" target="_blank" rel="noopener noreferrer">${esc(g.prior.rep.title)}</a> <span class="dim">${esc(g.prior.rep.publisher)}${g.prior.count > 1 ? ` · 이전 보도 ${g.prior.count}건` : ''}</span></div>` : '';
      const more = others.length ? `<details><summary>유사 보도 ${others.length}건 펼치기</summary><ul>${others.map((m) =>
        `<li><a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">${esc(m.title)}</a> <span class="dim">${esc(m.publisher)} · ${esc(kstDateTime(m.published_at) || '일시 미상')}</span></li>`).join('')}</ul></details>` : '';
      return `<tr id="c${idx}-i${i + 1}"${it.relevant ? '' : ' class="dim"'}>
<td>${i + 1}</td><td><span class="tag">${esc(SOURCE_LABEL[it.source] ?? it.source)}</span></td>
<td><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a>${g.prior ? '<span class="follow">후속</span>' : ''}${others.length ? `<span class="more">외 ${others.length}건</span>` : ''}${it.relevant ? '' : ' <span class="dim">(관련성 낮음)</span>'}${it.snippet ? `<div class="dim">${esc(it.snippet.slice(0, 160))}</div>` : ''}${prior}${more}</td>
<td>${esc(it.publisher)}</td><td style="white-space:nowrap">${esc(kstDateTime(it.published_at) || '일시 미상')}</td></tr>`;
    }).join('');
    const notes = s.statuses.filter((st) => !st.ok).map((st) => `${esc(st.label)}: ${esc(st.note)}`);
    return `<div class="card" id="c${idx}">
<h2>${esc(s.customer.name)} ${relTag(s.customer.relation)}<span class="tag">${esc(s.customer.type)}</span></h2>
<h3>주요 동정</h3>${hl}${imp}${ev}
<h3>수집 자료 (${s.items.length}건${s.groups.length < s.items.length ? ` → 유사 기사 묶음 ${s.groups.length}건` : ''}${s.groups.some((g) => g.prior) ? ` · 그중 후속 보도 ${s.groups.filter((g) => g.prior).length}건` : ''})</h3>
${s.items.length ? `<table><tr><th>#</th><th>출처</th><th>제목</th><th>발행처</th><th>일시</th></tr>${rows}</table>` : '<p class="dim">신규 자료 없음</p>'}
${notes.length ? `<p class="meta warn">수집 제한: ${notes.join(' / ')}</p>` : ''}</div>`;
  };

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>고객 동정 일일 리포트 ${esc(d.date)}</title><style>${CSS}</style></head><body><div class="wrap">
<h1>고객 동정 일일 리포트</h1>
<div class="meta">${esc(d.date)} · 생성 ${esc(kstDateTime(d.createdAt))} · ${d.trigger === 'schedule' ? '자동' : '수동'} 실행 · AI 요약: ${d.llmOk ? esc(d.llmNote) : `<span class="warn">미사용 (${esc(d.llmNote)})</span>`}</div>
<div class="card"><div class="kpi"><div><b>${d.sections.length}</b>대상</div><div><b>${total}</b>신규 자료</div><div><b>${groupTotal}</b>묶음(사건) 수</div><div><b>${groupTotal - followTotal}</b>새 사건</div><div><b>${followTotal}</b>후속 보도</div><div><b>${evTotal}</b>인물 동정</div></div>
${active.length ? `<div class="toc">${[...new Set(active.map((s) => s.customer.relation))].map((rel) => `<div><b>${esc(rel)}</b>${d.sections.map((s, i) => (s.customer.relation === rel && (s.items.length || s.events.length)) ? `<a href="#c${i}">${esc(s.customer.name)} (${s.groups.length})</a>` : '').join('')}</div>`).join('')}</div>` : ''}
${quiet.length ? `<p class="meta">신규 동정 없음: ${quiet.map((s) => esc(s.customer.name)).join(', ')}</p>` : ''}
${d.sections.length ? '' : '<p class="dim">등록된 고객이 없습니다. 먼저 고객을 등록하세요.</p>'}
<p class="meta">같은 사건을 다룬 기사는 제목 유사도로 자동으로 묶었으며, 가장 먼저 발행된 기사를 대표로 표시합니다. 최근 7일 안에 이미 보고된 사건의 기사는 '후속'으로 표시하고 최초 보도를 함께 적습니다. 잘못 묶인 경우 '유사 보도 펼치기'에서 원문을 확인하세요.</p>
<p class="meta">요약·시사점·인물 후보는 AI가 만든 초안이며 [번호]의 원문으로 확인해야 합니다. 인물 정보는 공개 보도에 나온 직함·인사 동정만 다룹니다.</p></div>
${d.sections.map((s, i) => (s.items.length || s.events.length || s.statuses.some((st) => !st.ok && st.note && !st.note.includes('미등록') && !st.note.includes('미설정'))) ? section(s, i) : '').join('')}
</div></body></html>`;
}
