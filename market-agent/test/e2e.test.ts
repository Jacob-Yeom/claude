// 모의 서버(Google 뉴스·네이버·Ollama·홈페이지)로 수집→분석→리포트 전 과정을 검증한다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let server: Server;
let base = '';
let ollamaUp = true;
let extraNews = '';
const lastPrompts: string[] = [];
let homepageLinks = ['<a href="/notice/1">2026년 상반기 신입사원 공개채용 안내</a>'];
const now = new Date().toUTCString();
const old = new Date(Date.now() - 30 * 86400_000).toUTCString();

const rss = (items: string) => `<?xml version="1.0"?><rss><channel>${items}</channel></rss>`;
const item = (t: string, link: string, date: string) =>
  `<item><title>${t} - 테스트일보</title><link>${link}</link><pubDate>${date}</pubDate><source url="https://t.example">테스트일보</source></item>`;

before(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x');
    const q = u.searchParams.get('q') ?? '';
    if (u.pathname === '/rss/search') {
      res.setHeader('content-type', 'application/xml; charset=utf-8');
      if (q.includes('선임')) return res.end(rss(item('가나테크, 신임 대표이사에 김철수 전 부사장 선임', 'https://n.example/2', now)));
      return res.end(rss(
        item('가나테크, 국방 AI 사업 300억 수주', 'https://n.example/1', now) +
        item('가나테크 &amp; 다라시스템 MOU 체결', 'https://n.example/3', now) +
        item('가나테크, 300억원 규모 국방 AI 사업 수주 성공', 'https://n.example/1b', new Date(Date.now() + 60_000).toUTCString()) +
        item('가나테크 옛날 기사', 'https://n.example/old', old) + extraNews));
    }
    if (u.pathname.startsWith('/v1/search/')) {
      assert.equal(req.headers['x-naver-client-id'], 'test-id');
      res.setHeader('content-type', 'application/json');
      if (u.pathname.includes('blog')) return res.end(JSON.stringify({ items: [
        { title: '<b>가나테크</b> 면접 후기', link: 'https://blog.example/1', description: '가나테크 2차 면접을 봤다', bloggername: '취준생', postdate: new Date().toISOString().slice(0, 10).replace(/-/g, '') },
        { title: '맛집 탐방', link: 'https://blog.example/2', description: '무관한 글', bloggername: 'x', postdate: '20260101' }] }));
      if (u.pathname.includes('cafe')) return res.end(JSON.stringify({ items: [
        { title: '가나테크 연봉 어떤가요', link: 'https://cafe.example/1', description: '가나테크 질문', cafename: '직장인카페' }] }));
      return res.end(JSON.stringify({ items: [] }));
    }
    if (u.pathname === '/api/tags') {
      if (!ollamaUp) { res.statusCode = 500; return res.end(); }
      return res.end(JSON.stringify({ models: [{ name: 'qwen3.5:9b' }] }));
    }
    if (u.pathname === '/api/chat') {
      let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => lastPrompts.push(JSON.parse(body).messages[1].content));
      return res.end(JSON.stringify({ message: { content: JSON.stringify({
        highlights: [{ text: '국방 AI 사업 300억 규모 수주', refs: [1] }, { text: '근거 없는 지어낸 문장', refs: [99] }],
        implication: { text: '대표 교체 직후로 신규 제안 적기', refs: [1] },
        people: [{ name: '김철수', title: '대표이사', event: '신임 대표이사 선임', ref: 3 }, { name: '박영희', title: '상무', event: '자료에 없는 인물', ref: 1 }],
        irrelevant: [],
      }) } }));
    }
    if (u.pathname === '/home') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(`<html><body><a href="/about">회사소개</a>${homepageLinks.join('')}</body></html>`);
    }
    res.statusCode = 404; res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  const dir = mkdtempSync(join(tmpdir(), 'ma-test-'));
  Object.assign(process.env, {
    DATA_DIR: join(dir, 'data'), REPORTS_DIR: join(dir, 'reports'),
    GOOGLE_NEWS_BASE: base, NAVER_API_BASE: base, OLLAMA_URL: base, OLLAMA_MODEL: 'qwen3.5:9b',
    GOOGLE_RETRY_WAIT_MS: '0', NAVER_CLIENT_ID: 'test-id', NAVER_CLIENT_SECRET: 'test-secret', LOOKBACK_DAYS: '2',
  });
});
after(() => server.close());

test('수집 → 요약 → 인물 후보 → 리포트', async () => {
  const { run, all, get } = await import('../src/db.js');
  const { runDaily } = await import('../src/pipeline.js');
  const { config } = await import('../src/config.js');
  run(`INSERT INTO customers (name, homepage_url, created_at) VALUES ('가나테크', ?, 'x')`, `${base}/home`);

  const r1 = await runDaily('manual');
  const rep1 = get<any>('SELECT * FROM reports WHERE id=?', r1!.reportId)!;
  const titles = all<any>('SELECT title, source, is_baseline FROM items ORDER BY id');
  // 오래된 기사·무관 블로그는 제외, 날짜 없는 카페·홈페이지 첫 수집분은 기준선
  assert.ok(!titles.some((t) => t.title.includes('옛날') || t.title.includes('맛집')));
  assert.ok(titles.filter((t) => ['cafe', 'homepage'].includes(t.source)).every((t) => t.is_baseline === 1));
  assert.equal(rep1.item_count, 5);                       // 뉴스 4 + 블로그 1
  // 같은 수주 건 기사 2건은 한 묶음이 되고, 먼저 발행된 기사가 대표다.
  const grouped = all<any>(`SELECT url, group_id FROM items WHERE title LIKE '%300억%' ORDER BY url`);
  assert.equal(grouped.length, 2);
  assert.equal(new Set(grouped.map((g) => g.group_id)).size, 1);
  assert.equal(get<any>('SELECT url FROM items WHERE id=?', grouped[0].group_id).url, 'https://n.example/1');
  assert.match(rep1.html, /외 1건/);
  assert.match(rep1.html, /유사 기사 묶음 4건/);
  assert.match(rep1.html, /가나테크 &amp; 다라시스템/);    // 엔티티 복원 후 재이스케이프
  assert.match(rep1.html, /300억 규모 수주/);
  assert.doesNotMatch(rep1.html, /지어낸 문장/);          // 근거 번호가 없는 문장은 버린다
  assert.ok(existsSync(join(config.reportsDir, rep1.file_name)));
  assert.match(rep1.file_name, /^[\x21-\x7e]+$/);         // ASCII 파일명
  // 엑셀: 시트 4개, 자료 1건당 1행, 제목은 원문 링크, 수식으로 해석될 문자도 글자로 저장
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(join(config.reportsDir, rep1.xlsx_file));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['요약', '주요 동정', '수집 자료', '인물 동정']);
  const data = wb.getWorksheet('수집 자료')!;
  assert.equal(data.rowCount, 1 + 5);
  const rows = data.getRows(2, 5)!.map((r) => ({ rel: r.getCell(2).value, no: r.getCell(3).value, kind: r.getCell(4).value, title: r.getCell(7).value as any }));
  assert.ok(rows.every((r) => r.rel === '고객'));
  const order = rows.filter((r) => String(r.title.text).includes('300억'));
  assert.deepEqual(order.map((r) => r.kind), ['대표', '유사']);
  assert.equal(order[0].no, order[1].no);
  assert.equal(order[0].title.hyperlink, 'https://n.example/1');
  assert.equal(wb.getWorksheet('요약')!.getRow(2).getCell(1).value, '가나테크');
  assert.equal(wb.getWorksheet('주요 동정')!.getRow(2).getCell(3).value, '국방 AI 사업 300억 규모 수주');
  assert.equal(wb.getWorksheet('인물 동정')!.getRow(2).getCell(2).value, '김철수');
  assert.match(rep1.xlsx_file, /^report-[\x21-\x7e]+\.xlsx$/);
  const { findBrowser } = await import('../src/pdf.js');
  if (findBrowser()) {                                    // Edge/Chrome이 있는 PC에서만 검증
    assert.match(rep1.pdf_file, /^report-[\x21-\x7e]+\.pdf$/);
    assert.equal(readFileSync(join(config.reportsDir, rep1.pdf_file)).subarray(0, 5).toString(), '%PDF-');
  }

  const people = all<any>('SELECT name, title, status FROM people');
  assert.deepEqual(people.map((p) => ({ ...p })), [{ name: '김철수', title: '대표이사', status: 'candidate' }]); // 박영희는 자료에 없어 제외

  // 2회차: 같은 자료는 다시 오르지 않고, 홈페이지 새 글만 오른다.
  homepageLinks.push('<a href="/notice/2">가나테크, 방산 전시회 참가 안내 공지</a>');
  extraNews = item('가나테크, 국방 AI 300억 수주 이어 추가 계약 논의', 'https://n.example/1c', now);
  const r2 = await runDaily('manual');
  const rep2 = get<any>('SELECT * FROM reports WHERE id=?', r2!.reportId)!;
  assert.equal(rep2.item_count, 2);
  assert.match(rep2.html, /방산 전시회 참가/);
  // 앞서 보고된 수주 건의 후속 기사는 '후속'으로 표시되고 이전 묶음에 이어진다.
  assert.match(rep2.html, /class="follow">후속/);
  assert.match(rep2.html, /최초 보도 .*국방 AI 사업 300억 수주/);
  assert.match(rep2.html, /이전 보도 2건/);
  const follow = get<any>(`SELECT group_id FROM items WHERE url='https://n.example/1c'`)!;
  assert.equal(get<any>('SELECT url FROM items WHERE id=?', follow.group_id).url, 'https://n.example/1');
});

test('Ollama가 꺼져 있어도 목록 리포트는 생성되고, 규칙으로 인물 후보를 뽑는다', async () => {
  const { run, get, all } = await import('../src/db.js');
  const { runDaily } = await import('../src/pipeline.js');
  ollamaUp = false;
  run(`DELETE FROM items`); run(`DELETE FROM people`);
  const r = await runDaily('manual');
  const rep = get<any>('SELECT * FROM reports WHERE id=?', r!.reportId)!;
  assert.equal(rep.llm_used, 0);
  assert.match(rep.html, /AI 요약 미사용/);
  assert.deepEqual(all<any>('SELECT name FROM people').map((p) => p.name), ['김철수']);
});

test('규칙 기반 인물 추출의 오탐 방지', async () => {
  const { rulePeople } = await import('../src/analyze.js');
  const mk = (title: string, id: number) => ({ id, title, snippet: '' } as any);
  const out = rulePeople([mk('가나테크 신임 대표 취임식 개최', 1), mk('이영수 가나테크 부사장 "수출 확대"', 2), mk('홍길동 상무, 전무 승진', 3)], ['가나테크']);
  assert.deepEqual(out.map((p) => `${p.name}/${p.title}`).sort(), ['이영수/부사장', '홍길동/상무']);
});

test('유사 기사 묶기: 같은 사건은 묶고 다른 사건은 묶지 않는다', async () => {
  const { clusterItems } = await import('../src/cluster.js');
  const mk = (title: string, id: number) => ({ id, title, published_at: new Date(2026, 0, 1, 12 - id).toISOString() } as any);
  const g = clusterItems([
    mk('가나테크, 1491억원 규모 전차 포수조준경 수주', 1),
    mk('가나테크, 방사청과 1,491억원 규모 공급 계약...K1E2 전차 성능 개량', 2),
    mk('가나테크, 1천491억원 규모 전차 포수조준경 양산 계약', 3),
    mk('가나테크, 차세대 전술통신 핵심기술 개발 주도', 4),
    mk('가나테크, 연말 이웃돕기 성금 40억원 기탁', 5),
  ], ['가나테크']);
  assert.deepEqual(g.map((x) => x.members.map((m: any) => m.id)), [[1, 2, 3], [4], [5]]);
  assert.equal(g[0].rep.id, 3);   // 가장 먼저 발행된 기사가 대표
});

test('후속 보도: 이전 보도와 같은 사건이면 prior가 붙고, 새 사건에는 붙지 않는다', async () => {
  const { clusterItems } = await import('../src/cluster.js');
  const mk = (title: string, id: number, group_id: number | null = null) => ({ id, title, group_id, published_at: new Date(2026, 0, 1, id).toISOString() } as any);
  const prior = [mk('가나테크, 1491억원 규모 전차 포수조준경 수주', 1, 1), mk('가나테크, 방사청과 1491억 규모 포수조준경 양산 계약', 2, 1), mk('가나테크, 연말 성금 40억원 기탁', 3, 3)];
  const g = clusterItems([
    mk('가나테크 1491억 포수조준경 수주에 증권가 목표가 상향', 10),
    mk('가나테크, 포수조준경 1491억원 수주…주가 강세', 11),
    mk('가나테크, 차세대 전술통신 핵심기술 개발 주도', 12),
  ], ['가나테크'], prior);
  assert.equal(g.length, 2);
  assert.deepEqual([g[0].prior?.rep.id, g[0].prior?.count, g[0].members.length], [1, 2, 2]);
  assert.equal(g[1].prior, undefined);
});

test('메일 발송: 자동 리포트는 요약 본문 + 첨부로 발송되고, 실패해도 리포트는 남는다', async () => {
  const { SMTPServer } = await import('smtp-server');
  const { simpleParser } = await import('mailparser');
  const received: any[] = [];
  const smtp = new SMTPServer({
    authOptional: true, disabledCommands: ['STARTTLS'],
    onData(stream, _s, cb) { simpleParser(stream).then((m) => { received.push(m); cb(); }); },
  });
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
  const { config } = await import('../src/config.js');
  const { run, get } = await import('../src/db.js');
  const { runDaily } = await import('../src/pipeline.js');
  const { sendReport } = await import('../src/mail.js');
  Object.assign(config, { smtpHost: '127.0.0.1', smtpPort: (smtp.server.address() as any).port, smtpSecure: false, mailFrom: 'agent@test.example', mailTo: ['a@test.example', 'b@test.example'] });
  ollamaUp = true;
  run('DELETE FROM items'); run('DELETE FROM people');

  const manual = await runDaily('manual');       // 수동 실행은 기본적으로 보내지 않는다
  assert.equal(received.length, 0);
  assert.equal(get<any>('SELECT mail_status FROM reports WHERE id=?', manual!.reportId).mail_status, '');

  run('DELETE FROM items'); run('DELETE FROM people');
  const auto = await runDaily('schedule');
  assert.equal(received.length, 1);
  const m = received[0];
  assert.match(m.subject, /^\[고객 동정\] \d{4}-\d{2}-\d{2} 일일 리포트 — 새 사건 \d+건, 후속 \d+건$/);
  assert.deepEqual(m.to.value.map((v: any) => v.address), ['a@test.example', 'b@test.example']);
  assert.match(m.html, /가나테크/);
  assert.match(m.html, /300억 규모 수주/);
  assert.doesNotMatch(m.html, /var\(--|<style/);            // 메일 본문은 인라인 스타일만
  const htmlAtt = m.attachments.find((a: any) => a.filename.endsWith('.html'));
  assert.match(htmlAtt.filename, /^report-[\x21-\x7e]+\.html$/);
  assert.match(htmlAtt.content.toString('utf8'), /고객 동정 일일 리포트/);
  const { findBrowser } = await import('../src/pdf.js');
  if (findBrowser()) {
    const pdfAtt = m.attachments.find((a: any) => a.filename.endsWith('.pdf'));
    assert.equal(pdfAtt.content.subarray(0, 5).toString(), '%PDF-');
  }
  assert.match(get<any>('SELECT mail_status FROM reports WHERE id=?', auto!.reportId).mail_status, /^발송 완료 .*\(2명\)$/);

  // 메일 서버가 죽어 있어도 리포트는 생성되고, 실패 사유가 기록된다.
  await new Promise<void>((r) => smtp.close(() => r()));
  run('DELETE FROM items'); run('DELETE FROM people');
  const failed = await runDaily('schedule');
  assert.match(get<any>('SELECT mail_status FROM reports WHERE id=?', failed!.reportId).mail_status, /^발송 실패/);
  assert.equal((await sendReport(failed!.reportId)).ok, false);
});

test('인쇄용 변환: 접힌 유사 보도 목록을 펼치고 밝은 배경을 쓴다', async () => {
  const { toPrintHtml } = await import('../src/pdf.js');
  const out = toPrintHtml('<html><head><style>:root{--bg:#000}</style></head><body><details><summary>유사 보도 3건 펼치기</summary></details></body></html>');
  assert.match(out, /<details open><summary>유사 보도 3건<\/summary>/);
  assert.match(out, /--bg:#ffffff/);
});

test('주간 리포트: 직전 7일을 사건 단위로 집계하고 전주와 비교한다', async () => {
  const { run, get, all } = await import('../src/db.js');
  const { buildWeekly, runWeekly, weeklyDue } = await import('../src/weekly.js');
  const { config } = await import('../src/config.js');
  Object.assign(config, { smtpHost: '', mailTo: [] });
  ollamaUp = false;
  run('DELETE FROM items'); run('DELETE FROM people'); run('DELETE FROM reports');
  const cid = get<any>(`SELECT id FROM customers WHERE name='가나테크'`).id;
  const now = new Date('2026-06-15T00:30:00Z');     // 한국시간 6월 15일(월) 09:30 → 대상 기간 6/8(월)~6/14(일)
  const add = (id: number, title: string, kst: string, group: number, pub = '테스트일보') =>
    run(`INSERT INTO items (id, customer_id, source, category, title, title_key, url, publisher, published_at, collected_at, group_id) VALUES (?,?, 'news','news',?,?,?,?,?,?,?)`,
      id, cid, title, title + id, `https://n.example/w${id}`, pub, new Date(`${kst}+09:00`).toISOString(), new Date(`${kst}+09:00`).toISOString(), group);
  add(101, '가나테크 500억 수주', '2026-06-07T10:00:00', 101);              // 전주(기간 이전)에 시작된 사건
  add(102, '가나테크 다른 전주 기사', '2026-06-05T10:00:00', 102);
  add(103, '가나테크 500억 수주 후속 분석', '2026-06-08T09:00:00', 101, 'A일보');
  add(104, '가나테크 500억 수주 증권가 반응', '2026-06-09T09:00:00', 101, 'B일보');
  add(105, '가나테크 신제품 공개', '2026-06-10T09:00:00', 105);
  add(106, '가나테크 신제품 공개 현장', '2026-06-10T11:00:00', 105);
  add(107, '가나테크 채용 공고', '2026-06-14T23:30:00', 107);                // 기간 마지막 날
  add(108, '가나테크 오늘 기사', '2026-06-15T08:00:00', 108);                // 오늘 → 대상 아님
  run(`INSERT INTO people (id, customer_id, name, title, status, created_at, updated_at) VALUES (900, ?, '김철수', '대표이사', 'candidate', 'x', 'x')`, cid);
  run(`INSERT INTO people_events (person_id, customer_id, item_id, event_type, summary, created_at) VALUES (900, ?, 105, '신규 식별(미확인)', '신제품 발표', ?)`, cid, new Date('2026-06-10T03:00:00Z').toISOString());

  const d = await buildWeekly('manual', now);
  assert.deepEqual([d.from, d.to], ['2026-06-08', '2026-06-14']);
  const s = d.sections.find((x) => x.customer.name === '가나테크')!;
  assert.deepEqual([s.itemCount, s.prevItemCount, s.storyCount, s.prevStoryCount], [5, 2, 3, 2]);
  assert.deepEqual(s.daily.map((x) => x.n), [1, 1, 2, 0, 0, 0, 1]);
  assert.deepEqual(s.stories.map((t) => [t.title, t.count, t.days, t.ongoing]), [
    ['가나테크 500억 수주', 2, 2, true],          // 지난주부터 이어진 사건은 최초 보도를 대표로
    ['가나테크 신제품 공개', 2, 1, false],
    ['가나테크 채용 공고', 1, 1, false],
  ]);
  assert.equal(s.events.length, 1);
  assert.equal(d.dailyReports, 0);

  ollamaUp = true;                                                  // AI 요약: 근거 번호가 실재하는 문장만 남는다
  const withLlm = (await buildWeekly('manual', now)).sections.find((x) => x.customer.name === '가나테크')!;
  assert.deepEqual(withLlm.highlights, [{ text: '국방 AI 사업 300억 규모 수주', refs: [1] }]);
  assert.deepEqual(withLlm.implication?.refs, [1]);
  ollamaUp = false;

  assert.equal(weeklyDue(now), config.weeklyDay === 1);            // 6/15는 월요일
  const r = await runWeekly('schedule', now);
  const rep = get<any>('SELECT * FROM reports WHERE id=?', r!.reportId)!;
  assert.equal(rep.kind, 'weekly');
  assert.match(rep.file_name, /^weekly-2026-06-08_2026-06-14-\d{6}\.html$/);
  assert.match(rep.html, /지난주부터/);
  assert.match(rep.html, /전주 대비 <span class="up">\+3<\/span>/);
  assert.match(rep.html, /일일 수집이 실행된 날은 0일/);
  assert.match(rep.xlsx_file, /^weekly-.*\.xlsx$/);
  assert.equal(weeklyDue(now), false);                              // 같은 날 두 번 만들지 않는다
  assert.equal(all<any>(`SELECT 1 FROM reports WHERE kind='daily'`).length, 0);
});

test('분류: 리포트는 고객 → 경쟁사 순으로 배치되고, AI에는 분류별 관점이 전달된다', async () => {
  const { run, get } = await import('../src/db.js');
  const { runDaily } = await import('../src/pipeline.js');
  const { RELATION_VIEW } = await import('../src/analyze.js');
  ollamaUp = true;
  run('DELETE FROM items'); run('DELETE FROM people'); run('DELETE FROM reports');
  run(`INSERT INTO customers (name, relation, created_at) VALUES ('가가경쟁', '경쟁사', 'x')`);   // 이름순으로는 가나테크보다 앞
  assert.equal(get<any>(`SELECT relation FROM customers WHERE name='가나테크'`).relation, '고객');  // 기존 대상의 기본값
  const r = await runDaily('manual');
  const html = get<any>('SELECT html FROM reports WHERE id=?', r!.reportId).html as string;
  assert.ok(html.indexOf('<h2>가나테크') > 0 && html.indexOf('<h2>가나테크') < html.indexOf('<h2>가가경쟁'));
  assert.match(html, /<h2>가가경쟁 <span class="tag rel rival">경쟁사<\/span>/);
  assert.ok(lastPrompts.some((p) => p.includes('분류: 경쟁사') && p.includes(RELATION_VIEW['경쟁사'])));
  assert.ok(lastPrompts.some((p) => p.includes('분류: 고객') && p.includes(RELATION_VIEW['고객'])));
  run(`DELETE FROM customers WHERE name='가가경쟁'`);
});

test('환경설정: 저장하면 바로 적용되고, 비밀 값은 노출되지 않으며, 잘못된 값은 거부된다', async () => {
  const { config } = await import('../src/config.js');
  const { saveSettings, publicSettings, loadSettings } = await import('../src/settings.js');
  const { get } = await import('../src/db.js');

  const r = saveSettings({ ollamaModel: 'qwen3.6:35b', lookbackDays: '5', smtpHost: 'smtp.test.example', smtpPort: '465', smtpPass: 'p@ss', mailTo: 'a@test.example; b@test.example', reportCron: '30 6 * * *', weeklyDay: '-1', pdfEnabled: false });
  assert.deepEqual([r.ok, r.cronChanged], [true, true]);
  assert.deepEqual([config.ollamaModel, config.lookbackDays, config.smtpPort, config.smtpSecure, config.reportCron, config.weeklyDay, config.pdfEnabled],
    ['qwen3.6:35b', 5, 465, true, '30 6 * * *', -1, false]);
  assert.deepEqual(config.mailTo, ['a@test.example', 'b@test.example']);

  const pub = publicSettings() as any;
  assert.deepEqual(pub.smtpPass, { set: true });                  // 값은 내보내지 않는다
  assert.ok(!JSON.stringify(pub).includes('p@ss'));
  assert.equal(pub.mailTo, 'a@test.example, b@test.example');

  saveSettings({ smtpPass: '', smtpHost: 'smtp2.test.example' });  // 빈 칸이면 기존 비밀번호 유지
  assert.equal(config.smtpPass, 'p@ss');
  saveSettings({}, ['smtpPass']);                                   // 지우기
  assert.equal(config.smtpPass, '');

  const bad = saveSettings({ mailTo: 'not-an-email', lookbackDays: '99', reportCron: 'abc', ollamaUrl: 'ftp://x', smtpHost: 'should-not-save' });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 4);
  assert.equal(config.smtpHost, 'smtp2.test.example');             // 하나라도 틀리면 아무것도 저장하지 않는다

  // 다시 시작해도 유지된다(DB에서 읽어 적용)
  Object.assign(config, { ollamaModel: 'x', lookbackDays: 2 });
  loadSettings();
  assert.deepEqual([config.ollamaModel, config.lookbackDays], ['qwen3.6:35b', 5]);
  assert.equal(get<any>(`SELECT value FROM settings WHERE key='weeklyDay'`).value, '-1');
});

test('관심 대상 엑셀: 내려받은 파일을 고쳐 올리면 신규·수정이 반영되고, 잘못된 행은 제외된다', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const { exportCustomers, planImport, applyImport } = await import('../src/customersXlsx.js');
  const { all, get, run } = await import('../src/db.js');
  run(`INSERT OR IGNORE INTO customers (name,type,relation,homepage_url,news_url,aliases,memo,active,created_at) VALUES ('엑셀기존','회사','고객','https://old.test.example','','','',1,'2026-01-01')`);
  const before = all<any>('SELECT * FROM customers').length;

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await exportCustomers() as any);
  const ws = wb.getWorksheet('관심 대상')!;
  assert.deepEqual((ws.getRow(1).values as any[]).slice(1), ['이름', '유형', '분류', '홈페이지', '소식 페이지', '별칭', '메모', '수집']);
  assert.equal(ws.rowCount, before + 1);
  assert.ok(wb.getWorksheet('작성 안내'));

  // 그대로 다시 올리면 바뀌는 것이 없어야 한다
  const same = await planImport(Buffer.from(await wb.xlsx.writeBuffer()));
  assert.deepEqual([same.creates.length, same.updates.length, same.unchanged, same.errors.length], [0, 0, before, 0]);

  let target = 0;
  ws.eachRow((row, n) => { if (row.getCell(1).value === '엑셀기존') target = n; });
  ws.getRow(target).getCell(3).value = '경쟁사';
  ws.getRow(target).getCell(4).value = { text: 'https://new.test.example', hyperlink: 'https://new.test.example' } as any;   // 엑셀이 자동으로 링크로 바꾼 셀
  ws.getRow(target).getCell(8).value = '중지';
  ws.addRow(['엑셀신규', '기관', '협력사', '', '', '신규별칭', '메모', '']);
  ws.addRow(['엑셀최소']);                                            // 이름만 있어도 기본값으로 등록
  ws.addRow(['', '회사', '고객']);                                    // 이름 없음
  ws.addRow(['엑셀잘못', '회사', '친구', 'ftp://x']);                 // 분류·주소 오류
  ws.addRow(['엑셀신규', '회사', '고객']);                            // 파일 안 중복
  const buf = Buffer.from(await wb.xlsx.writeBuffer());

  const plan = await planImport(buf);
  assert.deepEqual(plan.creates.map((c) => c.name), ['엑셀신규', '엑셀최소']);
  assert.deepEqual(plan.updates.map((u) => [u.name, u.changed]), [['엑셀기존', ['분류', '홈페이지', '수집']]]);
  assert.equal(plan.errors.length, 3);
  assert.match(plan.errors[1].message, /분류 값.*주소/);
  assert.equal(all<any>('SELECT * FROM customers').length, before);   // 미리보기는 저장하지 않는다

  applyImport(plan);
  assert.equal(all<any>('SELECT * FROM customers').length, before + 2);   // 삭제는 없다
  const old = get<any>(`SELECT * FROM customers WHERE name='엑셀기존'`);
  assert.deepEqual([old.relation, old.homepage_url, old.active], ['경쟁사', 'https://new.test.example', 0]);
  const min = get<any>(`SELECT * FROM customers WHERE name='엑셀최소'`);
  assert.deepEqual([min.type, min.relation, min.active], ['회사', '고객', 1]);

  await assert.rejects(planImport(Buffer.from('not an excel file')), /읽을 수 없습니다/);
  run(`DELETE FROM customers WHERE name LIKE '엑셀%'`);
});
