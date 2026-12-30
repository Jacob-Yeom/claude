import { run, type Customer, type Item } from './db.js';
import { chatJson } from './llm.js';
import { kstDateTime } from './config.js';
import { PEOPLE_WORDS } from './collectors/types.js';
import type { Group } from './cluster.js';

export interface Highlight { text: string; refs: number[] }       // refs = 자료 번호(1부터)
export interface PersonFinding { name: string; title: string; event: string; itemId: number }
export interface Analysis {
  llmUsed: boolean;
  highlights: Highlight[];
  implication: Highlight | null;
  people: PersonFinding[];
}

const TITLES = ['대표이사', '부회장', '회장', '부사장', '사장', '전무', '상무', '이사장', '이사', '본부장', '사업부장',
  '센터장', '연구소장', '실장', '팀장', '원장', '소장', '청장', '차관', '장관', '위원장', '총장', '단장', '국장', '과장', 'CEO', 'CTO', 'CFO', 'COO'];
const T = TITLES.join('|');
// 흔한 성씨로 시작하는 이름만 받는다(일반 단어 오탐 방지).
const SURNAMES = '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용';
const NOT_NAMES = new Set([...PEOPLE_WORDS, '조직', '개편', '발탁', '교체', '유임', '연임', '이동', '전보', '임원', '인선', '발령', '이사회', '주주', '정기', '주총', '신임', '전임', '현직', '전직', '차기', '후임', '우리', '해당', '신규', '초대', '공동', '각자', '사내', '사외', '등기', '수석', '담당', '총괄', '겸임']);
const NAME_TITLE = new RegExp(`([가-힣]{2,4})\\s?(${T})(?![가-힣])`, 'g');
const TITLE_NAME = new RegExp(`(${T})(?:에|로|으로)?\\s([가-힣]{2,4})(?:\\s?(?:씨|전|현)|[\\s,.·"'’”)\\]]|$)`, 'g');


/** 분류별로 AI가 시사점을 쓸 때의 관점 */
export const RELATION_VIEW: Record<string, string> = {
  '고객': '기존 고객이다. 추가 수주·관계 유지 관점에서 본다.',
  '잠재고객': '아직 거래가 없는 잠재 고객이다. 신규 제안 기회 관점에서 본다.',
  '경쟁사': '경쟁사다. 영업 기회가 아니라 경쟁 동향(수주·신제품·제휴·인력)과 우리의 대응 관점에서 본다.',
  '협력사': '협력사다. 공동 사업 기회와 협력 관계에 미칠 영향 관점에서 본다.',
  '기타': '참고 대상이다. 시장 동향 파악 관점에서 본다.',
};

const names = (c: Customer) => [c.name, ...c.aliases.split(',').map((x) => x.trim()).filter(Boolean)];

const SYSTEM = `당신은 B2B 영업·사업개발 담당자를 돕는 시장분석 보조원이다.
규칙:
- 제공된 [자료]에 적힌 내용만 사용한다. 자료에 없는 사실·수치·인물을 만들지 않는다.
- 모든 문장에는 근거가 된 자료 번호를 refs에 적는다.
- 고객과 무관한 자료(동명이인, 단순 언급, 광고)는 irrelevant에 번호를 적고 요약에 쓰지 않는다.
- 인물은 자료에 이름과 직함이 함께 나온, 해당 고객 소속 인물만 적는다. 연락처·사생활 정보는 적지 않는다.
- '후속 보도'로 표시된 자료는 이미 보고된 사건의 연속이다. 새 사건처럼 쓰지 말고, 새로 추가된 내용이 있을 때만 '후속'임을 밝혀 적는다.
- 반드시 아래 형식의 JSON만 출력한다.`;

/** 고객 1곳의 신규 자료를 요약하고 인물 동정을 뽑는다. LLM이 없으면 규칙 기반으로 인물만 뽑는다. */
export async function analyzeCustomer(customer: Customer, groups: Group[], useLlm: boolean): Promise<Analysis> {
  // 유사 기사는 대표 1건만 보내고, 보도 매체 수를 중요도 신호로 함께 준다.
  const topGroups = groups.slice(0, 30);
  const top = topGroups.map((g) => g.rep);
  if (useLlm && top.length) {
    const docs = top.map((it, i) =>
      `[${i + 1}] (${it.source}${it.publisher ? '/' + it.publisher : ''}${topGroups[i].members.length > 1 ? `, 유사 보도 ${topGroups[i].members.length}건` : ''}${topGroups[i].prior ? `, 후속 보도(최초 보도 ${kstDateTime(topGroups[i].prior!.rep.published_at ?? topGroups[i].prior!.rep.collected_at).slice(5, 10)})` : ''}) ${it.title}${it.snippet ? ' — ' + it.snippet.slice(0, 200) : ''}`).join('\n');
    const user = `대상: ${customer.name} (${customer.type}, 분류: ${customer.relation})${customer.aliases ? ' / 별칭: ' + customer.aliases : ''}
분류 설명: ${RELATION_VIEW[customer.relation] ?? RELATION_VIEW['기타']}
${customer.memo ? '관심사항: ' + customer.memo + '\n' : ''}
[자료]
${docs}

출력 형식:
{"highlights":[{"text":"주요 동정 한 문장","refs":[1]}],
 "implication":{"text":"분류 설명의 관점에 맞춘 시사점 한두 문장(근거가 부족하면 빈 문자열)","refs":[1]},
 "people":[{"name":"홍길동","title":"직함","event":"선임/승진/발언 등 한 줄","ref":1}],
 "irrelevant":[2]}
highlights는 중요도 순으로 최대 5개.`;
    const out = await chatJson(SYSTEM, user);
    if (out && typeof out === 'object') return validate(out, topGroups);
  }
  return { llmUsed: false, highlights: [], implication: null, people: rulePeople(groups.flatMap((g) => [g.rep, ...g.members.filter((m) => m !== g.rep)]), names(customer), groups) };
}

/** LLM 출력 검증: 근거 번호가 실재하지 않는 문장, 자료에 이름이 없는 인물은 버린다. */
function validate(out: any, groups: Group[]): Analysis {
  const items = groups.map((g) => g.rep);
  const okRefs = (r: any): number[] =>
    [...new Set((Array.isArray(r) ? r : [r]).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= items.length))];
  const irrelevant = new Set(okRefs(out.irrelevant ?? []));
  for (const n of irrelevant) {
    for (const m of groups[n - 1].members) {   // 묶음 전체에 반영
      m.relevant = 0;
      run('UPDATE items SET relevant=0 WHERE id=?', m.id);
    }
  }
  const clean = (h: any): Highlight | null => {
    const text = String(h?.text ?? '').trim();
    const refs = okRefs(h?.refs ?? []).filter((n) => !irrelevant.has(n));
    return text && refs.length ? { text: text.slice(0, 400), refs } : null;
  };
  const highlights = (Array.isArray(out.highlights) ? out.highlights : []).map(clean).filter(Boolean).slice(0, 5) as Highlight[];
  const people: PersonFinding[] = [];
  for (const p of Array.isArray(out.people) ? out.people : []) {
    const name = String(p?.name ?? '').trim();
    const [ref] = okRefs(p?.ref);
    if (!ref || irrelevant.has(ref) || !/^[가-힣]{2,4}$|^[A-Za-z][A-Za-z .'-]{2,30}$/.test(name)) continue;
    const it = items[ref - 1];
    if (!(it.title + ' ' + it.snippet).includes(name)) continue;   // 자료에 이름이 실제로 있어야 한다
    people.push({ name, title: String(p?.title ?? '').trim().slice(0, 40), event: String(p?.event ?? '').trim().slice(0, 200), itemId: it.id });
  }
  return { llmUsed: true, highlights, implication: clean(out.implication), people };
}

/** 규칙 기반 인물 추출: "홍길동 대표", "대표에 홍길동" 형태만 잡는다(오탐 가능 → 후보로만 등록). */
export function rulePeople(items: Item[], orgNames: string[] = [], groups: Group[] = []): PersonFinding[] {
  // 근거는 묶음의 대표 자료로 통일한다(리포트 번호와 맞추기 위해).
  const repOf = new Map<number, number>();
  for (const g of groups) for (const m of g.members) repOf.set(m.id, g.rep.id);
  const found = new Map<string, PersonFinding>();
  const reEsc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "홍길동 가나테크 부사장" 형태
  const NAME_ORG_TITLE = orgNames.length ? new RegExp(`([가-힣]{2,4})\\s(?:${orgNames.map(reEsc).join('|')})\\s(${T})(?![가-힣])`, 'g') : null;
  for (const it of items) {
    const text = `${it.title} ${it.snippet}`;
    const add = (name: string, title: string) => {
      if (!SURNAMES.includes(name[0]) || NOT_NAMES.has(name) || found.has(name)) return;
      if (TITLES.some((t) => name.includes(t)) || orgNames.some((o) => o.includes(name) || name.includes(o))) return;
      found.set(name, { name, title, event: it.title.slice(0, 200), itemId: repOf.get(it.id) ?? it.id });
    };
    if (NAME_ORG_TITLE) for (const m of text.matchAll(NAME_ORG_TITLE)) add(m[1], m[2]);
    for (const m of text.matchAll(NAME_TITLE)) add(m[1], m[2]);
    for (const m of text.matchAll(TITLE_NAME)) add(m[2], m[1]);
  }
  return [...found.values()];
}
