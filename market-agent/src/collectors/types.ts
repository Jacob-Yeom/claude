import type { Customer } from '../db.js';

export interface RawItem {
  source: 'news' | 'naver_news' | 'blog' | 'cafe' | 'homepage';
  category: 'news' | 'people';
  title: string;
  url: string;
  snippet: string;
  publisher: string;
  published_at: string | null;
}
export interface CollectContext {
  customer: Customer;
  names: string[];          // 고객명 + 별칭
  personNames: string[];    // 확정된 인물 이름
}
export interface CollectResult { label: string; items: RawItem[]; error?: string; skipped?: string }

export const PEOPLE_WORDS = ['인사', '선임', '취임', '승진', '내정', '임명', '영입', '퇴임', '사임'];
export const PEOPLE_RE = new RegExp(PEOPLE_WORDS.join('|'));
