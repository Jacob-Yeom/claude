import ExcelJS from 'exceljs';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, kstDateTime } from './config.js';
import { get, run } from './db.js';
import { SOURCE_LABEL, type ReportData } from './report.js';

const NAVY = 'FF12213A';
const FONT = '맑은 고딕';
type Col = { header: string; width: number; wrap?: boolean };

/** 머리글 서식·틀 고정·자동 필터를 갖춘 시트를 만든다. */
function sheet(wb: ExcelJS.Workbook, name: string, cols: Col[], rows: any[][]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header, width: c.width }));
  for (const r of rows) ws.addRow(r);
  ws.eachRow((row, n) => {
    row.eachCell({ includeEmpty: true }, (cell, c) => {
      const isLink = typeof cell.value === 'object' && cell.value !== null && 'hyperlink' in cell.value;
      cell.font = n === 1 ? { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
        : { name: FONT, size: 10, ...(isLink ? { color: { argb: 'FF1D4F8F' }, underline: true } : {}) };
      cell.alignment = { vertical: 'top', wrapText: n > 1 && !!cols[c - 1]?.wrap };
      if (n === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    });
  });
  // 인쇄 시 A4 가로 한 장 너비에 맞추고, 쪽마다 머리글을 반복한다.
  ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' };
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}
const link = (text: string, url: string) => (/^https?:\/\//i.test(url) ? { text, hyperlink: url } : text);
const when = (d: string | null | undefined) => kstDateTime(d) || '';

/** 리포트 내용을 엑셀 통합문서로 만든다. 시트: 요약 / 주요 동정 / 수집 자료 / 인물 동정 */
export async function buildWorkbook(d: ReportData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Market Agent';
  wb.created = new Date(d.createdAt);

  // 1) 요약 — 고객별 건수
  const sum = sheet(wb, '요약', [
    { header: '고객', width: 22 }, { header: '구분', width: 8 }, { header: '신규 자료', width: 11 }, { header: '묶음(사건)', width: 11 },
    { header: '새 사건', width: 9 }, { header: '후속 보도', width: 10 }, { header: '인물 동정', width: 10 }, { header: '수집 제한', width: 60, wrap: true },
  ], d.sections.map((s) => {
    const follow = s.groups.filter((g) => g.prior).length;
    return [s.customer.name, s.customer.type, s.items.length, s.groups.length, s.groups.length - follow, follow, s.events.length,
      s.statuses.filter((st) => !st.ok && st.note).map((st) => `${st.label}: ${st.note}`).join(' / ')];
  }));
  sum.addRow([]);
  for (const [k, v] of [['리포트 일자', d.date], ['생성 시각', when(d.createdAt)], ['실행', d.trigger === 'schedule' ? '자동' : '수동'],
    ['AI 요약', d.llmOk ? d.llmNote : `미사용 (${d.llmNote})`],
    ['안내', '요약·시사점·인물 후보는 AI가 만든 초안이며 원문으로 확인해야 합니다.']]) {
    const row = sum.addRow([k, v]);
    row.getCell(1).font = { name: FONT, size: 10, bold: true };
    row.getCell(2).font = { name: FONT, size: 10 };
  }

  // 2) 주요 동정 — AI 요약(있을 때만 내용이 찬다)
  sheet(wb, '주요 동정', [
    { header: '고객', width: 22 }, { header: '구분', width: 16 }, { header: '내용', width: 90, wrap: true }, { header: '근거 번호', width: 12 },
  ], d.sections.flatMap((s) => [
    ...s.analysis.highlights.map((h) => [s.customer.name, '주요 동정', h.text, h.refs.join(', ')]),
    ...(s.analysis.implication ? [[s.customer.name, '시사점(AI 초안)', s.analysis.implication.text, s.analysis.implication.refs.join(', ')]] : []),
  ]));

  // 3) 수집 자료 — 자료 1건당 1행. '번호'는 리포트의 묶음 번호와 같다. 제목을 누르면 원문이 열린다.
  sheet(wb, '수집 자료', [
    { header: '고객', width: 18 }, { header: '번호', width: 7 }, { header: '묶음 내', width: 9 }, { header: '사건', width: 8 }, { header: '출처', width: 12 },
    { header: '제목', width: 70, wrap: true }, { header: '발행처', width: 18 }, { header: '발행 일시', width: 17 }, { header: '관련성', width: 9 },
    { header: '최초 보도(후속인 경우)', width: 50, wrap: true },
  ], d.sections.flatMap((s) => s.groups.flatMap((g, i) => {
    const ordered = [g.rep, ...g.members.filter((m) => m.id !== g.rep.id)];
    return ordered.map((m, j) => [
      s.customer.name, i + 1, j === 0 ? '대표' : '유사', g.prior ? '후속' : '신규', SOURCE_LABEL[m.source] ?? m.source,
      link(m.title, m.url), m.publisher, when(m.published_at), m.relevant ? '' : '낮음',
      g.prior ? link(`${when(g.prior.rep.published_at ?? g.prior.rep.collected_at).slice(0, 10)} ${g.prior.rep.title}`, g.prior.rep.url) : '',
    ]);
  })));

  // 4) 인물 동정
  sheet(wb, '인물 동정', [
    { header: '고객', width: 18 }, { header: '이름', width: 10 }, { header: '직함', width: 14 }, { header: '상태', width: 8 },
    { header: '유형', width: 22 }, { header: '내용', width: 70, wrap: true }, { header: '근거 번호', width: 10 }, { header: '원문', width: 12 },
  ], d.sections.flatMap((s) => {
    const num = new Map<number, number>();
    s.groups.forEach((g, i) => g.members.forEach((m) => num.set(m.id, i + 1)));
    return s.events.map((e) => [s.customer.name, e.person.name, e.person.title, e.person.status === 'confirmed' ? '확정' : '후보',
      e.type, e.summary, e.item ? num.get(e.item.id) ?? '' : '', e.item ? link('원문 열기', e.item.url) : '']);
  }));

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const xlsxPath = (fileName: string) => join(config.reportsDir, fileName);

/** 리포트의 엑셀 파일을 저장한다. 이미 있으면 그대로 쓴다. 실패해도 예외를 던지지 않는다. */
export async function makeXlsx(reportId: number): Promise<{ ok: boolean; file?: string; note?: string }> {
  const r = get<{ id: number; file_name: string; data_json: string; xlsx_file: string }>(
    'SELECT id, file_name, data_json, xlsx_file FROM reports WHERE id=?', reportId);
  if (!r) return { ok: false, note: '리포트 없음' };
  if (r.xlsx_file && existsSync(xlsxPath(r.xlsx_file))) return { ok: true, file: r.xlsx_file };
  if (!r.data_json) return { ok: false, note: '엑셀 저장 기능이 추가되기 전에 만든 리포트라 변환할 수 없습니다.' };
  try {
    const file = r.file_name.replace(/\.html$/, '.xlsx');
    writeFileSync(xlsxPath(file), await buildWorkbook(JSON.parse(r.data_json)));
    run('UPDATE reports SET xlsx_file=? WHERE id=?', file, r.id);
    return { ok: true, file };
  } catch (e: any) {
    return { ok: false, note: `엑셀 생성 실패: ${String(e?.message ?? e).slice(0, 200)}` };
  }
}
