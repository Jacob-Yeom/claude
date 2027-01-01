import ExcelJS from 'exceljs';
import { all, db, nowIso, run, RELATIONS, relationOrder, type Customer } from './db.js';
import { isHttpUrl } from './util.js';

const NAVY = 'FF12213A';
const FONT = '맑은 고딕';
const TYPES = ['회사', '기관'];
const ACTIVE = ['사용', '중지'];
export const MAX_IMPORT_ROWS = 2000;

/** 엑셀 열 정의. 올릴 때는 머리글 이름으로 열을 찾으므로 순서가 바뀌어도 된다. */
const COLS = [
  { key: 'name', header: '이름', width: 26, max: 100 },
  { key: 'type', header: '유형', width: 9, list: TYPES },
  { key: 'relation', header: '분류', width: 11, list: RELATIONS as readonly string[] },
  { key: 'homepage_url', header: '홈페이지', width: 34 },
  { key: 'news_url', header: '소식 페이지', width: 34 },
  { key: 'aliases', header: '별칭', width: 26, max: 200 },
  { key: 'memo', header: '메모', width: 40, max: 500 },
  { key: 'active', header: '수집', width: 8, list: ACTIVE },
] as const;
type Key = (typeof COLS)[number]['key'];
type Fields = { name: string; type: string; relation: string; homepage_url: string; news_url: string; aliases: string; memo: string; active: number };

/** 등록된 관심 대상 전체를 엑셀로 만든다. 그대로 고쳐서 다시 올릴 수 있는 양식이다. */
export async function exportCustomers(): Promise<Buffer> {
  const rows = all<Customer>('SELECT * FROM customers')
    .sort((a, b) => relationOrder(a.relation) - relationOrder(b.relation) || a.name.localeCompare(b.name, 'ko'));
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('관심 대상', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLS.map((c) => ({ header: c.header, width: c.width }));
  for (const c of rows) ws.addRow([c.name, c.type, c.relation, c.homepage_url ?? '', c.news_url ?? '', c.aliases ?? '', c.memo ?? '', c.active ? '사용' : '중지']);
  ws.eachRow((row, n) => row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: FONT, size: 10, bold: n === 1, ...(n === 1 ? { color: { argb: 'FFFFFFFF' } } : {}) };
    cell.alignment = { vertical: 'top', wrapText: n > 1 };
    if (n === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  }));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLS.length } };
  // 유형·분류·수집 열은 목록에서 고르게 한다(새로 추가하는 행까지 넉넉히).
  const last = Math.max(rows.length + 1, 1) + 500;
  COLS.forEach((c, i) => {
    if (!('list' in c)) return;
    const col = String.fromCharCode(65 + i);
    // 범위로 한 번에 지정한다(셀마다 지정하면 빈 행까지 데이터로 잡힌다).
    (ws as any).dataValidations.add(`${col}2:${col}${last}`, { type: 'list', allowBlank: true, formulae: [`"${c.list.join(',')}"`], showErrorMessage: true, errorTitle: c.header, error: `${c.list.join(', ')} 중에서 고르세요.` });
  });
  ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const guide = wb.addWorksheet('작성 안내');
  guide.columns = [{ width: 14 }, { width: 90 }];
  const lines: [string, string][] = [
    ['사용법', '「관심 대상」 시트를 고치거나 행을 추가한 뒤, 화면의 [엑셀 올리기]로 올립니다.'],
    ['이름', '필수. 이름이 같은 대상은 수정되고, 없는 이름은 새로 등록됩니다. 이름을 바꾸면 새 대상으로 등록됩니다.'],
    ['유형', `${TYPES.join(' / ')}. 비우면 회사.`],
    ['분류', `${RELATIONS.join(' / ')}. 비우면 고객.`],
    ['홈페이지', 'http:// 또는 https:// 로 시작하는 주소. 비워도 됩니다.'],
    ['소식 페이지', '보도자료·공지 목록 주소. 넣으면 새 글을 수집합니다. 비워도 됩니다.'],
    ['별칭', '검색에 함께 쓸 다른 이름. 여러 개는 쉼표로 구분.'],
    ['수집', `${ACTIVE.join(' / ')}. 비우면 사용.`],
    ['삭제', '엑셀에서 행을 지워도 등록된 대상은 삭제되지 않습니다. 삭제는 화면에서 합니다.'],
    ['주의', '첫 줄(머리글)의 이름은 바꾸지 마세요. 열 순서는 바뀌어도 됩니다.'],
  ];
  for (const l of lines) guide.addRow(l);
  guide.eachRow((row) => row.eachCell((cell, c) => { cell.font = { name: FONT, size: 10, bold: c === 1 }; cell.alignment = { vertical: 'top', wrapText: true }; }));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** 셀 값을 글자로. 하이퍼링크·서식 있는 글·수식 결과도 글자로 바꾼다. */
function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return '';
  if (typeof v === 'object' && !(v instanceof Date)) {
    const o = v as any;
    if (Array.isArray(o.richText)) return o.richText.map((t: any) => t.text ?? '').join('').trim();
    if (o.hyperlink) return String(typeof o.text === 'object' ? cellText(o.text) : o.text ?? o.hyperlink).trim();
    if ('result' in o) return cellText(o.result);
    if (o.error) return '';
  }
  return String(v).trim();
}

export type ImportPlan = {
  creates: Fields[]; updates: (Fields & { id: number; changed: string[] })[]; unchanged: number;
  errors: { row: number; name: string; message: string }[];
};

/** 올린 엑셀을 읽어 무엇이 등록·수정될지 계산한다. 이 단계에서는 아무것도 저장하지 않는다. */
export async function planImport(buf: Buffer): Promise<ImportPlan> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as any); } catch { throw new Error('엑셀(.xlsx) 파일을 읽을 수 없습니다. [엑셀 내려받기]로 받은 양식을 사용하세요.'); }
  const ws = wb.getWorksheet('관심 대상') ?? wb.worksheets[0];
  if (!ws) throw new Error('엑셀에 시트가 없습니다.');
  const colOf = new Map<Key, number>();
  ws.getRow(1).eachCell((cell, c) => {
    const h = cellText(cell.value).replace(/\s+/g, '');
    const def = COLS.find((x) => x.header.replace(/\s+/g, '') === h);
    if (def && !colOf.has(def.key)) colOf.set(def.key, c);
  });
  if (!colOf.has('name')) throw new Error('첫 줄에서 「이름」 열을 찾을 수 없습니다. [엑셀 내려받기]로 받은 양식을 사용하세요.');

  const existing = new Map(all<Customer>('SELECT * FROM customers').map((c) => [c.name, c]));
  const plan: ImportPlan = { creates: [], updates: [], unchanged: 0, errors: [] };
  const seen = new Set<string>();
  let count = 0;
  for (let r = 2; r <= Math.min(ws.rowCount, 50000); r++) {
    const row = ws.getRow(r);
    const val = (k: Key) => (colOf.has(k) ? cellText(row.getCell(colOf.get(k)!).value) : '');
    const raw = Object.fromEntries(COLS.map((c) => [c.key, val(c.key)])) as Record<Key, string>;
    if (Object.values(raw).every((v) => !v)) continue;   // 빈 줄(서식만 있는 줄 포함)
    if (++count > MAX_IMPORT_ROWS) throw new Error(`한 번에 ${MAX_IMPORT_ROWS}건까지만 올릴 수 있습니다.`);
    const name = raw.name;
    const errs: string[] = [];
    if (!name) errs.push('이름이 비어 있음');
    else if (seen.has(name)) errs.push('같은 이름이 파일에 두 번 있음');
    for (const c of COLS) {
      if ('max' in c && raw[c.key].length > c.max) errs.push(`${c.header}이(가) ${c.max}자를 넘음`);
      if ('list' in c && raw[c.key] && !c.list.includes(raw[c.key])) errs.push(`${c.header} 값 "${raw[c.key].slice(0, 20)}"은(는) 쓸 수 없음 (${c.list.join('/')})`);
    }
    for (const k of ['homepage_url', 'news_url'] as const) {
      if (raw[k] && !isHttpUrl(raw[k])) errs.push(`${COLS.find((c) => c.key === k)!.header} 주소는 http:// 또는 https:// 로 시작해야 함`);
    }
    if (errs.length) { plan.errors.push({ row: r, name: name.slice(0, 40), message: errs.join(', ') }); continue; }
    seen.add(name);
    const old = existing.get(name);
    // 파일에 없는 열은 기존 값을 건드리지 않는다(새 대상이면 기본값).
    const pick = (k: Key, dflt: string) => (colOf.has(k) ? raw[k] : old ? String((old as any)[k] ?? '') : dflt);
    const f: Fields = {
      name, type: pick('type', '') || '회사', relation: pick('relation', '') || '고객',
      homepage_url: pick('homepage_url', ''), news_url: pick('news_url', ''), aliases: pick('aliases', ''), memo: pick('memo', ''),
      active: colOf.has('active') ? (raw.active === '중지' ? 0 : 1) : old ? (old.active ? 1 : 0) : 1,
    };
    if (!old) { plan.creates.push(f); continue; }
    const changed = COLS.filter((c) => c.key !== 'name' && String((old as any)[c.key] ?? '') !== String((f as any)[c.key])
      && !(c.key === 'active' && !!old.active === !!f.active)).map((c) => c.header);
    if (changed.length) plan.updates.push({ ...f, id: old.id, changed }); else plan.unchanged++;
  }
  return plan;
}

/** 계획대로 저장한다. 중간에 실패하면 전부 되돌린다. */
export function applyImport(plan: ImportPlan) {
  db.exec('BEGIN');
  try {
    for (const c of plan.creates) {
      run(`INSERT INTO customers (name,type,relation,homepage_url,news_url,aliases,memo,active,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        c.name, c.type, c.relation, c.homepage_url, c.news_url, c.aliases, c.memo, c.active, nowIso());
    }
    for (const c of plan.updates) {
      run(`UPDATE customers SET type=?,relation=?,homepage_url=?,news_url=?,aliases=?,memo=?,active=? WHERE id=?`,
        c.type, c.relation, c.homepage_url, c.news_url, c.aliases, c.memo, c.active, c.id);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
