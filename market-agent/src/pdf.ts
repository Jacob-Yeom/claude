import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { get, run } from './db.js';

/**
 * PDF는 PC에 이미 설치된 Edge/Chrome을 화면 없이 실행해 만든다(추가 설치·유료 서비스 없음).
 * .env의 PDF_BROWSER로 실행 파일 경로를 직접 지정할 수 있다.
 */
let cached: string | null | undefined;
export function findBrowser(): string | null {
  if (cached !== undefined) return cached;
  const candidates: string[] = [];
  if (config.pdfBrowser) candidates.push(config.pdfBrowser);
  if (process.platform === 'win32') {
    const roots = [process.env['PROGRAMFILES(X86)'], process.env.PROGRAMFILES, process.env.LOCALAPPDATA].filter(Boolean) as string[];
    for (const r of roots) candidates.push(join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    for (const r of roots) candidates.push(join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  } else {
    const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
    for (const dir of (process.env.PATH ?? '').split(delimiter)) for (const n of names) candidates.push(join(dir, n));
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  }
  cached = candidates.find((c) => existsSync(c)) ?? null;
  return cached;
}

// 인쇄용: 밝은 배경, 접힌 '유사 보도' 목록은 모두 펼친다.
const PRINT_CSS = `<style>
:root{--bg:#ffffff;--panel:#ffffff;--line:#cfd8e3;--text:#1a2433;--muted:#5d6b80;--accent:#1d4f8f;--warn:#9a5f00}
@page{size:A4;margin:14mm 12mm}
body{font-size:12px;-webkit-print-color-adjust:exact;print-color-adjust:exact}.wrap{max-width:none;padding:0}
.card{padding:12px 14px;margin-top:12px}h1{font-size:19px}h2{font-size:15px}
table{font-size:11px}tr,li,.kpi,h2,h3{break-inside:avoid}h2,h3{break-after:avoid}
summary{list-style:none;color:var(--muted)}summary::-webkit-details-marker{display:none}
a{color:var(--accent)}
</style>`;

export function toPrintHtml(html: string): string {
  return html
    .replace(/<details>/g, '<details open>')
    .replace(/유사 보도 (\d+)건 펼치기/g, '유사 보도 $1건')
    .replace('</head>', `${PRINT_CSS}</head>`);
}

interface Row { id: number; file_name: string; html: string; pdf_file: string }
export const pdfPath = (fileName: string) => join(config.reportsDir, fileName);

/** 리포트를 PDF로 저장한다. 이미 있으면 그대로 쓴다. 실패해도 예외를 던지지 않는다. */
export async function makePdf(reportId: number): Promise<{ ok: boolean; file?: string; note?: string }> {
  const r = get<Row>('SELECT id, file_name, html, pdf_file FROM reports WHERE id=?', reportId);
  if (!r) return { ok: false, note: '리포트 없음' };
  if (r.pdf_file && existsSync(pdfPath(r.pdf_file))) return { ok: true, file: r.pdf_file };
  const browser = findBrowser();
  if (!browser) return { ok: false, note: 'PDF 생성 불가: Edge/Chrome을 찾지 못함 (.env의 PDF_BROWSER에 경로 지정)' };

  const pdfFile = r.file_name.replace(/\.html$/, '.pdf');
  const out = pdfPath(pdfFile);
  const tmp = mkdtempSync(join(tmpdir(), 'ma-pdf-'));
  try {
    const src = join(tmp, 'print.html');
    writeFileSync(src, toPrintHtml(r.html), 'utf8');
    const args = [
      '--headless', '--disable-gpu', '--no-first-run', '--disable-extensions',
      '--disable-background-networking', '--disable-component-update', '--disable-sync',   // 브라우저의 자체 업데이트 통신 차단
      `--user-data-dir=${join(tmp, 'profile')}`,   // 사용 중인 브라우저와 충돌하지 않도록 임시 프로필 사용
      '--no-pdf-header-footer', `--print-to-pdf=${out}`,
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      pathToFileURL(src).href,
    ];
    await new Promise<void>((resolve, reject) => {
      execFile(browser, args, { timeout: 90_000, windowsHide: true }, (err) => (err ? reject(err) : resolve()));
    });
    if (!existsSync(out) || statSync(out).size < 1000) throw new Error('PDF 파일이 만들어지지 않음');
    run('UPDATE reports SET pdf_file=? WHERE id=?', pdfFile, r.id);
    return { ok: true, file: pdfFile };
  } catch (e: any) {
    return { ok: false, note: `PDF 생성 실패: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}` };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
