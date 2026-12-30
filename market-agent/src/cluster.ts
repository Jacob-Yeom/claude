import type { Item } from './db.js';

export interface Group {
  rep: Item;            // 이번 수집분 중 가장 먼저 발행된 기사
  members: Item[];      // 이번 수집분(rep 포함)
  prior?: { rep: Item; count: number };   // 이전에 보도된 같은 사건의 대표 기사와 그 묶음의 건수 → 있으면 '후속 보도'
}

/** 제목을 비교용으로 정리한다: 고객명·머리말([단독] 등)·기호를 빼고 숫자의 쉼표를 없앤다. */
function normalize(title: string, stop: string[]): string {
  let t = title.toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)|<[^>]*>/g, ' ').replace(/(\d),(?=\d)/g, '$1');
  for (const s of stop) t = t.split(s.toLowerCase()).join(' ');
  return t.replace(/[^\p{L}\p{N}]/gu, '');
}
function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}
/** 금액·수량처럼 사건을 특정하는 숫자(3자리 이상 또는 단위가 붙은 숫자) */
function numbers(title: string): Set<string> {
  const t = title.replace(/(\d),(?=\d)/g, '$1').replace(/(\d)천(\d{3})/g, '$1$2');
  return new Set([...t.matchAll(/\d+(?:\.\d+)?(?=\s?(?:억|조|만|톤|대|척|기|%|원))/g)].map((m) => m[0]).filter((n) => n.length >= 2));
}
function dice(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const x of a) if (b.has(x)) hit++;
  return (2 * hit) / (a.size + b.size);
}

export const SIM_THRESHOLD = 0.45;
export const FOLLOWUP_DAYS = 7;   // 며칠 전 보도까지 같은 사건의 후속으로 볼지
const SIM_WITH_NUMBER = 0.3;   // 같은 금액·수량이 나오면 더 낮은 유사도로도 같은 사건으로 본다

/**
 * 같은 사건을 다룬 유사 기사를 묶는다(제목 글자쌍 유사도 기준).
 * 묶음의 대표는 가장 먼저 발행된 기사다. 입력 순서(최신순)는 묶음 순서로 유지된다.
 * priorItems(최근 며칠간 이미 보고된 자료)를 주면, 그와 같은 사건인 묶음에 prior를 채운다.
 */
export function clusterItems(items: Item[], stopWords: string[] = [], priorItems: Item[] = []): Group[] {
  const feat = (it: Item) => ({ bg: bigrams(normalize(it.title, stopWords)), nums: numbers(it.title) });
  type Feat = ReturnType<typeof feat>;
  const sim = (a: Feat, b: Feat) => {
    const d = dice(a.bg, b.bg);
    if (d >= SIM_THRESHOLD) return true;
    if (d < SIM_WITH_NUMBER) return false;
    for (const n of a.nums) if (b.nums.has(n)) return true;
    return false;
  };
  const feats = items.map(feat);
  const similar = (i: number, j: number) => sim(feats[i], feats[j]);
  const groups: number[][] = [];
  items.forEach((_, i) => {
    const g = groups.find((members) => members.some((j) => similar(i, j)));
    if (g) g.push(i); else groups.push([i]);
  });
  const time = (it: Item) => (it.published_at ? new Date(it.published_at).getTime() : Infinity);
  const pick = (members: Item[]) => members.reduce((a, b) => (time(b) < time(a) ? b : a));
  const out: Group[] = groups.map((idx) => {
    const members = idx.map((i) => items[i]);
    return { rep: pick(members), members };
  });
  if (!priorItems.length) return out;

  // 이전 보도와 비교: 같은 사건이면 그 묶음의 '후속 보도'로 잇는다.
  const priorFeats = priorItems.map(feat);
  const rootOf = (p: Item) => p.group_id ?? p.id;
  const priorById = new Map(priorItems.map((p) => [p.id, p]));
  const merged = new Map<number, Group>();   // 이전 묶음 id → 후속 묶음
  const result: Group[] = [];
  groups.forEach((idx, gi) => {
    const g = out[gi];
    const hit = priorItems.findIndex((_, pj) => idx.some((i) => sim(feats[i], priorFeats[pj])));
    if (hit < 0) { result.push(g); return; }
    const root = rootOf(priorItems[hit]);
    const existing = merged.get(root);
    if (existing) {   // 같은 이전 사건에 이어지는 묶음이 둘이면 하나로 합친다
      existing.members.push(...g.members);
      existing.rep = pick(existing.members);
      return;
    }
    const same = priorItems.filter((p) => rootOf(p) === root);
    g.prior = { rep: priorById.get(root) ?? pick(same), count: same.length };
    merged.set(root, g);
    result.push(g);
  });
  return result;
}
