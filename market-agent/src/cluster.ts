import type { Item } from './db.js';

export interface Group { rep: Item; members: Item[] }   // members에는 rep도 포함된다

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
const SIM_WITH_NUMBER = 0.3;   // 같은 금액·수량이 나오면 더 낮은 유사도로도 같은 사건으로 본다

/**
 * 같은 사건을 다룬 유사 기사를 묶는다(제목 글자쌍 유사도 기준).
 * 묶음의 대표는 가장 먼저 발행된 기사다. 입력 순서(최신순)는 묶음 순서로 유지된다.
 */
export function clusterItems(items: Item[], stopWords: string[] = []): Group[] {
  const feats = items.map((it) => ({ bg: bigrams(normalize(it.title, stopWords)), nums: numbers(it.title) }));
  const similar = (i: number, j: number) => {
    const d = dice(feats[i].bg, feats[j].bg);
    if (d >= SIM_THRESHOLD) return true;
    if (d < SIM_WITH_NUMBER) return false;
    for (const n of feats[i].nums) if (feats[j].nums.has(n)) return true;
    return false;
  };
  const groups: number[][] = [];
  items.forEach((_, i) => {
    const g = groups.find((members) => members.some((j) => similar(i, j)));
    if (g) g.push(i); else groups.push([i]);
  });
  const time = (it: Item) => (it.published_at ? new Date(it.published_at).getTime() : Infinity);
  return groups.map((idx) => {
    const members = idx.map((i) => items[i]);
    const rep = members.reduce((a, b) => (time(b) < time(a) ? b : a));
    return { rep, members };
  });
}
