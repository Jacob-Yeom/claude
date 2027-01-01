import cron from 'node-cron';
import { config } from './config.js';
import { all, db, run } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

/**
 * 화면에서 바꿀 수 있는 설정. 저장하면 DB에 남고 .env 값보다 우선한다.
 * 보안상 화면에서 바꾸면 안 되는 값(접속 주소 HOST/PORT, 실행 파일 경로 PDF_BROWSER)은 여기에 넣지 않는다.
 */
type Kind = 'text' | 'url' | 'int' | 'bool' | 'secret' | 'emails' | 'cron';
const FIELDS: Record<string, { kind: Kind; min?: number; max?: number; label: string }> = {
  ollamaUrl: { kind: 'url', label: 'Ollama 주소' },
  ollamaModel: { kind: 'text', label: 'AI 모델' },
  naverId: { kind: 'text', label: '네이버 Client ID' },
  naverSecret: { kind: 'secret', label: '네이버 Client Secret' },
  lookbackDays: { kind: 'int', min: 1, max: 14, label: '수집 기간(일)' },
  smtpHost: { kind: 'text', label: '메일 서버 주소' },
  smtpPort: { kind: 'int', min: 1, max: 65535, label: '메일 서버 포트' },
  smtpUser: { kind: 'text', label: '메일 계정' },
  smtpPass: { kind: 'secret', label: '메일 비밀번호' },
  mailFrom: { kind: 'text', label: '보내는 사람' },
  mailTo: { kind: 'emails', label: '받는 사람' },
  mailOnManual: { kind: 'bool', label: '수동 실행 때도 메일 발송' },
  reportCron: { kind: 'cron', label: '일일 리포트 시각' },
  weeklyDay: { kind: 'int', min: -1, max: 6, label: '주간 리포트 요일' },
  pdfEnabled: { kind: 'bool', label: 'PDF 저장' },
  xlsxEnabled: { kind: 'bool', label: '엑셀 저장' },
};
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const cfg = config as unknown as Record<string, any>;

function apply(key: string, raw: string) {
  const f = FIELDS[key];
  if (!f) return;
  cfg[key] = f.kind === 'int' ? Number(raw) : f.kind === 'bool' ? raw === 'true'
    : f.kind === 'emails' ? raw.split(',').filter(Boolean) : f.kind === 'url' ? raw.replace(/\/$/, '') : raw;
  if (key === 'smtpPort') config.smtpSecure = config.smtpPort === 465;   // 465는 처음부터 암호화, 그 외는 STARTTLS
}

/** 저장된 설정을 읽어 적용한다. 프로그램 시작 시 한 번 부른다. */
export function loadSettings() {
  for (const r of all<{ key: string; value: string }>('SELECT key, value FROM settings')) apply(r.key, r.value);
}

/** 화면에 보낼 현재 값. 비밀번호·키는 값 대신 '설정됨' 여부만 보낸다. */
export function publicSettings() {
  const out: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(FIELDS)) {
    out[k] = f.kind === 'secret' ? { set: !!cfg[k] } : f.kind === 'emails' ? (cfg[k] as string[]).join(', ') : cfg[k];
  }
  return out;
}

/**
 * 설정 저장. 문제가 있으면 아무것도 저장하지 않고 오류 목록을 돌려준다.
 * 비밀 값은 빈 칸이면 기존 값을 유지하고, clear에 이름을 넣으면 지운다.
 */
export function saveSettings(input: Record<string, unknown>, clear: string[] = []): { ok: boolean; errors: string[]; cronChanged: boolean } {
  const errors: string[] = [];
  const next: [string, string][] = [];
  for (const [k, f] of Object.entries(FIELDS)) {
    if (f.kind === 'secret' && clear.includes(k)) { next.push([k, '']); continue; }
    if (!(k in input)) continue;
    const v = input[k];
    const s = String(v ?? '').trim();
    switch (f.kind) {
      case 'secret':
        if (s) next.push([k, s.slice(0, 300)]);
        break;
      case 'text':
        if (k === 'ollamaModel' && !s) errors.push(`${f.label}: 비워 둘 수 없습니다.`);
        else next.push([k, s.slice(0, 200)]);
        break;
      case 'url':
        try {
          if (!['http:', 'https:'].includes(new URL(s).protocol)) throw 0;
          next.push([k, s]);
        } catch { errors.push(`${f.label}: http:// 또는 https:// 로 시작하는 주소여야 합니다.`); }
        break;
      case 'int': {
        const n = Number(s);
        if (!s || !Number.isInteger(n) || n < f.min! || n > f.max!) errors.push(`${f.label}: ${f.min}~${f.max} 사이의 정수여야 합니다.`);
        else next.push([k, String(n)]);
        break;
      }
      case 'bool':
        next.push([k, v === true || s === 'true' ? 'true' : 'false']);
        break;
      case 'emails': {
        const list = s.split(/[,;\s]+/).filter(Boolean);
        const bad = list.filter((a) => !EMAIL.test(a));
        if (bad.length) errors.push(`${f.label}: 주소 형식이 잘못됨 (${bad.slice(0, 3).join(', ')})`);
        else next.push([k, list.join(',')]);
        break;
      }
      case 'cron':
        if (!cron.validate(s)) errors.push(`${f.label}: 시각 형식이 잘못됐습니다.`);
        else next.push([k, s]);
        break;
    }
  }
  if (errors.length) return { ok: false, errors, cronChanged: false };
  const before = config.reportCron;
  for (const [k, v] of next) {
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);
    apply(k, v);
  }
  return { ok: true, errors: [], cronChanged: before !== config.reportCron };
}
