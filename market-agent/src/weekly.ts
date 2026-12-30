import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, kstDate, kstDateTime } from './config.js';
import { all, get, run, nowIso, relationOrder, type Customer, type Item } from './db.js';
import { chatJson, llmStatus } from './llm.js';
import { RELATION_VIEW } from './analyze.js';
import { CSS, relTag } from './report.js';
import { sendReport } from './mail.js';
import { makePdf } from './pdf.js';
import { makeXlsx } from './xlsx.js';
import { esc } from './util.js';

const DAY = 86400_000;
const TOP_STORIES = 10;

export interface Story {
  title: string; url: string; publisher: string;
  first: string;        // 이 사건의 최초 보도 시각(기간 이전일 수 있음)
  count: number;        // 기간 중 보도 건수
  outlets: number;      // 기간 중 보도한 매체 수
  days: number;         // 기간 중 보도된 날 수
  ongoing: boolean;     // 기간 이전부터 이어진 사건
}
export interface WeeklyEvent { name: string; title: string; status: string; type: string; summary: string; at: string; url: string }
export interface WeeklySection {
  customer: Customer;
  itemCount: number; prevItemCount: number;
  storyCount: number; prevStoryCount: number;
  daily: { d: string; n: number }[];
  stories: Story[];     // 보도 건수 상위
  highlights: { text: string; refs: number[] }[];
  implication: { text: string; refs: number[] } | null;
  events: WeeklyEvent[];
}
export interface WeeklyData {
  kind: 'weekly';
  date: string; from: string; to: string;   // from~to: 대상 기간의 첫날·마지막 날 (한국시간)
  createdAt: string; trigger: string; llmOk: boolean; llmNote: string;
  dailyReports: number;                      // 기간 중 생성된 일일 리포트 수(수집이 빠진 날이 있는지 판단용)
  sections: WeeklySection[];
}

const when = (it: Item) => it.published_at ?? it.collected_at;
const delta = (now: number, prev: number) => {
  const d = now - prev;
  return d === 0 ? '±0' : d > 0 ? `+${d}` : `${d}`;
};

/** 오늘(한국시간) 이전의 7일을 대상으로 주간 데이터를 만든다. 월요일 아침에 돌리면 지난주 월~일이 된다. */
export async function buildWeekly(trigger: string, now = new Date()): Promise<WeeklyData> {
  const end = new Date(`${kstDate(now)}T00:00:00+09:00`);
  const start = new Date(end.getTime() - 7 * DAY);
  const prevStart = new Date(start.getTime() - 7 * DAY);
  const [s, e, ps] = [start.toISOString(), end.toISOString(), prevStart.toISOString()];
  const llm = await llmStatus();
  const days = [...Array(7)].map((_, i) => kstDate(new Date(start.getTime() + i * DAY)));
  const sections: WeeklySection[] = [];

  for (const customer of all<Customer>('SELECT * FROM customers WHERE active=1 ORDER BY name')) {
    const period = (a: string, b: string) => all<Item>(
      `SELECT * FROM items WHERE customer_id=? AND is_baseline=0 AND relevant=1
         AND COALESCE(published_at, collected_at) >= ? AND COALESCE(published_at, collected_at) < ?`, customer.id, a, b);
    const items = period(s, e);
    const prev = period(ps, s);
    const root = (it: Item) => it.group_id ?? it.id;

    const byRoot = new Map<number, Item[]>();
    for (const it of items) byRoot.set(root(it), [...(byRoot.get(root(it)) ?? []), it]);
    const stories: Story[] = [...byRoot.entries()].map(([rootId, members]) => {
      // 최초 보도는 기간 이전일 수 있으므로 묶음 전체에서 찾는다.
      const firstAll = get<Item>(
        `SELECT * FROM items WHERE customer_id=? AND (id=? OR group_id=?) AND is_baseline=0 ORDER BY COALESCE(published_at, collected_at) LIMIT 1`,
        customer.id, rootId, rootId) ?? members[0];
      const rep = members.reduce((a, b) => (when(b) < when(a) ? b : a));
      const ongoing = when(firstAll) < s;
      const shown = ongoing ? firstAll : rep;
      return {
        title: shown.title, url: shown.url, publisher: shown.publisher, first: when(firstAll), count: members.length,
        outlets: new Set(members.map((m) => m.publisher || m.url)).size,
        days: new Set(members.map((m) => kstDate(new Date(when(m))))).size, ongoing,
      };
    }).sort((a, b) => b.count - a.count || b.days - a.days || (a.first < b.first ? 1 : -1));

    const top = stories.slice(0, TOP_STORIES);
    let highlights: WeeklySection['highlights'] = [];
    let implication: WeeklySection['implication'] = null;
    if (llm.ok && top.length) {
      const out = await chatJson(WEEKLY_SYSTEM, `대상: ${customer.name} (${customer.type}, 분류: ${customer.relation})
분류 설명: ${RELATION_VIEW[customer.relation] ?? RELATION_VIEW['기타']}
${customer.memo ? '관심사항: ' + customer.memo + '\n' : ''}기간: ${days[0]} ~ ${days[6]}

[자료] (보도 건수가 많은 순)
${top.map((t, i) => `[${i + 1}] (보도 ${t.count}건, ${t.days}일간${t.ongoing ? ', 지난주부터 이어짐' : ''}) ${t.title}`).join('\n')}

출력 형식:
{"highlights":[{"text":"이번 주 핵심 동정 한 문장","refs":[1]}],
 "implication":{"text":"분류 설명의 관점에 맞춘 시사점 한두 문장(근거가 부족하면 빈 문자열)","refs":[1]}}
highlights는 중요도 순으로 최대 5개.`);
      const clean = (h: any) => {
        const text = String(h?.text ?? '').trim();
        const refs = [...new Set((Array.isArray(h?.refs) ? h.refs : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= top.length))] as number[];
        return text && refs.length ? { text: text.slice(0, 400), refs } : null;   // 근거 번호 없는 문장은 버린다
      };
      if (out && typeof out === 'object') {
        highlights = (Array.isArray(out.highlights) ? out.highlights : []).map(clean).filter(Boolean).slice(0, 5);
        implication = clean(out.implication);
      }
    }

    sections.push({
      customer, itemCount: items.length, prevItemCount: prev.length,
      storyCount: byRoot.size, prevStoryCount: new Set(prev.map(root)).size,
      daily: days.map((d) => ({ d, n: items.filter((it) => kstDate(new Date(when(it))) === d).length })),
      stories: top, highlights, implication,
      events: all<WeeklyEvent>(
        `SELECT p.name, p.title, p.status, e.event_type type, e.summary, e.created_at at, COALESCE(i.url, '') url
         FROM people_events e JOIN people p ON p.id=e.person_id LEFT JOIN items i ON i.id=e.item_id
         WHERE e.customer_id=? AND e.created_at >= ? AND e.created_at < ? ORDER BY e.id`, customer.id, s, e),
    });
  }
  // 분류(고객 → 잠재고객 → 경쟁사 → 협력사 → 기타) 순, 같은 분류 안에서는 자료가 많은 순
  sections.sort((a, b) => relationOrder(a.customer.relation) - relationOrder(b.customer.relation) || b.itemCount - a.itemCount);
  return {
    kind: 'weekly', date: kstDate(now), from: days[0], to: days[6], createdAt: nowIso(), trigger, llmOk: llm.ok, llmNote: llm.note,
    dailyReports: get<{ n: number }>(`SELECT COUNT(DISTINCT report_date) n FROM reports WHERE kind='daily' AND report_date >= ? AND report_date <= ?`, days[0], days[6])!.n,
    sections,
  };
}

const WEEKLY_SYSTEM = `당신은 B2B 영업·사업개발 담당자를 돕는 시장분석 보조원이다. 한 주 동안의 고객 동정을 정리한다.
규칙:
- 제공된 [자료]의 제목에 적힌 내용만 사용한다. 자료에 없는 사실·수치·인물을 만들지 않는다.
- 보도 건수가 많고 여러 날 이어진 사건을 우선한다.
- 모든 문장에는 근거가 된 자료 번호를 refs에 적는다.
- 반드시 지정된 형식의 JSON만 출력한다.`;

const WEEKLY_CSS = `
th{white-space:nowrap}
.rank td:nth-child(n+3),.rank th:nth-child(n+3){text-align:right;white-space:nowrap}
.up{color:var(--accent)}.down{color:var(--muted)}
.spark{display:flex;align-items:flex-end;gap:3px;height:54px;margin:6px 0 2px;max-width:360px}
.spark div{flex:1;background:#2c66b0;border-radius:2px 2px 0 0;min-height:1px}
.sparkx{display:flex;gap:3px;max-width:360px;font-size:10px;color:var(--muted)}.sparkx span{flex:1;text-align:center}
`;

export function renderWeekly(d: WeeklyData): string {
  const total = d.sections.reduce((n, s) => n + s.itemCount, 0);
  const prevTotal = d.sections.reduce((n, s) => n + s.prevItemCount, 0);
  const storyTotal = d.sections.reduce((n, s) => n + s.storyCount, 0);
  const evTotal = d.sections.reduce((n, s) => n + s.events.length, 0);
  const cls = (a: number, b: number) => (a > b ? 'up' : a < b ? 'down' : 'dim');
  const refs = (idx: number, r: number[]) => r.map((n) => `<a class="ref" href="#w${idx}-s${n}">[${n}]</a>`).join('');

  const section = (s: WeeklySection, idx: number) => {
    const max = Math.max(1, ...s.daily.map((x) => x.n));
    return `<div class="card" id="w${idx}">
<h2>${esc(s.customer.name)} ${relTag(s.customer.relation)}<span class="tag">${esc(s.customer.type)}</span></h2>
<div class="meta">자료 ${s.itemCount}건 (전주 대비 <span class="${cls(s.itemCount, s.prevItemCount)}">${delta(s.itemCount, s.prevItemCount)}</span>) · 사건 ${s.storyCount}건 (전주 대비 <span class="${cls(s.storyCount, s.prevStoryCount)}">${delta(s.storyCount, s.prevStoryCount)}</span>)</div>
<div class="spark">${s.daily.map((x) => `<div style="height:${(x.n / max) * 100}%" title="${x.d}: ${x.n}건"></div>`).join('')}</div>
<div class="sparkx">${s.daily.map((x) => `<span>${x.d.slice(5)}<br>${x.n}</span>`).join('')}</div>
<h3>주간 핵심 동정</h3>
${s.highlights.length ? `<ul>${s.highlights.map((h) => `<li>${esc(h.text)}${refs(idx, h.refs)}</li>`).join('')}</ul>`
      : `<p class="dim">${d.llmOk ? '요약할 만한 동정이 식별되지 않았습니다.' : 'AI 요약 미사용 — 아래 주요 사건 목록을 직접 확인하세요.'}</p>`}
${s.implication ? `<h3>시사점 (AI 초안 — 담당자 확인 필요)</h3><p>${esc(s.implication.text)}${refs(idx, s.implication.refs)}</p>` : ''}
<h3>주요 사건 (보도 건수 순${s.storyCount > s.stories.length ? `, 전체 ${s.storyCount}건 중 상위 ${s.stories.length}건` : ''})</h3>
<table><tr><th>#</th><th>사건 (대표 기사)</th><th>최초 보도</th><th>보도</th><th>매체</th><th>기간</th></tr>
${s.stories.map((t, i) => `<tr id="w${idx}-s${i + 1}"><td>${i + 1}</td>
<td><a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.title)}</a>${t.ongoing ? '<span class="follow">지난주부터</span>' : ''} <span class="dim">${esc(t.publisher)}</span></td>
<td style="white-space:nowrap">${esc(kstDateTime(t.first).slice(5, 10))}</td><td style="white-space:nowrap">${t.count}건</td><td style="white-space:nowrap">${t.outlets}곳</td><td style="white-space:nowrap">${t.days}일</td></tr>`).join('')}</table>
${s.events.length ? `<h3>인물 동정 (${s.events.length}건)</h3><ul>${s.events.map((e) =>
      `<li><span class="tag${e.type.includes('확인') ? ' warn' : ''}">${esc(e.type)}</span><b>${esc(e.name)}</b>${e.title ? ' ' + esc(e.title) : ''}${e.status !== 'confirmed' ? ' <span class="dim">(후보)</span>' : ''} — ${esc(e.summary)} ${e.url ? `<a class="ref" href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">원문</a>` : ''}<span class="dim"> ${esc(kstDateTime(e.at).slice(5, 10))}</span></li>`).join('')}</ul>` : ''}
</div>`;
  };

  const active = d.sections.filter((s) => s.itemCount || s.events.length);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>고객 동정 주간 리포트 ${esc(d.from)} ~ ${esc(d.to)}</title><style>${CSS}${WEEKLY_CSS}</style></head><body><div class="wrap">
<h1>고객 동정 주간 리포트</h1>
<div class="meta">${esc(d.from)} ~ ${esc(d.to)} (7일) · 생성 ${esc(kstDateTime(d.createdAt))} · ${d.trigger === 'manual' ? '수동' : '자동'} 실행 · AI 요약: ${d.llmOk ? esc(d.llmNote) : `<span class="warn">미사용 (${esc(d.llmNote)})</span>`}</div>
<div class="card"><div class="kpi"><div><b>${d.sections.length}</b>대상</div><div><b>${total}</b>자료 (전주 ${delta(total, prevTotal)})</div><div><b>${storyTotal}</b>사건</div><div><b>${evTotal}</b>인물 동정</div></div>
${d.dailyReports < 7 ? `<p class="meta warn">이 기간 중 일일 수집이 실행된 날은 ${d.dailyReports}일입니다. 수집이 빠진 날의 자료는 일부 누락됐을 수 있고, 전주 대비 증감도 그만큼 부정확합니다.</p>` : ''}
${d.sections.length ? `<h3>대상별 활동량 (분류 순)</h3><table class="rank"><tr><th>분류</th><th>대상</th><th>자료</th><th>전주 대비</th><th>사건</th><th>인물 동정</th></tr>
${d.sections.map((s, i) => `<tr><td>${relTag(s.customer.relation)}</td><td>${s.itemCount || s.events.length ? `<a href="#w${i}">${esc(s.customer.name)}</a>` : esc(s.customer.name)}</td><td>${s.itemCount}</td><td class="${cls(s.itemCount, s.prevItemCount)}">${delta(s.itemCount, s.prevItemCount)}</td><td>${s.storyCount}</td><td>${s.events.length}</td></tr>`).join('')}</table>`
      : '<p class="dim">등록된 고객이 없습니다.</p>'}
<p class="meta">'자료'는 수집된 기사·글의 건수, '사건'은 같은 사건을 다룬 자료를 묶은 수입니다. 요약·시사점·인물 후보는 AI가 만든 초안이며 [번호]의 원문으로 확인해야 합니다.</p></div>
${d.sections.map((s, i) => (active.includes(s) ? section(s, i) : '')).join('')}
</div></body></html>`;
}

/** 메일 본문용 주간 요약 (인라인 스타일) */
export function renderWeeklyEmail(d: WeeklyData): string {
  const C = { text: '#1f2a3a', muted: '#6b7a90', line: '#d9e0ea', accent: '#1d4f8f', bg: '#f4f6f9' };
  const td = `padding:5px 8px;border-top:1px solid ${C.line}`;
  const h3 = (t: string) => `<div style="font-size:12px;color:${C.muted};font-weight:bold;margin:14px 0 4px">${t}</div>`;
  return `<!doctype html><html lang="ko"><body style="margin:0;padding:0;background:${C.bg}">
<div style="max-width:720px;margin:0 auto;padding:20px 14px;font-family:'Malgun Gothic','맑은 고딕',sans-serif;font-size:14px;line-height:1.6;color:${C.text}">
<div style="font-size:20px;font-weight:bold">고객 동정 주간 리포트</div>
<div style="color:${C.muted};font-size:12px">${esc(d.from)} ~ ${esc(d.to)} · AI 요약: ${d.llmOk ? esc(d.llmNote) : `미사용 (${esc(d.llmNote)})`}${d.dailyReports < 7 ? ` · 일일 수집 ${d.dailyReports}/7일` : ''}</div>
${h3('대상별 활동량')}
<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13px;background:#ffffff">
<tr style="color:${C.muted};font-size:12px"><td style="padding:5px 8px">분류</td><td style="padding:5px 8px">대상</td><td style="padding:5px 8px" align="right">자료</td><td style="padding:5px 8px" align="right">전주 대비</td><td style="padding:5px 8px" align="right">사건</td><td style="padding:5px 8px" align="right">인물 동정</td></tr>
${d.sections.map((s) => `<tr><td style="${td};color:${C.muted}">${esc(s.customer.relation)}</td><td style="${td}">${esc(s.customer.name)}</td><td style="${td}" align="right">${s.itemCount}</td><td style="${td}" align="right">${delta(s.itemCount, s.prevItemCount)}</td><td style="${td}" align="right">${s.storyCount}</td><td style="${td}" align="right">${s.events.length}</td></tr>`).join('')}</table>
${d.sections.filter((s) => s.itemCount || s.events.length).map((s) => `<div style="border:1px solid ${C.line};border-radius:6px;padding:14px 16px;margin-top:14px;background:#ffffff">
<div style="font-size:16px;font-weight:bold">${esc(s.customer.name)} <span style="font-size:12px;font-weight:normal;color:${C.muted}">${esc(s.customer.relation)}</span></div>
${s.highlights.length ? h3('주간 핵심 동정') + `<ul style="margin:0;padding-left:18px">${s.highlights.map((h) => `<li style="margin:3px 0">${esc(h.text)} <span style="color:${C.muted};font-size:12px">[${h.refs.join('][')}]</span></li>`).join('')}</ul>` : ''}
${s.implication ? h3('시사점 (AI 초안 — 담당자 확인 필요)') + `<div>${esc(s.implication.text)}</div>` : ''}
${s.stories.length ? h3('주요 사건 (보도 건수 순)') + `<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13px">${s.stories.slice(0, 5).map((t, i) =>
    `<tr><td style="${td};color:${C.muted};width:24px;vertical-align:top">${i + 1}</td><td style="${td}"><a href="${esc(t.url)}" style="color:${C.accent};text-decoration:none">${esc(t.title)}</a> <span style="color:${C.muted};font-size:12px">보도 ${t.count}건 · ${t.days}일간${t.ongoing ? ' · 지난주부터' : ''}</span></td></tr>`).join('')}</table>` : ''}
${s.events.length ? h3(`인물 동정 (${s.events.length}건)`) + `<ul style="margin:0;padding-left:18px">${s.events.slice(0, 8).map((e) => `<li style="margin:3px 0"><b>${esc(e.name)}</b> ${esc(e.title)}${e.status !== 'confirmed' ? ' (후보)' : ''} — ${esc(e.summary)}</li>`).join('')}</ul>` : ''}
</div>`).join('')}
<div style="color:${C.muted};font-size:12px;margin-top:16px">전체 내용은 첨부 파일에서 확인하세요. 요약·시사점·인물 후보는 AI가 만든 초안이며 원문으로 확인해야 합니다.</div>
</div></body></html>`;
}

let running = false;
export const isWeeklyRunning = () => running;

/** 주간 리포트를 만들어 저장하고(HTML·엑셀·PDF), 자동 실행이면 메일로 보낸다. 수집은 하지 않는다. */
export async function runWeekly(trigger: 'schedule' | 'manual', now = new Date()): Promise<{ reportId: number } | null> {
  if (running) return null;
  running = true;
  try {
    const data = await buildWeekly(trigger, now);
    const html = renderWeekly(data);
    const fileName = `weekly-${data.from}_${data.to}-${data.createdAt.slice(11, 19).replace(/:/g, '')}.html`;
    writeFileSync(join(config.reportsDir, fileName), html, 'utf8');
    const total = data.sections.reduce((n, s) => n + s.itemCount, 0);
    const reportId = Number(run(
      `INSERT INTO reports (kind, report_date, created_at, trigger, llm_used, item_count, file_name, html, email_html, email_subject, data_json) VALUES ('weekly',?,?,?,?,?,?,?,?,?,?)`,
      data.date, data.createdAt, trigger, data.llmOk ? 1 : 0, total, fileName, html, renderWeeklyEmail(data),
      `[고객 동정] 주간 리포트 ${data.from} ~ ${data.to} — 자료 ${total}건`, JSON.stringify(data)).lastInsertRowid);
    if (config.xlsxEnabled) await makeXlsx(reportId);
    if (config.pdfEnabled) await makePdf(reportId);
    if (data.sections.length && (trigger !== 'manual' || config.mailOnManual)) await sendReport(reportId);
    return { reportId };
  } finally {
    running = false;
  }
}

/** 오늘이 주간 리포트 요일이고 아직 만들지 않았으면 true */
export function weeklyDue(now = new Date()): boolean {
  if (config.weeklyDay < 0) return false;
  const dow = new Date(`${kstDate(now)}T12:00:00+09:00`).getUTCDay();
  return dow === config.weeklyDay && !get(`SELECT 1 FROM reports WHERE kind='weekly' AND trigger='schedule' AND report_date=? LIMIT 1`, kstDate(now));
}
