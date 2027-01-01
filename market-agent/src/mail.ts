import nodemailer from 'nodemailer';
import { config, kstDateTime } from './config.js';
import { get, run } from './db.js';
import { esc } from './util.js';
import type { ReportData } from './report.js';
import { existsSync } from 'node:fs';
import { pdfPath } from './pdf.js';
import { xlsxPath } from './xlsx.js';

export const mailConfigured = () => !!(config.smtpHost && config.mailTo.length && (config.mailFrom || config.smtpUser));

const C = { text: '#1f2a3a', muted: '#6b7a90', line: '#d9e0ea', accent: '#1d4f8f', warn: '#a86a00', bg: '#f4f6f9' };
const link = (url: string, text: string) => `<a href="${esc(url)}" style="color:${C.accent};text-decoration:none">${esc(text)}</a>`;
const MAX_ROWS = 8;

/**
 * 메일 본문용 요약 HTML. 메일 프로그램(Outlook·Gmail)은 리포트 화면의 스타일을 제대로 못 그리므로
 * 인라인 스타일의 단순한 표로 만들고, 전체 리포트는 첨부 파일로 보낸다.
 */
export function renderEmail(d: ReportData): string {
  const groups = d.sections.reduce((n, s) => n + s.groups.length, 0);
  const follow = d.sections.reduce((n, s) => n + s.groups.filter((g) => g.prior).length, 0);
  const events = d.sections.reduce((n, s) => n + s.events.length, 0);
  const quiet = d.sections.filter((s) => !s.groups.length && !s.events.length);
  const h3 = (t: string) => `<div style="font-size:12px;color:${C.muted};font-weight:bold;margin:14px 0 4px">${t}</div>`;

  const section = (s: ReportData['sections'][number]) => {
    const a = s.analysis;
    const hl = a.highlights.length
      ? h3('주요 동정') + `<ul style="margin:0;padding-left:18px">${a.highlights.map((h) => `<li style="margin:3px 0">${esc(h.text)} <span style="color:${C.muted};font-size:12px">[${h.refs.join('][')}]</span></li>`).join('')}</ul>`
      : '';
    const imp = a.implication ? h3('시사점 (AI 초안 — 담당자 확인 필요)') + `<div>${esc(a.implication.text)}</div>` : '';
    const ev = s.events.length ? h3('인물 동정') + `<ul style="margin:0;padding-left:18px">${s.events.map((e) =>
      `<li style="margin:3px 0"><span style="color:${e.type.includes('확인') ? C.warn : C.muted};font-size:12px">[${esc(e.type)}]</span> <b>${esc(e.person.name)}</b> ${esc(e.person.title)}${e.person.status !== 'confirmed' ? ' (후보)' : ''} — ${esc(e.summary)}</li>`).join('')}</ul>` : '';
    const rows = s.groups.slice(0, MAX_ROWS).map((g, i) => `<tr>
<td style="padding:5px 6px;border-top:1px solid ${C.line};color:${C.muted};vertical-align:top;width:24px">${i + 1}</td>
<td style="padding:5px 6px;border-top:1px solid ${C.line}">${link(g.rep.url, g.rep.title)}${g.prior ? ` <span style="color:${C.warn};font-size:12px">[후속]</span>` : ''}${g.members.length > 1 ? ` <span style="color:${C.muted};font-size:12px">외 ${g.members.length - 1}건</span>` : ''}
<div style="color:${C.muted};font-size:12px">${esc(g.rep.publisher)} · ${esc(kstDateTime(g.rep.published_at) || '일시 미상')}</div></td></tr>`).join('');
    const rest = s.groups.length - MAX_ROWS;
    const notes = s.statuses.filter((st) => !st.ok && st.note && !st.note.includes('미등록')).map((st) => `${esc(st.label)}: ${esc(st.note)}`);
    return `<div style="border:1px solid ${C.line};border-radius:6px;padding:14px 16px;margin-top:14px;background:#ffffff">
<div style="font-size:16px;font-weight:bold">${esc(s.customer.name)} <span style="font-size:12px;font-weight:normal;color:${C.muted}">${esc(s.customer.relation)} · ${esc(s.customer.type)} · 신규 자료 ${s.items.length}건 / ${s.groups.length}묶음</span></div>
${hl}${imp}${ev}
${s.groups.length ? h3(a.highlights.length ? '수집 자료' : '수집 자료 (AI 요약 미사용 — 제목 목록)') + `<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13px">${rows}</table>` : ''}
${rest > 0 ? `<div style="color:${C.muted};font-size:12px;margin-top:6px">… 외 ${rest}묶음은 첨부 파일에서 확인</div>` : ''}
${notes.length ? `<div style="color:${C.warn};font-size:12px;margin-top:8px">수집 제한: ${notes.join(' / ')}</div>` : ''}</div>`;
  };

  return `<!doctype html><html lang="ko"><body style="margin:0;padding:0;background:${C.bg}">
<div style="max-width:720px;margin:0 auto;padding:20px 14px;font-family:'Malgun Gothic','맑은 고딕',sans-serif;font-size:14px;line-height:1.6;color:${C.text}">
<div style="font-size:20px;font-weight:bold">고객 동정 일일 리포트</div>
<div style="color:${C.muted};font-size:12px">${esc(d.date)} · 생성 ${esc(kstDateTime(d.createdAt))} · AI 요약: ${d.llmOk ? esc(d.llmNote) : `미사용 (${esc(d.llmNote)})`}</div>
<table cellpadding="0" cellspacing="0" style="margin-top:12px;border-collapse:collapse"><tr>
${[['대상', d.sections.length], ['새 사건', groups - follow], ['후속 보도', follow], ['인물 동정', events]].map(([k, v]) =>
    `<td style="padding:8px 18px 8px 0"><div style="font-size:20px;font-weight:bold">${v}</div><div style="font-size:12px;color:${C.muted}">${k}</div></td>`).join('')}
</tr></table>
${quiet.length ? `<div style="color:${C.muted};font-size:12px;margin-top:6px">신규 동정 없음: ${quiet.map((s) => esc(s.customer.name)).join(', ')}</div>` : ''}
${d.sections.length ? '' : `<div style="margin-top:12px">등록된 고객이 없습니다.</div>`}
${d.sections.filter((s) => s.groups.length || s.events.length).map(section).join('')}
<div style="color:${C.muted};font-size:12px;margin-top:16px">전체 자료와 유사 보도 목록은 첨부 파일(PDF·엑셀·HTML)에서 확인하세요.<br>
요약·시사점·인물 후보는 AI가 만든 초안이며 원문으로 확인해야 합니다. 인물 정보는 공개 보도에 나온 직함·인사 동정만 다룹니다.</div>
</div></body></html>`;
}

export function mailSubject(d: ReportData): string {
  const groups = d.sections.reduce((n, s) => n + s.groups.length, 0);
  const follow = d.sections.reduce((n, s) => n + s.groups.filter((g) => g.prior).length, 0);
  return `[고객 동정] ${d.date} 일일 리포트 — 새 사건 ${groups - follow}건, 후속 ${follow}건`;
}

interface ReportRow { id: number; report_date: string; file_name: string; html: string; email_html: string; email_subject: string; pdf_file: string; xlsx_file: string }

function transport() {
  return nodemailer.createTransport({
    host: config.smtpHost, port: config.smtpPort, secure: config.smtpSecure,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass } : undefined,
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
  });
}

/** 설정 확인용 시험 메일 */
export async function sendTestMail(): Promise<{ ok: boolean; note: string }> {
  if (!mailConfigured()) return { ok: false, note: '메일 서버 주소, 보내는 사람(또는 계정), 받는 사람을 먼저 입력하세요.' };
  try {
    await transport().sendMail({
      from: config.mailFrom || config.smtpUser, to: config.mailTo, subject: '[고객 동정] 메일 설정 시험',
      text: '시장분석 Agent의 메일 설정이 정상입니다. 이 메일이 보이면 리포트 메일도 같은 주소로 발송됩니다.',
    });
    return { ok: true, note: `${config.mailTo.length}명에게 시험 메일을 보냈습니다. 받은편지함(스팸함 포함)을 확인하세요.` };
  } catch (e: any) {
    return { ok: false, note: `발송 실패: ${String(e?.message ?? e).slice(0, 200)}` };
  }
}

/** 저장된 리포트를 메일로 보낸다. 결과 문구를 돌려주고 DB에도 남긴다(실패해도 예외를 던지지 않는다). */
export async function sendReport(reportId: number): Promise<{ ok: boolean; status: string }> {
  const r = get<ReportRow>('SELECT id, report_date, file_name, html, email_html, email_subject, pdf_file, xlsx_file FROM reports WHERE id=?', reportId);
  if (!r) return { ok: false, status: '리포트 없음' };
  let ok = false;
  let status: string;
  if (!mailConfigured()) {
    status = '미발송 (메일 설정 없음)';
  } else {
    try {
      const info = await transport().sendMail({
        from: config.mailFrom || config.smtpUser, to: config.mailTo,
        subject: r.email_subject || `[고객 동정] ${r.report_date} 일일 리포트`,
        html: r.email_html || `<p>${esc(r.report_date)} 고객 동정 리포트를 첨부합니다. 첨부한 HTML 파일을 브라우저로 열어 확인하세요.</p>`,
        attachments: [
          ...(r.pdf_file && existsSync(pdfPath(r.pdf_file)) ? [{ filename: r.pdf_file, path: pdfPath(r.pdf_file), contentType: 'application/pdf' }] : []),
          ...(r.xlsx_file && existsSync(xlsxPath(r.xlsx_file)) ? [{ filename: r.xlsx_file, path: xlsxPath(r.xlsx_file) }] : []),
          { filename: r.file_name, content: r.html, contentType: 'text/html; charset=utf-8' },
        ],
      });
      const rejected = (info.rejected ?? []).length;
      ok = true;
      status = `발송 완료 ${kstDateTime(new Date()).slice(5)} (${config.mailTo.length - rejected}명${rejected ? `, 거부 ${rejected}명` : ''})`;
    } catch (e: any) {
      status = `발송 실패: ${String(e?.message ?? e).slice(0, 200)}`;
    }
  }
  run('UPDATE reports SET mail_status=? WHERE id=?', status, r.id);
  return { ok, status };
}
