const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '#');
const kst = (d) => (d ? new Date(d).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16) : '');
const SRC = { news: '뉴스', naver_news: '뉴스(네이버)', blog: '블로그', cafe: '카페', homepage: '홈페이지' };

async function api(path, method = 'GET', body) {
  const res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `오류 (HTTP ${res.status})`);
  return data;
}

// ── 탭 ──
let customers = [];
document.querySelectorAll('nav button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x === b));
  for (const t of ['reports', 'customers', 'people', 'settings']) $('#tab-' + t).hidden = t !== b.dataset.tab;
  ({ reports: loadReports, customers: loadCustomers, people: loadPeople, settings: loadSettings })[b.dataset.tab]();
});

// ── 상태·실행 ──
let wasRunning = false;
let mailOk = false;
let pdfOk = false;
async function loadStatus() {
  try {
    const s = await api('/api/status');
    const [m, h] = s.cron.split(' ');
    const when = /^\d+$/.test(m) && /^\d+$/.test(h) ? `매일 ${h.padStart(2, '0')}:${m.padStart(2, '0')}` : s.cron;
    $('#status').innerHTML =
      `<span><i class="dot ${s.llm.ok ? 'ok' : 'warn'}"></i>AI 요약: ${esc(s.llm.ok ? s.llm.note : s.llm.note + ' (요약 없이 목록만)')}</span>` +
      `<span><i class="dot ${s.naver ? 'ok' : 'warn'}"></i>블로그·카페: ${s.naver ? '수집' : '네이버 키 미설정'}</span>` +
      `<span><i class="dot ${s.mail.ok ? 'ok' : 'warn'}"></i>메일: ${s.mail.ok ? `${s.mail.to}명에게 발송` : '미설정'}</span>` +
      (s.pdf ? '' : `<span><i class="dot warn"></i>PDF: 브라우저 없음</span>`) +
      `<span><i class="dot ok"></i>자동 리포트: ${esc(when)}${s.weeklyDay >= 0 ? ` · 주간 ${'일월화수목금토'[s.weeklyDay]}요일` : ''}</span>` +
      (s.lastRun ? `<span>최근 실행: ${esc(kst(s.lastRun.started_at))} ${s.lastRun.status === 'error' ? '<b style="color:var(--warn)">실패</b>' : s.lastRun.status === 'ok' ? '완료' : '진행 중'}</span>` : '');
    if (mailOk !== s.mail.ok || pdfOk !== s.pdf) { mailOk = s.mail.ok; pdfOk = s.pdf; loadReports(); }
    $('#runBtn').disabled = s.running;
    $('#runBtn').textContent = s.running ? '수집 중…' : '지금 수집·리포트';
    if (wasRunning && !s.running) { loadReports(true); if (!$('#tab-customers').hidden) loadCustomers(); if (!$('#tab-people').hidden) loadPeople(); }
    wasRunning = s.running;
  } catch { $('#status').textContent = '서버 연결 끊김'; }
}
$('#runBtn').onclick = async () => {
  try { await api('/api/run', 'POST'); wasRunning = true; } catch (e) { alert(e.message); }
  loadStatus();
};
$('#weeklyBtn').onclick = async () => {
  const b = $('#weeklyBtn'); b.disabled = true; b.textContent = '만드는 중…';
  try { await api('/api/run-weekly', 'POST'); await loadReports(true); } catch (e) { alert(e.message); }
  b.disabled = false; b.textContent = '주간 리포트 생성';
};
setInterval(loadStatus, 4000);

// ── 리포트 ──
let currentReport = null;
async function loadReports(pickLatest) {
  const list = await api('/api/reports');
  if (pickLatest || !list.some((r) => r.id === currentReport)) currentReport = list[0]?.id ?? null;
  const TR = { schedule: '자동', manual: '수동', catchup: '자동(보충)' };
  $('#reportList').innerHTML = list.map((r) =>
    `<div data-id="${r.id}" class="${r.id === currentReport ? 'on' : ''}">${esc(r.report_date)} ${r.kind === 'weekly' ? '<span class="tag more">주간</span> ' : ''}<span class="tag">${TR[r.trigger] || ''}</span>
     <small>${esc(kst(r.created_at).slice(11))} 생성 · ${r.kind === 'weekly' ? '7일간 자료' : '신규'} ${r.item_count}건${r.llm_used ? '' : ' · 요약 없음'}</small>
     <small>${pdfOk || r.pdf_file ? `<a href="/api/reports/${r.id}/pdf" data-pdf download>PDF 저장</a> · ` : ''}${r.has_data ? `<a href="/api/reports/${r.id}/xlsx" data-pdf download>엑셀 저장</a> · ` : ''}<a href="/api/reports/${r.id}/html" target="_blank" data-pdf>새 창</a></small>
     <small>메일: ${esc(r.mail_status || '미발송')} ${mailOk ? `<button class="small" data-send="${r.id}">${r.mail_status.startsWith('발송 완료') ? '다시 보내기' : '보내기'}</button>` : ''}</small></div>`).join('');
  $('#reportList').querySelectorAll('[data-pdf]').forEach((a) => a.onclick = (e) => e.stopPropagation());
  $('#reportList').querySelectorAll('[data-send]').forEach((b) => b.onclick = async (e) => {
    e.stopPropagation(); b.disabled = true; b.textContent = '보내는 중…';
    try { await api(`/api/reports/${b.dataset.send}/send`, 'POST'); } catch (err) { alert(err.message); }
    loadReports();
  });
  $('#reportList').querySelectorAll('div[data-id]').forEach((d) => d.onclick = () => { currentReport = Number(d.dataset.id); loadReports(); });
  $('#reportFrame').hidden = !currentReport;
  $('#reportEmpty').textContent = currentReport ? '' : '아직 리포트가 없습니다. [고객] 탭에서 고객을 등록한 뒤 [지금 수집·리포트]를 누르세요.';
  const src = currentReport ? `/api/reports/${currentReport}/html` : 'about:blank';
  if ($('#reportFrame').getAttribute('src') !== src) $('#reportFrame').setAttribute('src', src);
}

// ── 대화상자 ──
function openForm(title, fields, values, onSave, onDelete) {
  const f = $('#dlgForm');
  f.innerHTML = `<h3>${esc(title)}</h3>` + fields.map((x) => {
    const v = esc(values[x.key] ?? '');
    const input = x.options ? `<select name="${x.key}">${x.options.map((o) => `<option value="${esc(o[0])}"${String(values[x.key]) === String(o[0]) ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`
      : x.area ? `<textarea name="${x.key}" rows="2">${v}</textarea>`
      : `<input name="${x.key}" value="${v}" placeholder="${esc(x.ph || '')}">`;
    return `<label>${esc(x.label)}${input}</label>`;
  }).join('') + `<div class="err"></div><div class="btns">${onDelete ? '<button type="button" id="dlgDel">삭제</button>' : ''}<button type="button" id="dlgCancel">취소</button><button type="submit" class="primary">저장</button></div>`;
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await onSave(Object.fromEntries(new FormData(f))); $('#dlg').close(); } catch (err) { f.querySelector('.err').textContent = err.message; }
  };
  $('#dlgCancel').onclick = () => $('#dlg').close();
  if (onDelete) $('#dlgDel').onclick = async () => { if (confirm('삭제하면 수집된 자료도 함께 지워집니다. 삭제할까요?')) { await onDelete(); $('#dlg').close(); } };
  $('#dlg').showModal();
}

// ── 고객 ──
const RELATIONS = ['고객', '잠재고객', '경쟁사', '협력사', '기타'];
const relTag = (r) => `<span class="tag rel${r === '경쟁사' ? ' rival' : ''}">${esc(r)}</span>`;
const CUSTOMER_FIELDS = [
  { key: 'name', label: '이름 (검색어로 사용)', ph: '예: 한국항공우주산업' },
  { key: 'relation', label: '분류', options: RELATIONS.map((r) => [r, r]) },
  { key: 'type', label: '구분', options: [['회사', '회사'], ['기관', '기관']] },
  { key: 'aliases', label: '별칭·약칭 (쉼표로 구분)', ph: '예: KAI, 카이' },
  { key: 'homepage_url', label: '홈페이지 주소', ph: 'https://' },
  { key: 'news_url', label: '공지·보도자료 페이지 주소 (있으면)', ph: 'https://' },
  { key: 'memo', label: '관심사항 (AI 요약 시 참고)', area: true },
  { key: 'active', label: '수집', options: [['1', '수집함'], ['0', '일시 중지']] },
];
async function loadCustomers() {
  customers = await api('/api/customers');
  customers.sort((a, b) => RELATIONS.indexOf(a.relation) - RELATIONS.indexOf(b.relation) || a.name.localeCompare(b.name, 'ko'));
  const rf = $('#relFilter'), cur = rf.value;
  rf.innerHTML = `<option value="">전체 분류 (${customers.length})</option>` + RELATIONS.filter((r) => customers.some((c) => c.relation === r))
    .map((r) => `<option value="${r}">${r} (${customers.filter((c) => c.relation === r).length})</option>`).join('');
  rf.value = [...rf.options].some((o) => o.value === cur) ? cur : '';
  const shown = customers.filter((c) => !rf.value || c.relation === rf.value);
  $('#customerTable').innerHTML = `<tr><th>대상</th><th>분류</th><th>구분</th><th>홈페이지</th><th>누적 자료</th><th>인물</th><th>최근 수집</th><th></th></tr>` +
    (shown.length ? shown.map((c) => `<tr>
      <td><b>${esc(c.name)}</b>${c.aliases ? ` <span class="dim">(${esc(c.aliases)})</span>` : ''}${c.active ? '' : ' <span class="tag cand">중지</span>'}</td>
      <td>${relTag(c.relation)}</td><td>${esc(c.type)}</td>
      <td>${c.homepage_url ? `<a href="${esc(safeUrl(c.homepage_url))}" target="_blank" rel="noopener noreferrer">열기</a>` : '<span class="dim">-</span>'}</td>
      <td>${c.item_count}</td><td>${c.people_count}</td><td>${esc(kst(c.last_collected)) || '<span class="dim">-</span>'}</td>
      <td class="act"><button class="small" data-act="${c.id}">동정 보기</button> <button class="small" data-edit="${c.id}">수정</button></td></tr>`).join('')
      : `<tr><td colspan="8" class="dim">등록된 대상이 없습니다. [+ 대상 등록]으로 추가하세요.</td></tr>`);
  $('#customerTable').querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => editCustomer(customers.find((c) => c.id == b.dataset.edit)));
  $('#customerTable').querySelectorAll('[data-act]').forEach((b) => b.onclick = () => showActivity(customers.find((c) => c.id == b.dataset.act)));
}
function editCustomer(c) {
  openForm(c ? '대상 수정' : '대상 등록', CUSTOMER_FIELDS, c ? { ...c, active: String(c.active) } : { type: '회사', relation: $('#relFilter').value || '고객', active: '1' },
    async (v) => { v.active = v.active === '1'; await api(c ? `/api/customers/${c.id}` : '/api/customers', c ? 'PUT' : 'POST', v); loadCustomers(); },
    c ? async () => { await api(`/api/customers/${c.id}`, 'DELETE'); $('#activity').hidden = true; loadCustomers(); } : null);
}
$('#addCustomer').onclick = () => editCustomer(null);
$('#relFilter').onchange = loadCustomers;

async function showActivity(c) {
  const a = await api(`/api/customers/${c.id}/activity`);
  const days = [...Array(14)].map((_, i) => new Date(Date.now() - (13 - i) * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }));
  const counts = days.map((d) => a.daily.find((x) => x.d === d)?.n ?? 0);
  const max = Math.max(1, ...counts);
  // 유사 기사는 대표(묶음의 group_id에 해당하는 자료) 아래로 접는다.
  const byId = new Map(a.items.map((i) => [i.id, i]));
  const map = new Map();
  for (const i of a.items) {
    const key = i.group_id && byId.has(i.group_id) ? i.group_id : i.id;
    if (!map.has(key)) map.set(key, { rep: byId.get(key), others: [] });
    if (i.id !== key) map.get(key).others.push(i);
  }
  const groups = [...map.values()];
  const link = (i) => `<a href="${esc(safeUrl(i.url))}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a>`;
  $('#activity').hidden = false;
  $('#activity').innerHTML = `<h2>${esc(c.name)} — 최근 동정 <span class="dim" style="font-size:13px;font-weight:400">자료 ${a.items.length}건 · ${groups.length}묶음</span></h2>
    <h3 style="margin-top:14px">최근 14일 언급량 (수집 자료 건수)</h3>
    <div class="bars">${counts.map((n) => `<div style="height:${(n / max) * 100}%">${n ? `<span>${n}</span>` : ''}</div>`).join('')}</div>
    <div class="axis">${days.map((d) => `<span>${d.slice(8)}</span>`).join('')}</div>
    <ul class="timeline">${groups.length ? groups.map(({ rep: i, others }) => `<li${i.relevant ? '' : ' class="dim"'}><span class="tag">${esc(SRC[i.source] || i.source)}</span>
      ${link(i)}${others.length ? ` <span class="tag more">외 ${others.length}건</span>` : ''}
      <span class="dim"> ${esc(i.publisher)} · ${esc(kst(i.published_at || i.collected_at))}</span>
      ${others.length ? `<details><summary>유사 보도 ${others.length}건 펼치기</summary><ul>${others.map((o) => `<li>${link(o)} <span class="dim">${esc(o.publisher)} · ${esc(kst(o.published_at || o.collected_at))}</span></li>`).join('')}</ul></details>` : ''}</li>`).join('') : '<li class="dim">수집된 자료가 없습니다.</li>'}</ul>`;
  $('#activity').scrollIntoView({ behavior: 'smooth' });
}

// ── 인물 ──
async function loadPeople() {
  if (!customers.length) customers = await api('/api/customers');
  const sel = $('#peopleFilter'), cur = sel.value;
  sel.innerHTML = `<option value="">전체 대상</option>` + customers.map((c) => `<option value="${c.id}">[${esc(c.relation)}] ${esc(c.name)}</option>`).join('');
  sel.value = cur;
  const people = await api('/api/people' + (sel.value ? `?customer_id=${sel.value}` : ''));
  $('#peopleTable').innerHTML = `<tr><th>소속</th><th>이름</th><th>직함</th><th>부서</th><th>상태</th><th>최근 동정</th><th></th></tr>` +
    (people.length ? people.map((p) => `<tr>
      <td>${esc(p.customer_name)} ${relTag(p.customer_relation)}</td><td><b>${esc(p.name)}</b></td><td>${esc(p.title)}</td><td>${esc(p.dept)}</td>
      <td><span class="tag ${p.status === 'confirmed' ? 'ok' : 'cand'}">${p.status === 'confirmed' ? '확정' : '후보'}</span></td>
      <td>${p.last_event ? `${esc(p.last_event.slice(0, 90))} <span class="dim">${esc(kst(p.last_event_at).slice(0, 10))}</span>` : '<span class="dim">-</span>'}</td>
      <td class="act">${p.status === 'confirmed' ? '' : `<button class="small" data-ok="${p.id}">확정</button> `}<button class="small" data-ev="${p.id}">이력</button> <button class="small" data-edit="${p.id}">수정</button></td></tr>`).join('')
      : `<tr><td colspan="7" class="dim">인물이 없습니다. 직접 등록하거나, 수집 후 자동 추출된 후보를 확인하세요.</td></tr>`);
  const find = (id) => people.find((p) => p.id == id);
  $('#peopleTable').querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => editPerson(find(b.dataset.edit)));
  $('#peopleTable').querySelectorAll('[data-ok]').forEach((b) => b.onclick = async () => { const p = find(b.dataset.ok); await api(`/api/people/${p.id}`, 'PUT', { ...p, status: 'confirmed' }); loadPeople(); });
  $('#peopleTable').querySelectorAll('[data-ev]').forEach((b) => b.onclick = () => showEvents(find(b.dataset.ev)));
}
$('#peopleFilter').onchange = loadPeople;
function editPerson(p) {
  if (!p && !customers.length) return alert('먼저 고객을 등록하세요.');
  const fields = [
    ...(p ? [] : [{ key: 'customer_id', label: '소속', options: customers.map((c) => [c.id, `[${c.relation}] ${c.name}`]) }]),
    { key: 'name', label: '이름' }, { key: 'title', label: '직함', ph: '예: 대표이사' }, { key: 'dept', label: '부서' },
    { key: 'status', label: '상태', options: [['confirmed', '확정'], ['candidate', '후보(미확인)']] },
    { key: 'note', label: '메모', area: true },
  ];
  openForm(p ? '인물 수정' : '인물 등록', fields, p || { status: 'confirmed', customer_id: $('#peopleFilter').value || customers[0]?.id },
    async (v) => { await api(p ? `/api/people/${p.id}` : '/api/people', p ? 'PUT' : 'POST', v); loadPeople(); },
    p ? async () => { await api(`/api/people/${p.id}`, 'DELETE'); $('#personEvents').hidden = true; loadPeople(); } : null);
}
$('#addPerson').onclick = () => editPerson(null);
async function showEvents(p) {
  const ev = await api(`/api/people/${p.id}/events`);
  $('#personEvents').hidden = false;
  $('#personEvents').innerHTML = `<h2>${esc(p.name)} ${esc(p.title)} — 동정 이력</h2><ul class="timeline">` +
    (ev.length ? ev.map((e) => `<li><span class="tag">${esc(e.event_type)}</span> ${esc(e.summary)}
      ${e.item_url ? `<a href="${esc(safeUrl(e.item_url))}" target="_blank" rel="noopener noreferrer">원문</a>` : ''} <span class="dim">${esc(kst(e.created_at))}</span></li>`).join('')
      : '<li class="dim">기록된 동정이 없습니다.</li>') + '</ul>';
  $('#personEvents').scrollIntoView({ behavior: 'smooth' });
}

// ── 관심 대상 엑셀 내려받기·올리기 ──
$('#xlsxDown').onclick = () => { location.href = '/api/customers/export.xlsx'; };
$('#xlsxUp').onclick = () => { $('#xlsxFile').value = ''; $('#xlsxFile').click(); };
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
async function sendXlsx(file, apply) {
  const res = await fetch('/api/customers/import' + (apply ? '?apply=1' : ''), { method: 'POST', headers: { 'Content-Type': XLSX_MIME }, body: file });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || (res.status === 413 ? '파일이 너무 큽니다 (5MB 이하).' : `오류 (HTTP ${res.status})`));
  return data;
}
$('#xlsxFile').onchange = async () => {
  const file = $('#xlsxFile').files[0];
  if (!file) return;
  const dlg = $('#dlg'), form = $('#dlgForm');
  const close = '<div class="btns"><button value="cancel">닫기</button></div>';
  let p;
  try { p = await sendXlsx(file, false); }
  catch (e) { form.innerHTML = `<h3>엑셀 올리기</h3><p style="color:var(--warn)">${esc(e.message)}</p>${close}`; dlg.showModal(); return; }
  const n = p.creates.length + p.updates.length;
  const sec = (title, rows) => (rows.length ? `<h4>${title} ${rows.length}건</h4><div class="list">${rows.join('<br>')}</div>` : '');
  form.innerHTML = `<h3>엑셀 올리기 — 확인</h3>
    <p class="hint" style="margin:0">${esc(file.name)} · 아직 저장되지 않았습니다. 내용을 확인한 뒤 [적용]을 누르세요.</p>
    ${sec('새로 등록', p.creates.map((c) => `${esc(c.name)} <span class="dim">(${esc(c.relation)})</span>`))}
    ${sec('수정', p.updates.map((c) => `${esc(c.name)} <span class="dim">— ${esc(c.changed.join(', '))}</span>`))}
    ${p.unchanged ? `<h4>변경 없음 ${p.unchanged}건</h4>` : ''}
    ${sec('<span style="color:var(--warn)">오류로 제외</span>', p.errors.map((e) => `${e.row}행 ${esc(e.name)} <span class="dim">— ${esc(e.message)}</span>`))}
    ${n ? '' : '<p style="margin-top:12px">등록하거나 수정할 내용이 없습니다.</p>'}
    <p class="hint">엑셀에 없는 대상은 삭제되지 않고 그대로 남습니다.</p>
    <div class="btns"><button value="cancel">취소</button>${n ? `<button class="primary" id="xlsxApply" value="ok">적용 (${n}건)</button>` : ''}</div>`;
  if (n) $('#xlsxApply').onclick = async (ev) => {
    ev.preventDefault();
    try {
      const r = await sendXlsx(file, true);
      form.innerHTML = `<h3>엑셀 올리기 — 완료</h3><p>새로 등록 ${r.creates.length}건, 수정 ${r.updates.length}건을 적용했습니다.${r.errors.length ? ` 오류 ${r.errors.length}건은 제외했습니다.` : ''}</p>${close}`;
      loadCustomers();
    } catch (e) { form.innerHTML = `<h3>엑셀 올리기</h3><p style="color:var(--warn)">${esc(e.message)}</p>${close}`; }
  };
  dlg.showModal();
};

// ── 환경설정 ──
const DAYS = [['-1', '자동 생성 안 함'], ['1', '월요일'], ['2', '화요일'], ['3', '수요일'], ['4', '목요일'], ['5', '금요일'], ['6', '토요일'], ['0', '일요일']];
let setCur = {};
const inp = (key, label, opt = {}) => `<label>${esc(label)}<input type="${opt.type || 'text'}" data-k="${key}" value="${esc(setCur[key] ?? '')}" placeholder="${esc(opt.ph || '')}"${opt.min !== undefined ? ` min="${opt.min}" max="${opt.max}"` : ''}></label>`;
const secret = (key, label) => `<label>${esc(label)} ${setCur[key]?.set ? '<span class="tag ok">설정됨</span>' : '<span class="tag cand">미설정</span>'}
  <input type="password" data-k="${key}" autocomplete="new-password" placeholder="${setCur[key]?.set ? '바꿀 때만 입력 (빈 칸이면 기존 값 유지)' : ''}"></label>
  ${setCur[key]?.set ? `<label class="chk"><input type="checkbox" data-clear="${key}"> 저장된 값 지우기</label>` : ''}`;
const chk = (key, label) => `<label class="chk"><input type="checkbox" data-k="${key}"${setCur[key] ? ' checked' : ''}> ${esc(label)}</label>`;
const testRes = {};   // 확인 결과는 화면을 다시 그려도 남긴다
const testBtn = (what, label) => `<div class="test"><button data-test="${what}">${esc(label)}</button><span class="res" id="res-${what}">${testRes[what] || ''}</span></div>`;

async function loadSettings() {
  try { setCur = await api('/api/settings'); }
  catch (e) { $('#setBody').innerHTML = `<div class="card dim">${esc(e.message)}</div>`; $('#setSave').hidden = true; return; }
  const m = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(setCur.reportCron);   // "분 시 * * *" 형태면 시각 입력으로 보여 준다
  const time = m ? `${m[2].padStart(2, '0')}:${m[1].padStart(2, '0')}` : '';
  $('#setBody').innerHTML = `
  <div class="card"><h3>AI 요약 (로컬 Ollama)</h3><p class="hint">꺼져 있으면 요약 없이 원문 목록만 리포트합니다.</p>
    ${inp('ollamaUrl', 'Ollama 주소', { ph: 'http://127.0.0.1:11434' })}
    <label>AI 모델<input type="text" data-k="ollamaModel" value="${esc(setCur.ollamaModel)}" list="modelList" placeholder="qwen3.5:9b"></label><datalist id="modelList"></datalist>
    ${testBtn('llm', '저장하고 연결 확인')}</div>
  <div class="card"><h3>검색</h3><p class="hint">뉴스(Google)는 키 없이 수집합니다. 블로그·카페는 네이버 검색 API 키(무료, developers.naver.com)가 있어야 합니다.</p>
    ${inp('naverId', '네이버 Client ID')}${secret('naverSecret', '네이버 Client Secret')}
    ${inp('lookbackDays', '며칠 전 자료까지 수집할지 (1~14)', { type: 'number', min: 1, max: 14 })}
    ${testBtn('search', '저장하고 검색 확인')}</div>
  <div class="card"><h3>메일 발송</h3><p class="hint">서버 주소와 받는 사람이 비어 있으면 메일을 보내지 않습니다. 서버 정보는 사내 IT 담당자에게 확인하세요.</p>
    <div class="row">${inp('smtpHost', '메일 서버 주소 (SMTP)', { ph: 'smtp.example.com' })}${inp('smtpPort', '포트', { type: 'number', min: 1, max: 65535 })}</div>
    ${inp('smtpUser', '계정')}${secret('smtpPass', '비밀번호')}
    ${inp('mailFrom', '보내는 사람 (비우면 계정과 같음)')}${inp('mailTo', '받는 사람 (여러 명은 쉼표로 구분)')}
    ${chk('mailOnManual', '수동 실행([지금 수집·리포트]) 때도 메일 발송')}
    ${testBtn('mail', '저장하고 시험 메일 보내기')}</div>
  <div class="card"><h3>리포트 일정·저장</h3>
    ${time ? `<label>일일 리포트 시각 (한국시간)<input type="time" id="setTime" value="${time}"></label>`
      : `${inp('reportCron', '일일 리포트 시각 (cron 형식)')}<p class="hint">.env에서 직접 지정한 형식이라 그대로 표시합니다.</p>`}
    <label>주간 리포트 요일<select data-k="weeklyDay">${DAYS.map(([v, t]) => `<option value="${v}"${String(setCur.weeklyDay) === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <div style="margin-top:14px">${chk('pdfEnabled', '리포트를 PDF로도 저장')}${chk('xlsxEnabled', '리포트를 엑셀로도 저장')}</div>
    <p class="hint" style="margin-top:14px">접속 주소·포트(HOST, PORT)와 PDF용 브라우저 경로(PDF_BROWSER)는 보안상 <code>.env</code> 파일에서만 바꿀 수 있습니다.</p></div>`;
  $('#setSave').hidden = false;
  $('#setBody').querySelectorAll('[data-test]').forEach((b) => b.onclick = () => runTest(b.dataset.test));
}

async function saveSettings() {
  const values = {}, clear = [];
  $('#setBody').querySelectorAll('[data-k]').forEach((el) => { values[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; });
  $('#setBody').querySelectorAll('[data-clear]').forEach((el) => { if (el.checked) clear.push(el.dataset.clear); });
  const t = $('#setTime');
  if (t) { if (!t.value) throw new Error('일일 리포트 시각을 입력하세요.'); const [h, m] = t.value.split(':').map(Number); values.reportCron = `${m} ${h} * * *`; }
  await api('/api/settings', 'PUT', { values, clear });
  await loadSettings(); loadStatus();
}
const setMsg = (text, ok) => { const el = $('#setMsg'); el.textContent = text; el.style.color = ok ? 'var(--ok)' : 'var(--warn)'; };
$('#setSave').onclick = async () => {
  try { await saveSettings(); setMsg('저장했습니다. 바로 적용됩니다.', true); } catch (e) { setMsg(e.message, false); }
};
async function runTest(what) {
  try { await saveSettings(); } catch (e) { setMsg(e.message, false); return; }
  setMsg('저장했습니다.', true);
  const show = (html) => { testRes[what] = html; const el = $('#res-' + what); if (el) el.innerHTML = html; };
  const line = (ok, text) => `<span class="res ${ok ? 'ok' : 'bad'}">${esc(text)}</span>`;
  show('확인 중…');
  try {
    const r = await api(`/api/settings/test/${what}`, 'POST');
    if (what === 'search') show(r.results.map((x) => line(x.ok, `${x.label}: ${x.note}`)).join('<br>'));
    else show(line(r.ok, r.note + (what === 'llm' && !r.ok && r.models?.length ? ` — 설치된 모델: ${r.models.join(', ')}` : '')));
    if (what === 'llm') $('#modelList').innerHTML = (r.models || []).map((m) => `<option value="${esc(m)}">`).join('');
  } catch (e) { show(line(false, e.message)); }
}

loadStatus();
loadReports(true);
