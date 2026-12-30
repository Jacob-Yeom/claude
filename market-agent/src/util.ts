export const UA = 'Mozilla/5.0 (compatible; MarketAgent/0.1)';

export async function fetchRaw(url: string, headers: Record<string, string> = {}, timeoutMs = 15000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  }).catch((e: any) => { throw new Error(e?.name === 'TimeoutError' ? '응답 시간 초과' : '접속 실패(네트워크 확인)'); });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

/** 본문을 문자셋(EUC-KR 등)을 고려해 문자열로 읽는다. */
export async function fetchText(url: string, headers: Record<string, string> = {}): Promise<string> {
  const res = await fetchRaw(url, headers);
  const buf = Buffer.from(await res.arrayBuffer());
  let charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1];
  if (!charset) charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 2048).toString('latin1'))?.[1];
  try { return new TextDecoder((charset ?? 'utf-8').toLowerCase()).decode(buf); }
  catch { return buf.toString('utf8'); }
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function stripHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&(\w+);/g, (m, n) => ENT[n] ?? m)
    .replace(/\s+/g, ' ').trim();
}

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export const titleKey = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 80);

export function isHttpUrl(u: string): boolean {
  try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; }
}

export function toIso(d: unknown): string | null {
  if (!d) return null;
  const dt = new Date(String(d));
  return isNaN(dt.getTime()) ? null : dt.toISOString();
}
