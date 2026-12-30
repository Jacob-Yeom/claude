import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, kstDate } from './config.js';
import { all, get, run, nowIso, relationOrder, type Customer, type Item } from './db.js';
import { collectCustomer } from './collectors/index.js';
import { analyzeCustomer } from './analyze.js';
import { clusterItems, FOLLOWUP_DAYS } from './cluster.js';
import { applyFindings } from './people.js';
import { llmStatus } from './llm.js';
import { renderReport, type CustomerSection, type ReportData } from './report.js';
import { mailSubject, renderEmail, sendReport } from './mail.js';
import { makePdf } from './pdf.js';
import { makeXlsx } from './xlsx.js';

let running = false;
export const isRunning = () => running;

/** 전체 고객 수집 → 분석 → 리포트 생성. 동시에 한 번만 실행된다. */
export async function runDaily(trigger: 'schedule' | 'manual' | 'catchup'): Promise<{ reportId: number } | null> {
  if (running) return null;
  running = true;
  const runId = Number(run(`INSERT INTO runs (started_at, trigger, status) VALUES (?,?, 'running')`, nowIso(), trigger).lastInsertRowid);
  try {
    const llm = await llmStatus();
    const customers = all<Customer>('SELECT * FROM customers WHERE active=1 ORDER BY name');
    const sections: CustomerSection[] = [];
    for (const customer of customers) {
      const { newItems, statuses } = await collectCustomer(customer);
      const stop = [customer.name, ...customer.aliases.split(',').map((s) => s.trim()).filter(Boolean)];
      const firstNewId = newItems.length ? Math.min(...newItems.map((i) => i.id)) : 0;
      const prior = newItems.length ? all<Item>(
        `SELECT * FROM items WHERE customer_id=? AND id<? AND is_baseline=0 AND relevant=1
           AND COALESCE(published_at, collected_at) >= ? ORDER BY id DESC LIMIT 500`,
        customer.id, firstNewId, new Date(Date.now() - FOLLOWUP_DAYS * 86400_000).toISOString()) : [];
      const groups = clusterItems(newItems, stop, prior);
      for (const g of groups) {
        const root = g.prior ? (g.prior.rep.group_id ?? g.prior.rep.id) : g.rep.id;   // 후속 보도는 이전 묶음에 잇는다
        for (const m of g.members) {
          m.group_id = root;
          run('UPDATE items SET group_id=? WHERE id=?', root, m.id);
        }
      }
      groups.sort((a, b) => Number(!!a.prior) - Number(!!b.prior));   // 새 사건을 먼저, 후속 보도를 뒤에
      const analysis = await analyzeCustomer(customer, groups, llm.ok);
      const events = applyFindings(customer, analysis.people, groups.map((g) => g.rep));
      sections.push({ customer, items: newItems, groups, analysis, events, statuses });
    }
    // 분류(고객 → 잠재고객 → 경쟁사 → 협력사 → 기타) 순, 같은 분류 안에서는 사건이 많은 순
    sections.sort((a, b) => relationOrder(a.customer.relation) - relationOrder(b.customer.relation) || b.groups.length - a.groups.length);
    const date = kstDate();
    const createdAt = nowIso();
    const data: ReportData = { date, createdAt, trigger: trigger === 'manual' ? 'manual' : 'schedule', llmNote: llm.note, llmOk: llm.ok, sections };
    const html = renderReport(data);
    const itemCount = sections.reduce((n, s) => n + s.items.length, 0);
    const fileName = `report-${date}-${createdAt.slice(11, 19).replace(/:/g, '')}.html`;
    writeFileSync(join(config.reportsDir, fileName), html, 'utf8');
    const reportId = Number(run(
      `INSERT INTO reports (report_date, created_at, trigger, llm_used, item_count, file_name, html, email_html, email_subject, data_json) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      date, createdAt, trigger, llm.ok ? 1 : 0, itemCount, fileName, html, renderEmail(data), mailSubject(data), JSON.stringify(data)).lastInsertRowid);
    if (config.xlsxEnabled) await makeXlsx(reportId);
    if (config.pdfEnabled) await makePdf(reportId);   // 실패해도 리포트·메일은 계속 진행
    // 자동 리포트는 메일로 보낸다(수동 실행은 MAIL_ON_MANUAL=true일 때만). 발송 실패가 리포트 생성을 막지 않는다.
    // 등록된 고객이 없으면 보낼 내용이 없으므로 보내지 않는다.
    if (customers.length && (trigger !== 'manual' || config.mailOnManual)) await sendReport(reportId);
    run(`UPDATE runs SET finished_at=?, status='ok', detail=? WHERE id=?`, nowIso(), `고객 ${customers.length}곳, 신규 ${itemCount}건(${sections.reduce((n, s) => n + s.groups.length, 0)}묶음)`, runId);
    return { reportId };
  } catch (e: any) {
    run(`UPDATE runs SET finished_at=?, status='error', detail=? WHERE id=?`, nowIso(), String(e?.stack ?? e).slice(0, 1000), runId);
    throw e;
  } finally {
    running = false;
  }
}

/** 서버가 비정상 종료돼 'running'으로 남은 기록을 정리한다. */
export function cleanupStaleRuns() {
  run(`UPDATE runs SET status='error', finished_at=?, detail='서버 종료로 중단됨' WHERE status='running'`, nowIso());
}

export const hasScheduledReportToday = () =>
  !!get(`SELECT 1 FROM reports WHERE kind='daily' AND report_date=? AND trigger IN ('schedule','catchup') LIMIT 1`, kstDate());
