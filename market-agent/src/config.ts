import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '..');

const envFile = join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = (k: string, d: string) => (process.env[k] ?? '').trim() || d;

export const config = {
  host: env('HOST', '127.0.0.1'),
  port: Number(env('PORT', '3100')),
  reportCron: env('REPORT_CRON', '0 7 * * *'),
  timezone: 'Asia/Seoul',
  dataDir: resolve(ROOT, env('DATA_DIR', 'data')),
  reportsDir: resolve(ROOT, env('REPORTS_DIR', 'reports')),
  ollamaUrl: env('OLLAMA_URL', 'http://127.0.0.1:11434').replace(/\/$/, ''),
  ollamaModel: env('OLLAMA_MODEL', 'qwen3.5:9b'),
  naverId: env('NAVER_CLIENT_ID', ''),
  naverSecret: env('NAVER_CLIENT_SECRET', ''),
  lookbackDays: Math.max(1, Number(env('LOOKBACK_DAYS', '2')) || 2),
  smtpHost: env('SMTP_HOST', ''),
  smtpPort: Number(env('SMTP_PORT', '587')),
  smtpSecure: env('SMTP_SECURE', env('SMTP_PORT', '587') === '465' ? 'true' : 'false') === 'true',
  smtpUser: env('SMTP_USER', ''),
  smtpPass: env('SMTP_PASS', ''),
  mailFrom: env('MAIL_FROM', env('SMTP_USER', '')),
  mailTo: env('MAIL_TO', '').split(/[,;\s]+/).filter((a) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)),
  mailOnManual: env('MAIL_ON_MANUAL', 'false') === 'true',
  // 주간 리포트 요일: 0=일 1=월 … 6=토, -1이면 자동 생성 안 함
  weeklyDay: (() => { const n = Number(env('WEEKLY_DAY', '1')); return Number.isInteger(n) && n >= -1 && n <= 6 ? n : 1; })(),
  xlsxEnabled: env('XLSX_ENABLED', 'true') === 'true',
  pdfEnabled: env('PDF_ENABLED', 'true') === 'true',
  pdfBrowser: env('PDF_BROWSER', ''),
  // 아래 두 값은 테스트에서 모의 서버로 바꾸기 위한 것으로, 평소에는 건드리지 않는다.
  googleNewsBase: env('GOOGLE_NEWS_BASE', 'https://news.google.com').replace(/\/$/, ''),
  naverApiBase: env('NAVER_API_BASE', 'https://openapi.naver.com').replace(/\/$/, ''),
};

mkdirSync(config.dataDir, { recursive: true });
mkdirSync(config.reportsDir, { recursive: true });

/** 한국시간 기준 날짜 문자열(YYYY-MM-DD) */
export function kstDate(d: Date = new Date()): string {
  return d.toLocaleDateString('sv-SE', { timeZone: config.timezone });
}
/** 한국시간 기준 "YYYY-MM-DD HH:mm" */
export function kstDateTime(d: Date | string | null | undefined): string {
  if (!d) return '';
  const dt = typeof d === 'string' ? new Date(d) : d;
  if (isNaN(dt.getTime())) return '';
  return dt.toLocaleString('sv-SE', { timeZone: config.timezone }).slice(0, 16);
}
