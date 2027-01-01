import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { join } from 'node:path';
import { config, ROOT } from './config.js';
import { all, get, run, nowIso, RELATIONS, type Customer, type Person } from './db.js';
import { cleanupStaleRuns, isRunning, runDaily } from './pipeline.js';
import { applyImport, exportCustomers, planImport } from './customersXlsx.js';
import { kstDate } from './config.js';
import { reschedule, startScheduler } from './scheduler.js';
import { loadSettings, publicSettings, saveSettings } from './settings.js';
import { collectGoogleNews } from './collectors/googleNews.js';
import { collectNaver } from './collectors/naver.js';
import { listModels, llmStatus } from './llm.js';
import { mailConfigured, sendReport, sendTestMail } from './mail.js';
import { findBrowser, makePdf, pdfPath } from './pdf.js';
import { createReadStream } from 'node:fs';
import { makeXlsx, xlsxPath } from './xlsx.js';
import { isWeeklyRunning, runWeekly } from './weekly.js';
import { isHttpUrl } from './util.js';

loadSettings();   // 화면에서 저장한 설정을 .env 위에 덮어쓴다
const app = Fastify({ logger: { level: 'warn' } });
app.register(fastifyStatic, { root: join(ROOT, 'public') });

const str = (v: unknown, max = 500) => String(v ?? '').trim().slice(0, max);
const url = (v: unknown) => { const s = str(v); return s && isHttpUrl(s) ? s : ''; };
const bad = (reply: any, msg: string) => reply.code(400).send({ error: msg });

// ── 고객 ─────────────────────────────────────────
app.get('/api/customers', () => all(`
  SELECT c.*,
    (SELECT COUNT(*) FROM items i WHERE i.customer_id=c.id AND i.is_baseline=0) item_count,
    (SELECT COUNT(*) FROM people p WHERE p.customer_id=c.id) people_count,
    (SELECT MAX(collected_at) FROM items i WHERE i.customer_id=c.id) last_collected
  FROM customers c ORDER BY c.name`));

function customerBody(b: any) {
  return {
    name: str(b?.name, 100), type: ['회사', '기관'].includes(b?.type) ? b.type : '회사',
    relation: (RELATIONS as readonly string[]).includes(b?.relation) ? b.relation : '고객',
    homepage_url: url(b?.homepage_url), news_url: url(b?.news_url),
    aliases: str(b?.aliases, 200), memo: str(b?.memo, 500), active: b?.active === false || b?.active === 0 ? 0 : 1,
  };
}
app.post('/api/customers', (req, reply) => {
  const c = customerBody(req.body);
  if (!c.name) return bad(reply, '고객명을 입력하세요.');
  if (get('SELECT 1 FROM customers WHERE name=?', c.name)) return bad(reply, '이미 등록된 고객입니다.');
  const r = run(`INSERT INTO customers (name,type,relation,homepage_url,news_url,aliases,memo,active,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    c.name, c.type, c.relation, c.homepage_url, c.news_url, c.aliases, c.memo, c.active, nowIso());
  return { id: Number(r.lastInsertRowid) };
});
app.put<{ Params: { id: string } }>('/api/customers/:id', (req, reply) => {
  const c = customerBody(req.body);
  if (!c.name) return bad(reply, '고객명을 입력하세요.');
  if (get('SELECT 1 FROM customers WHERE name=? AND id<>?', c.name, req.params.id)) return bad(reply, '같은 이름의 고객이 있습니다.');
  run(`UPDATE customers SET name=?,type=?,relation=?,homepage_url=?,news_url=?,aliases=?,memo=?,active=? WHERE id=?`,
    c.name, c.type, c.relation, c.homepage_url, c.news_url, c.aliases, c.memo, c.active, req.params.id);
  return { ok: true };
});
app.delete<{ Params: { id: string } }>('/api/customers/:id', (req) => {
  run('DELETE FROM customers WHERE id=?', req.params.id);
  return { ok: true };
});

// 관심 대상 전체를 엑셀로 내려받기 / 엑셀로 올리기
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
app.addContentTypeParser(XLSX_MIME, { parseAs: 'buffer', bodyLimit: 5 * 1024 * 1024 }, (_req, body, done) => done(null, body));
app.get('/api/customers/export.xlsx', async (_req, reply) =>
  reply.header('Content-Disposition', `attachment; filename="customers-${kstDate()}.xlsx"`).type(XLSX_MIME).send(await exportCustomers()));
// apply=1 이 없으면 무엇이 바뀔지만 계산해 돌려준다(미리보기). 사람이 확인한 뒤에 저장한다.
app.post<{ Querystring: { apply?: string } }>('/api/customers/import', async (req, reply) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return bad(reply, '엑셀(.xlsx) 파일을 선택하세요.');
  let plan;
  try { plan = await planImport(req.body); } catch (e: any) { return bad(reply, e.message); }
  const applied = req.query.apply === '1';
  if (applied) applyImport(plan);
  return {
    applied, unchanged: plan.unchanged, errors: plan.errors,
    creates: plan.creates.map((c) => ({ name: c.name, relation: c.relation })),
    updates: plan.updates.map((c) => ({ name: c.name, changed: c.changed })),
  };
});

// 고객 상세: 최근 자료(타임라인) + 14일 언급량
app.get<{ Params: { id: string } }>('/api/customers/:id/activity', (req) => ({
  items: all(`SELECT id, group_id, source, category, title, url, publisher, published_at, collected_at, relevant FROM items
              WHERE customer_id=? AND is_baseline=0 ORDER BY COALESCE(published_at, collected_at) DESC LIMIT 300`, req.params.id),
  daily: all(`SELECT date(COALESCE(published_at, collected_at), '+9 hours') d, COUNT(*) n FROM items
              WHERE customer_id=? AND is_baseline=0 AND relevant=1
                AND COALESCE(published_at, collected_at) >= datetime('now','-14 days')
              GROUP BY d ORDER BY d`, req.params.id),
}));

// ── 인물 ─────────────────────────────────────────
app.get<{ Querystring: { customer_id?: string } }>('/api/people', (req) => {
  const where = req.query.customer_id ? 'WHERE p.customer_id=?' : '';
  const args = req.query.customer_id ? [req.query.customer_id] : [];
  return all(`
    SELECT p.*, c.name customer_name, c.relation customer_relation,
      (SELECT e.event_type || ' — ' || e.summary FROM people_events e WHERE e.person_id=p.id ORDER BY e.id DESC LIMIT 1) last_event,
      (SELECT MAX(e.created_at) FROM people_events e WHERE e.person_id=p.id) last_event_at
    FROM people p JOIN customers c ON c.id=p.customer_id ${where}
    ORDER BY c.name, p.status DESC, p.name`, ...args);
});
app.get<{ Params: { id: string } }>('/api/people/:id/events', (req) => all(`
  SELECT e.event_type, e.summary, e.created_at, i.title item_title, i.url item_url
  FROM people_events e LEFT JOIN items i ON i.id=e.item_id WHERE e.person_id=? ORDER BY e.id DESC LIMIT 50`, req.params.id));

function personBody(b: any) {
  return {
    name: str(b?.name, 40), title: str(b?.title, 40), dept: str(b?.dept, 60), note: str(b?.note, 500),
    status: b?.status === 'candidate' ? 'candidate' : 'confirmed',
  };
}
app.post('/api/people', (req, reply) => {
  const b: any = req.body; const p = personBody(b);
  if (!p.name) return bad(reply, '이름을 입력하세요.');
  if (!get<Customer>('SELECT * FROM customers WHERE id=?', b?.customer_id)) return bad(reply, '고객을 선택하세요.');
  if (get('SELECT 1 FROM people WHERE customer_id=? AND name=?', b.customer_id, p.name)) return bad(reply, '이미 등록된 인물입니다.');
  const r = run(`INSERT INTO people (customer_id,name,title,dept,status,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)`,
    b.customer_id, p.name, p.title, p.dept, p.status, p.note, nowIso(), nowIso());
  return { id: Number(r.lastInsertRowid) };
});
app.put<{ Params: { id: string } }>('/api/people/:id', (req, reply) => {
  const cur = get<Person>('SELECT * FROM people WHERE id=?', req.params.id);
  if (!cur) return reply.code(404).send({ error: '없는 인물입니다.' });
  const p = personBody(req.body);
  if (!p.name) return bad(reply, '이름을 입력하세요.');
  if (get('SELECT 1 FROM people WHERE customer_id=? AND name=? AND id<>?', cur.customer_id, p.name, cur.id)) return bad(reply, '같은 이름의 인물이 있습니다.');
  run(`UPDATE people SET name=?,title=?,dept=?,status=?,note=?,updated_at=? WHERE id=?`,
    p.name, p.title, p.dept, p.status, p.note, nowIso(), cur.id);
  return { ok: true };
});
app.delete<{ Params: { id: string } }>('/api/people/:id', (req) => {
  run('DELETE FROM people WHERE id=?', req.params.id);
  return { ok: true };
});

// ── 리포트·실행 ──────────────────────────────────
app.get('/api/reports', () => all(`SELECT id, kind, report_date, created_at, trigger, llm_used, item_count, file_name, mail_status, pdf_file, xlsx_file, data_json <> '' AS has_data FROM reports ORDER BY id DESC LIMIT 60`));
app.get<{ Params: { id: string } }>('/api/reports/:id/html', (req, reply) => {
  const r = get<{ html: string }>('SELECT html FROM reports WHERE id=?', req.params.id);
  if (!r) return reply.code(404).send('리포트가 없습니다.');
  return reply.type('text/html; charset=utf-8').header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'").send(r.html);
});
// PDF 내려받기: 아직 없으면 그 자리에서 만든다(이전에 만든 리포트도 가능).
app.get<{ Params: { id: string } }>('/api/reports/:id/pdf', async (req, reply) => {
  const r = await makePdf(Number(req.params.id));
  if (!r.ok) return reply.code(503).type('text/plain; charset=utf-8').send(r.note);
  return reply.type('application/pdf').header('Content-Disposition', `attachment; filename="${r.file}"`).send(createReadStream(pdfPath(r.file!)));
});
app.get<{ Params: { id: string } }>('/api/reports/:id/xlsx', async (req, reply) => {
  const r = await makeXlsx(Number(req.params.id));
  if (!r.ok) return reply.code(503).type('text/plain; charset=utf-8').send(r.note);
  return reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('Content-Disposition', `attachment; filename="${r.file}"`).send(createReadStream(xlsxPath(r.file!)));
});
app.post<{ Params: { id: string } }>('/api/reports/:id/send', async (req, reply) => {
  if (!mailConfigured()) return bad(reply, '메일 설정이 없습니다. .env의 SMTP_HOST, MAIL_TO 등을 채운 뒤 서버를 다시 시작하세요.');
  const r = await sendReport(Number(req.params.id));
  return r.ok ? r : reply.code(502).send({ error: r.status });
});
app.post('/api/run', (_req, reply) => {
  if (isRunning()) return reply.code(409).send({ error: '이미 실행 중입니다.' });
  runDaily('manual').catch((e) => app.log.error(e));
  return reply.code(202).send({ started: true });
});
// ── 환경설정 ─────────────────────────────────────
// 메일 수신자·서버 주소를 바꿀 수 있으므로, 이 프로그램이 실행 중인 PC에서만 허용한다.
const isLocal = (req: { ip: string }) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip);
const localOnly = (req: any, reply: any) => {
  if (isLocal(req)) return true;
  reply.code(403).send({ error: '환경설정은 이 프로그램이 실행 중인 PC에서만 볼 수 있고 바꿀 수 있습니다.' });
  return false;
};
app.get('/api/settings', (req, reply) => (localOnly(req, reply) ? publicSettings() : reply));
app.put('/api/settings', (req, reply) => {
  if (!localOnly(req, reply)) return reply;
  const b: any = req.body ?? {};
  const r = saveSettings(b.values ?? {}, Array.isArray(b.clear) ? b.clear.map(String) : []);
  if (!r.ok) return bad(reply, r.errors.join(' / '));
  if (r.cronChanged) reschedule();
  return { ok: true };
});
app.post<{ Params: { what: string } }>('/api/settings/test/:what', async (req, reply) => {
  if (!localOnly(req, reply)) return reply;
  if (req.params.what === 'llm') {
    const [status, models] = await Promise.all([llmStatus(), listModels()]);
    return { ok: status.ok, note: status.ok ? `정상: ${status.note} 사용 가능` : status.note, models };
  }
  if (req.params.what === 'mail') return sendTestMail();
  if (req.params.what === 'search') {
    const ctx = { customer: { name: '삼성전자' } as Customer, names: ['삼성전자'], personNames: [] };
    const [g, n] = await Promise.all([collectGoogleNews(ctx), collectNaver(ctx)]);
    const line = (r: { label: string; items: unknown[]; error?: string; skipped?: string }) =>
      ({ label: r.label, ok: !r.error && !r.skipped && r.items.length > 0, note: r.skipped ?? r.error ?? (r.items.length ? `정상 (시험 검색 ${r.items.length}건)` : '응답은 왔지만 결과 0건') });
    return { results: [line(g), line(n)] };
  }
  return reply.code(404).send({ error: '알 수 없는 시험 항목' });
});

app.post('/api/run-weekly', async (_req, reply) => {
  if (isWeeklyRunning()) return reply.code(409).send({ error: '이미 실행 중입니다.' });
  try { return await runWeekly('manual'); } catch (e: any) { return reply.code(500).send({ error: `주간 리포트 실패: ${e.message}` }); }
});
app.get('/api/status', async () => ({
  relations: RELATIONS,
  weeklyDay: config.weeklyDay,
  running: isRunning(),
  llm: await llmStatus(),
  naver: !!(config.naverId && config.naverSecret),
  mail: { ok: mailConfigured(), to: config.mailTo.length },
  pdf: !!findBrowser(),
  cron: config.reportCron,
  lastRun: get(`SELECT * FROM runs ORDER BY id DESC LIMIT 1`) ?? null,
}));

cleanupStaleRuns();
await app.listen({ host: config.host, port: config.port });
console.log(`시장분석 Agent 실행 중 → http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
console.log(`자동 리포트: ${config.reportCron} (한국시간) · 리포트 폴더: ${config.reportsDir}`);
console.log(findBrowser() ? `PDF 저장: ${findBrowser()}` : 'PDF 저장: Edge/Chrome을 찾지 못함(.env의 PDF_BROWSER)');
console.log(mailConfigured() ? `메일 발송: ${config.mailTo.length}명` : '메일 발송: 설정 없음(.env의 SMTP_HOST, MAIL_TO)');
startScheduler((m) => console.log(`[${new Date().toLocaleString('sv-SE', { timeZone: config.timezone })}] ${m}`));
