/* AX-2027 영업 워게임 — 화면 */
(function () {
  const AX = window.AX, E = AX.engine, G = AX.agent, T = AX.TARGET;
  const $ = (id) => document.getElementById(id);
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eok = (v) => (v / 100).toFixed(1);
  const pct = (v) => Math.round(v * 100) + '%';
  const SAVE = 'ax2027.save.v2', HOF = 'ax2027.hof';
  const TABS = [['map', '작전지도'], ['pipeline', '파이프라인'], ['missions', '목표·미션'], ['approvals', '결재함'], ['intel', '경쟁 정보'], ['monitor', '모니터링'], ['rewards', '보상']];
  let S, ui = { tab: 'map', auto: false, speed: 900, sel: null, logSeen: 0, brief: true, timer: null };

  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 불가 환경 */ } } };
  function save() { store.set(SAVE, { S, brief: ui.brief }); }
  const grade = (d) => (d.status === 'won' ? 'W' : d.status === 'lost' || d.status === 'dropped' || d.status === 'dead' ? 'X' : d.stage === 0 ? 'L' : AX.GRADES[d.stage]);
  const gradeTxt = (d) => ({ W: '✓', X: '×', L: '·' }[grade(d)] || grade(d));
  const amtTxt = (d) => `${eok(E.amtOf(d))}억${d.est && d.status !== 'won' ? '<span class="assume">가정</span>' : ''}`;
  const pending = () => S.approvals.filter((a) => a.status === 'pending');
  const fundTxt = (d) => (d.fund === 'own' ? '자체 예산' : AX.PROGRAMS[d.fund].name + ({ none: '', prep: ` · 계획서 ${Math.min(100, d.fprog)}%`, applied: ' · 심사 중', won: ' · 선정', failed: ' · 탈락' }[d.fundState] || ''));

  /* ---------- 상단 ---------- */
  function renderTop() {
    const w = Math.min(S.week, 52), d = E.weekDate(w), m = E.monthOf(w);
    $('clock').innerHTML = `<span class="wk num">W${String(w).padStart(2, '0')}</span><span class="dt">2027년 ${m}월 ${d.getUTCDate()}일 주간<br>${S.over ? '작전 종료' : `${E.SCEN[S.opts.scenario].name} 시나리오 · 시드 ${S.seed}`}</span>`;
    // 52주 달력: 월 구획, 세미나(▲), 지원사업 발표(◆), 현재 주
    const W = 520, x = (k) => 4 + ((k - 1) / 52) * (W - 8); let g = '';
    for (let mm = 1; mm <= 12; mm++) { const ws = E.weeksInMonth(mm), x0 = x(ws[0]), x1 = x(ws[ws.length - 1] + 1); g += `<rect x="${x0}" y="14" width="${x1 - x0 - 1}" height="10" fill="${mm < m || S.over ? '#1d3352' : mm === m ? '#234a7a' : '#111d30'}"/><text x="${(x0 + x1) / 2}" y="10" text-anchor="middle" font-size="9" fill="${mm === m ? '#e7eef7' : '#5f7390'}" font-family="Saira Condensed">${mm}월</text>`; }
    AX.SEMINARS.forEach((s) => { g += `<path d="M${x(s.w + 0.5) - 4} 36 l4 -7 l4 7z" fill="${S.flags['held_' + s.k] ? '#2fbf71' : '#5f7390'}" data-tip="${h(s.name)}|${s.w}주차 · ${s.cost}백만원"/>`; });
    const seen = {}; for (const k in AX.PROGRAMS) AX.PROGRAMS[k].rounds.forEach((r) => { const key = r[1]; seen[key] = (seen[key] || []).concat(AX.PROGRAMS[k].name); });
    for (const k in seen) { const xx = x(+k + 0.5); g += `<rect x="${xx - 3}" y="29" width="6" height="6" transform="rotate(45 ${xx} 32)" fill="none" stroke="#338ced" data-tip="지원사업 선정 발표 (${k}주차)|${h(seen[k].join(', '))}"/>`; }
    g += `<rect x="${x(w)}" y="12" width="${(W - 8) / 52}" height="14" fill="#f0b03a"/>`;
    $('timeline').innerHTML = `<svg viewBox="0 0 ${W} 40" preserveAspectRatio="none" role="img" aria-label="${w}주차 / 52주">${g}</svg>`;
    $('controls').innerHTML = `
      <button class="btn pri" data-act="step" ${S.over ? 'disabled' : ''}>1주 진행</button>
      <button class="btn ${ui.auto ? 'warn' : ''}" data-act="auto" ${S.over ? 'disabled' : ''}>${ui.auto ? '일시정지' : '자동 진행'}</button>
      <select class="sel" id="speed" aria-label="자동 진행 속도"><option value="1500">느리게</option><option value="900">보통</option><option value="350">빠르게</option><option value="60">최고속</option></select>
      <label class="tog" data-tip="전결 위임|결재 사안을 에이전트 권고대로 즉시 처리한다. 끄면 센터장이 직접 결재한다."><input type="checkbox" id="delegate" ${S.opts.delegate ? 'checked' : ''}>전결 위임</label>
      <button class="btn ghost" data-act="new">새 작전</button>`;
    $('speed').value = String(ui.speed);
  }
  function renderKpis() {
    const f = E.forecast(S), m = E.monthOf(Math.min(S.week, 52));
    const planCum = (k) => AX.PLAN_M[k].slice(0, S.over ? 12 : m - 1).reduce((a, b) => a + b, 0);
    const one = (k) => {
      const v = S.kpi[k], t = T[k], r = v / t, fr = Math.min(1.15, f[k] / t), pc = planCum(k), ok = v >= t;
      return `<div class="kpi"><h4><span>${AX.KPI_LABEL[k]}</span><span>목표 ${eok(t)}억</span></h4>
        <div class="big num">${eok(v)}<span class="unit">억</span><small class="pill ${ok ? 'ok' : r >= pc / t ? 'blue' : 'warn'}">${ok ? '달성' : pct(r)}</small></div>
        <div class="gauge" data-tip="${AX.KPI_LABEL[k]}|실적 ${eok(v)}억 · 연말 전망 ${eok(f[k])}억 · 목표 ${eok(t)}억"><i class="fc" style="width:${Math.min(100, (fr / 1.15) * 100)}%"></i><i class="${ok ? 'ok' : ''}" style="width:${Math.min(100, (r / 1.15) * 100)}%"></i><u style="left:${100 / 1.15}%"></u></div>
        <div class="sub"><span>사업계획 누계 ${eok(pc)}억</span><span>확률 적용 연말 전망 <b class="num">${eok(f[k])}</b>억</span></div></div>`;
    };
    const A = S.agent, nx = AX.LEVELS[A.level + 1], cap = E.capacity(S), pn = pending().length;
    $('kpis').innerHTML = one('contract') + one('revenue') + one('net') +
      `<div class="kpi"><h4><span>고객 접점</span><span>목표 100</span></h4><div class="big num">${S.contacts}<span class="unit">개사</span></div><div class="gauge"><i class="${S.contacts >= 100 ? 'ok' : ''}" style="width:${Math.min(100, S.contacts)}%"></i></div><div class="sub"><span>진행 안건 ${E.active(S).length}건</span><span>수주 ${A.wins} · 실주 ${A.losses}</span></div></div>
       <div class="kpi"><h4><span>수행 능력</span><span>센터 ${3 + S.staff.dev + S.staff.fde}명</span></h4><div class="big num">${cap.load.toFixed(1)}<span class="unit">/ ${cap.cap.toFixed(1)}</span><small class="pill ${cap.ratio < 0.85 ? 'bad' : cap.ratio < 1 ? 'warn' : 'ok'}">${cap.ratio < 1 ? '과부하' : '여유'}</small></div><div class="gauge"><i style="width:${Math.min(100, (cap.load / Math.max(cap.cap, 1)) * 100)}%;background:${cap.ratio < 1 ? 'var(--hostile)' : 'var(--blue)'}"></i></div><div class="sub"><span>영업 ${S.staff.sales} · 개발 ${S.staff.dev} · FDE ${S.staff.fde}</span></div></div>
       <div class="kpi"><h4><span>영업 에이전트</span><span>${pn ? `<span class="pill warn">결재 대기 ${pn}</span>` : ''}</span></h4><div class="big num">${A.rp.toLocaleString()}<span class="unit">RP</span></div><div class="gauge"><i style="width:${nx ? Math.min(100, ((A.rp - AX.LEVELS[A.level][0]) / (nx[0] - AX.LEVELS[A.level][0])) * 100) : 100}%;background:var(--amber)"></i></div><div class="sub"><span>Lv.${A.level + 1} ${AX.LEVELS[A.level][1]}</span><span>${nx ? `다음 ${nx[0].toLocaleString()}` : '최고 등급'}</span></div></div>`;
  }
  function renderTabs() {
    const pn = pending().length;
    $('tabs').innerHTML = TABS.map(([k, n]) => `<button class="tab" data-act="tab:${k}" ${ui.tab === k ? 'aria-current="page"' : ''}><span>${n}</span>${k === 'approvals' && pn ? `<span class="bdg">${pn}</span>` : ''}</button>`).join('') +
      `<div class="foot">당신은 제조AX기술센터장입니다. 영업 에이전트가 올린 결재를 처리하고 과정을 지켜봅니다.<br><br>기준 자료: 사업계획서 1202 · 영업전략 1224 · 사업계획 엑셀 1230</div>`;
  }

  /* ---------- 작전지도 ---------- */
  const LAND = 'M360 60 L620 40 L660 150 L690 280 L712 335 L695 430 L670 500 L620 545 L590 572 L540 560 L490 592 L430 602 L380 612 L340 582 L330 500 L355 430 L330 380 L340 320 L365 280 L340 230 L375 180 L350 130Z';
  const COLS = { L: ['seoul', 'chung', 'etc', 'jeonnam', 'sacheon'], R: ['pohang', 'changwon', 'geoje'] };
  function viewMap() {
    const acted = {}; if (S.cur && S.cur.w === S.week - (S.over ? 0 : 1)) S.cur.actions.forEach((a) => { if (a.dealId) acted[a.dealId] = 1; });
    const bySite = {}; S.deals.forEach((d) => { if (d.status === 'active' || d.status === 'won') (bySite[d.site] = bySite[d.site] || []).push(d); });
    let g = '', boxes = '';
    for (let x = 0; x <= 960; x += 40) g += `<line x1="${x}" y1="0" x2="${x}" y2="720" stroke="#16263c" stroke-width="${x % 200 ? 0.5 : 1}"/>`;
    for (let y = 0; y <= 720; y += 40) g += `<line x1="0" y1="${y}" x2="960" y2="${y}" stroke="#16263c" stroke-width="${y % 200 ? 0.5 : 1}"/>`;
    const BW = 216, CW = 35, PER = 6;
    ['L', 'R'].forEach((side) => {
      let y = 28; const bx = side === 'L' ? 10 : 734;
      COLS[side].forEach((sk) => {
        const st = AX.SITES[sk], ds = (bySite[sk] || []).sort((a, b) => (b.status === 'active') - (a.status === 'active') || b.stage - a.stage || E.amtOf(b) - E.amtOf(a));
        const rows = Math.max(1, Math.ceil(ds.length / PER)), bh = 26 + rows * 46;
        const act = ds.filter((d) => d.status === 'active'), sum = act.reduce((s, d) => s + E.amtOf(d), 0), won = ds.filter((d) => d.status === 'won').reduce((s, d) => s + d.amt, 0);
        const nx = st.x + 190, ny = st.y;
        if (sk !== 'etc') boxes += `<path class="lead" d="M${nx} ${ny} L${side === 'L' ? bx + BW : bx} ${y + 13}"/>`;
        boxes += `<rect class="box" x="${bx}" y="${y}" width="${BW}" height="${bh}" rx="4"/><rect class="boxh" x="${bx}" y="${y}" width="${BW}" height="22" rx="4"/><text class="lbl" x="${bx + 8}" y="${y + 15}">${st.name}</text><text class="sub" x="${bx + BW - 8}" y="${y + 15}" text-anchor="end">진행 ${act.length}건 ${eok(sum)}억${won ? ` · 수주 ${eok(won)}억` : ''}</text>`;
        ds.forEach((d, i) => {
          const tx = bx + 5 + (i % PER) * CW, ty = y + 27 + Math.floor(i / PER) * 46, gk = grade(d), col = { A: 'var(--gA)', B: 'var(--gB)', C: 'var(--gC)', D: 'var(--gD)', L: '#3b4c63', W: 'var(--good)' }[gk];
          boxes += `<g class="tok" tabindex="0" role="button" data-act="deal:${d.id}" data-tip="${h(d.client)} · ${h(d.name)}|${d.status === 'won' ? '수주' : AX.STAGES[d.stage]} · ${eok(E.amtOf(d))}억${d.status === 'active' ? ` · 수주 전망 ${pct(E.winProb(S, d))}` : ''}${d.comp ? ` · 경쟁: ${AX.COMPETITORS[d.comp.id].short} ${d.comp.inf}` : ''}">
            ${acted[d.id] ? `<rect class="act" x="${tx - 2}" y="${ty - 2}" width="34" height="30" rx="3"/>` : ''}
            <rect class="f" x="${tx}" y="${ty}" width="30" height="26" rx="2" fill="${col}" ${d.status === 'won' ? 'opacity=".55"' : ''}/>
            ${d.status === 'active' ? `<rect x="${tx}" y="${ty + 22}" width="${(30 * Math.min(100, d.prog)) / 100}" height="4" fill="#06101c" opacity=".55"/>` : ''}
            <text class="g" x="${tx + 15}" y="${ty + 18}" ${gk === 'L' ? 'style="fill:#e7eef7"' : ''}>${gradeTxt(d)}</text>
            ${d.comp ? `<rect class="hd" x="${tx + 22}" y="${ty - 5}" width="9" height="9" transform="rotate(45 ${tx + 26.5} ${ty - 0.5})"/>` : ''}
            ${d.sponsorUntil >= S.week ? `<circle cx="${tx + 3}" cy="${ty - 1}" r="4" fill="var(--amber)" stroke="#06101c"/>` : ''}
            <text class="nm" x="${tx + 15}" y="${ty + 37}">${h(d.client.replace(/\s/g, '').slice(0, 3))}</text></g>`;
        });
        y += bh + 10;
      });
    });
    let sites = '';
    for (const sk in AX.SITES) { if (sk === 'etc') continue; const st = AX.SITES[sk], x = st.x + 190, n = (bySite[sk] || []).filter((d) => d.status === 'active').length; sites += `<circle class="site" cx="${x}" cy="${st.y}" r="${7 + Math.min(8, n)}"/><circle cx="${x}" cy="${st.y}" r="2.5" fill="var(--blue)"/><text class="lbl" x="${x}" y="${st.y - 13 - Math.min(8, n)}" text-anchor="middle">${st.name}</text>`; }
    const sem = AX.SEMINARS.find((s) => s.w >= S.week && !S.over), cps = Object.keys(AX.COMPETITORS).filter((k) => S.comps[k].active);
    const brief = ui.brief ? `<div class="brief"><div><h2>작전명령 — 2027년 신규 계약 56.0억 · 매출 38.0억 · 순매출 31.0억</h2>
      <ol><li><b>1주 진행</b>을 누르면 영업 에이전트 2명이 주간 계획을 세워 미션을 수행합니다. 결과는 오른쪽 <b>금주 작전</b>에 판정 확률과 함께 남습니다.</li>
      <li>가격 할인, 전사 지원 요청, 컨소시엄 역할처럼 센터장 판단이 필요한 사안은 <b>결재함</b>으로 올라옵니다. 기한(2주) 안에 처리하지 않으면 보수적인 안으로 자동 처리됩니다.</li>
      <li>계약이 계획월보다 늦어지면 2027년에 인식되는 매출이 줄어듭니다. 수주가 몰리면 수행 능력이 매출 인식을 막습니다.</li>
      <li>3대 목표를 모두 달성하면 에이전트가 <b>대보상</b>을 받습니다. 과정은 <b>모니터링</b>에서 확인합니다.</li></ol></div><button class="btn sm" data-act="hidebrief">닫기</button></div>` : '';
    return `<div class="mapwrap">${brief}
      <div class="map"><svg viewBox="0 0 960 720" role="img" aria-label="권역별 영업 안건 배치도">${g}
        <text class="cap" x="480" y="20" text-anchor="middle">THEATER OF OPERATIONS — 권역 개념도 (실제 지리 좌표 아님)</text>
        <path class="land" d="${LAND}"/><ellipse class="land" cx="628" cy="592" rx="17" ry="11"/>
        <path d="M412 150 Q520 300 598 478" fill="none" stroke="#338ced66" stroke-width="1.5" stroke-dasharray="6 5"/><text class="sub" x="520" y="330" transform="rotate(58 520 330)">본사 ↔ 경남 제조AX기술센터</text>
        ${boxes}${sites}</svg>
        <div class="legend"><span><i class="sw" style="background:var(--gA)"></i>A 계약 합의</span><span><i class="sw" style="background:var(--gB)"></i>B 재원 확인</span><span><i class="sw" style="background:var(--gC)"></i>C 과제 정의</span><span><i class="sw" style="background:var(--gD)"></i>D 진단</span><span><i class="sw" style="background:#3b4c63"></i>· 접점</span><span><i class="sw" style="background:var(--good);opacity:.55"></i>✓ 수주</span><span><i class="sw" style="background:var(--hostile);transform:rotate(45deg) scale(.75)"></i>경쟁 진입</span><span><i class="sw" style="background:var(--amber);border-radius:50%"></i>센터장 동행</span><span><i class="sw" style="border:1.5px solid var(--amber)"></i>이번 주 활동</span></div>
      </div>
      <div class="grid g3">
        <div class="card"><h3>다음 행사</h3>${sem ? `<b>${h(sem.name)}</b><div class="mut">${sem.w}주차 · ${AX.SITES[sem.site].name} · ${sem.cost}백만원 · ${S.flags['go_' + sem.k] === 1 ? '개최 승인' : S.flags['go_' + sem.k] === 0 ? '미개최' : '결재 전'}</div>` : '<span class="mut">남은 행사 없음</span>'}<div class="mut" style="margin-top:6px">기타 비용 집행 ${S.budgetUsed} / ${AX.BUDGET}백만원</div></div>
        <div class="card"><h3>식별된 경쟁 세력 <small>${cps.length} / ${Object.keys(AX.COMPETITORS).length}</small></h3><div class="row">${cps.map((k) => `<span class="chip h">${AX.COMPETITORS[k].short} · ${S.deals.filter((d) => d.status === 'active' && d.comp && d.comp.id === k).length}건</span>`).join('') || '<span class="mut">아직 없음</span>'}</div></div>
        <div class="card"><h3>작전 방침</h3><select class="sel" id="doctrine" aria-label="작전 방침">${Object.keys(G.DOCTRINE).map((k) => `<option value="${k}" ${S.opts.doctrine === k ? 'selected' : ''}>${G.DOCTRINE[k].name}</option>`).join('')}</select><div class="mut" style="margin-top:6px">${G.DOCTRINE[S.opts.doctrine].desc}</div></div>
      </div></div>`;
  }

  /* ---------- 파이프라인 ---------- */
  function dealCard(d) {
    const C = d.comp ? AX.COMPETITORS[d.comp.id] : null;
    return `<button class="dc s${d.stage}" data-act="deal:${d.id}"><b>${h(d.client)}</b><em>${h(d.name)}</em>
      <div class="row sp"><span class="num">${amtTxt(d)}</span><span class="mut">${d.status === 'won' ? `W${d.wonWeek} 수주` : `${d.due}월 · ${pct(E.winProb(S, d))}`}</span></div>
      ${d.status === 'active' ? `<div class="bar" style="margin-top:5px"><i style="width:${Math.min(100, d.prog)}%"></i></div>` : ''}
      <div class="row">${d.fund !== 'own' ? `<span class="chip ${d.fundState === 'won' ? 'g' : d.fundState === 'failed' ? 'h' : ''}">${h(fundTxt(d))}</span>` : ''}${C ? `<span class="chip h">${C.short} ${d.comp.inf}</span>` : ''}${d.hold ? '<span class="chip">보류</span>' : ''}${d.wait > S.week ? '<span class="chip">고객 검토</span>' : ''}${d.sponsorUntil >= S.week ? '<span class="chip a">센터장 동행</span>' : ''}</div></button>`;
  }
  function viewPipeline() {
    const cols = [0, 1, 2, 3, 4, 5].map((st) => { const ds = S.deals.filter((d) => (st === 5 ? d.status === 'won' : d.status === 'active' && d.stage === st)).sort((a, b) => E.amtOf(b) - E.amtOf(a)); return { st, ds, sum: ds.reduce((s, d) => s + E.amtOf(d), 0) }; });
    const out = S.deals.filter((d) => ['lost', 'dropped', 'dead'].includes(d.status));
    return `<div class="head"><div><h2>영업 파이프라인</h2><p>등급 상향 기준 — D→C 과제 정의(적용 업무와 에이전트 확정), C→B 재원 확인(예산 또는 지원사업 확보), B→A 계약 합의(범위·금액·일정). 금액 미정 건은 총예산·가격(안) 기준의 가정값으로 표시한다.</p></div><div class="row"><span class="pill">진행 ${E.active(S).length}건 ${eok(E.active(S).reduce((s, d) => s + E.amtOf(d), 0))}억</span><span class="pill ok">수주 ${S.agent.wins}건 ${eok(S.kpi.contract)}억</span></div></div>
      <div class="scroll"><div class="kan">${cols.map((c) => `<div class="col"><header><b>${c.st === 5 ? '수주' : `${AX.GRADES[c.st] === '-' ? '' : AX.GRADES[c.st] + ' · '}${AX.STAGES[c.st]}`}</b><small class="num">${c.ds.length}건 · ${eok(c.sum)}억</small></header><div>${c.ds.map(dealCard).join('') || '<small style="padding:6px">없음</small>'}</div></div>`).join('')}</div></div>
      <div class="card" style="margin-top:12px"><h3>실주 · 철수 · 종결 <small>${out.length}건</small></h3><div class="scroll"><table><thead><tr><th>고객</th><th>사업</th><th class="n">금액</th><th>결과</th><th>사유</th></tr></thead><tbody>${out.map((d) => `<tr><td><button class="btn sm ghost" data-act="deal:${d.id}">${h(d.client)}</button></td><td>${h(d.name)}</td><td class="n">${d.pot ? eok(E.amtOf(d)) + '억' : '-'}</td><td>${d.status === 'lost' ? '<span class="chip h">실주</span>' : d.status === 'dead' ? '<span class="chip">F등급</span>' : '<span class="chip">철수·보류</span>'}</td><td class="mut">${h(d.lostWhy || d.dead || (d.hist[d.hist.length - 1] || {}).t || '')}${d.lostWeek ? ` (W${d.lostWeek})` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  /* ---------- 목표·미션 ---------- */
  function msRow(ms, open) { return `<div class="ms"><i class="ck ${ms.done ? 'on' : open ? '' : 'off'}"></i><span>${h(ms.text)}</span><span class="rp">+${ms.rp} RP</span></div>`; }
  function actRow(a) {
    const A = AX.ACTIONS[a.type], g = a.gate;
    return `<div class="act"><span class="rep ${a.rep === 2 ? 'r2' : ''}" data-tip="${AX.REPS[a.rep].name}|${AX.REPS[a.rep].area}">${a.rep === 1 ? 'A' : 'B'}</span><div><p><b>${A.name}</b>${a.label ? ` — ${a.dealId ? `<button class="btn sm ghost" style="padding:0 4px" data-act="deal:${a.dealId}">${h(a.label)}</button>` : h(a.label)}` : ''}${a.cross ? ' <span class="chip">교차 지원</span>' : ''}</p><p class="res">${h(a.res || '')}${g ? `<span class="dice ${g.ok ? 'ok' : 'no'}">판정 ${pct(g.p)} → ${g.ok ? '통과' : '실패'}</span>` : ''}</p></div></div>`;
  }
  function viewMissions() {
    const st = E.stratStatus(S), M = S.month, P = S.cur, m = M ? M.m : 1, open = !S.over;
    const tasks = [['접점 확보', '인콜 · 세미나 · 협회', 'contact'], ['상담 · 진단', 'AI를 적용할 업무 하나를 함께 선정', 'diag'], ['과제 정의', '적용 업무와 에이전트 확정 (D→C)', 'define'], ['범위 · 재원 확정', '지원사업 연계, 계획서 공동 작성 (C→B)', 'apply', 'budget'], ['제안 · PoC 실증', '업무 하나로 실증, KPI로 검증 (B→A)', 'propose'], ['계약 협상', '범위 · 금액 · 일정 합의', 'close'], ['경쟁 대응', '약점에 맞는 대응 카드 사용', 'counter'], ['관계 유지', '심사·검토 대기 중 키맨 관리', 'rel'], ['세미나 운영', '연 6회 행사', 'seminar']];
    const tot = Object.values(S.stats.ap).reduce((a, b) => a + b, 0) || 1;
    return `<div class="head"><div><h2>목표와 미션</h2><p>에이전트는 월초에 월간 작전계획을, 매주 주간 계획을 세운다. 미션을 달성하면 보상 포인트(RP)를 받고, RP가 쌓이면 승급하며 역량이 오른다.</p></div></div>
      <div class="grid g3">
        <div class="card"><h3>연간 전략 미션 <small>${st.filter((s) => s.v >= s.goal).length} / ${st.length}</small></h3>${st.map((s) => `<div class="ms"><i class="ck ${s.v >= s.goal ? 'on' : ''}"></i><span><b>${s.name}</b><br><small>${s.desc}</small><div class="bar g" style="margin-top:4px"><i style="width:${Math.min(100, (s.v / s.goal) * 100)}%"></i></div><small class="num">${s.txt || `${s.v} / ${s.goal}`}${S.strat[s.k] ? ` · W${S.strat[s.k]} 달성` : ''}</small></span><span class="rp">+${s.rp} RP</span></div>`).join('')}</div>
        <div class="card"><h3>${m}월 작전계획 <small>${M ? `W${M.startWeek}~` : ''}</small></h3>${M ? `<div class="kv" style="margin-bottom:8px"><div><span>월 계약 목표</span><b>${eok(M.target.contract)}억</b></div><div><span>체결 가능</span><b>${M.target.closable.length}건</b></div><div><span>이달 계약</span><b>${eok(S.kpi.contract - M.start.contract)}억</b></div><div><span>사업계획 누계</span><b>${eok(M.planCum.contract)}억</b></div></div>${M.missions.map((x) => msRow(x, open && !S.reports.some((r) => r.m === m))).join('') || '<small>미션 없음</small>'}` : ''}</div>
        <div class="card"><h3>W${P ? P.w : 1} 주간 계획 <small>${P && P.result ? `미션 ${P.result.done}/${P.result.total}` : ''}</small></h3>${P ? `<div class="kv" style="margin-bottom:8px"><div><span>활동</span><b>${P.targets.actions}건</b></div><div><span>등급 상향 시도</span><b>${P.targets.upgrades}건</b></div><div><span>접점 목표</span><b>+${P.targets.contacts}</b></div></div>${P.missions.map((x) => msRow(x, false)).join('') || '<small>미션 없음</small>'}` : '<p class="mut">1주 진행을 누르면 첫 주간 계획이 수립된다.</p>'}</div>
      </div>
      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3>영업대표가 해야 할 일 <small>누적 활동 비중</small></h3><table><thead><tr><th>업무</th><th>내용</th><th class="n">투입</th></tr></thead><tbody>${tasks.map((t) => { const v = t.slice(2).reduce((s, k) => s + (S.stats.ap[k] || 0), 0); return `<tr><td><b>${t[0]}</b></td><td class="mut">${t[1]}</td><td class="n" style="width:110px"><div class="bar"><i style="width:${(v / tot) * 100}%"></i></div>${v}</td></tr>`; }).join('')}</tbody></table><p class="mut" style="margin:8px 0 0">영업대표 1명당 주간 여력 5. ALPHA는 방산제조·철강(아웃바운드), BRAVO는 자동차부품·인콜 담당이다.</p></div>
        <div class="card"><h3>W${P ? P.w : 1} 수행 내역</h3>${P ? P.actions.map(actRow).join('') + (P.dev ? `<div class="act"><span class="rep" style="border-color:var(--dim);color:var(--muted)">개</span><div><p><b>제품화</b> — ${AX.PRODUCTS[P.dev.k].name}</p><p class="res">남은 기술 여력 ${P.dev.ap} 투입 → 성숙도 +${P.dev.g}</p></div></div>` : '') : '<p class="mut">아직 수행 내역이 없다.</p>'}</div>
      </div>`;
  }

  /* ---------- 결재함 ---------- */
  function apCard(a, mini) {
    const left = a.deadline - S.week;
    return `<div class="ap ${mini ? 'mini' : ''}"><div class="row sp"><span class="chip a">${h(a.cat)}</span><span class="pill ${left <= 0 ? 'bad' : 'warn'}">기한 W${a.deadline}${left <= 0 ? ' · 이번 주' : ` · ${left}주 남음`}</span></div><h3 style="margin-top:6px">${h(a.title)}</h3>
      ${mini ? '' : `<p>${h(a.situation)}</p><ul>${a.basis.map((b) => `<li>${h(b)}</li>`).join('')}</ul>`}
      <div class="opts">${a.options.map((o) => `<button class="opt ${o.k === a.rec ? 'rec' : ''}" data-act="decide:${a.id}:${o.k}"><b>${h(o.label)}</b>${mini ? '' : `<small>${h(o.effect)}</small>`}</button>`).join('')}</div>
      ${mini ? `<button class="btn sm ghost" style="margin-top:6px" data-act="tab:approvals">근거 보기</button>` : a.dealId ? `<button class="btn sm ghost" style="margin-top:8px" data-act="deal:${a.dealId}">안건 상세</button>` : ''}</div>`;
  }
  function viewApprovals() {
    const p = pending(), done = S.approvals.filter((a) => a.status !== 'pending').slice().reverse(), fol = done.filter((a) => a.by === '센터장');
    return `<div class="head"><div><h2>결재함</h2><p>에이전트가 스스로 정할 수 없는 사안이다. 각 선택지의 효과와 에이전트 권고를 보고 결정한다. 기한을 넘기면 보수적인 안으로 자동 처리된다.</p></div><div class="row"><span class="pill warn">대기 ${p.length}</span><span class="pill">처리 ${done.length}</span><span class="pill">센터장 직접 ${fol.length}건 중 권고 채택 ${fol.filter((a) => a.followed).length}</span></div></div>
      <div class="grid">${p.map((a) => apCard(a)).join('') || '<div class="card mut">대기 중인 결재가 없다.</div>'}</div>
      <div class="card" style="margin-top:12px"><h3>결재 이력</h3><div class="scroll"><table><thead><tr><th>주차</th><th>구분</th><th>안건</th><th>결정</th><th>결재</th><th>권고</th></tr></thead><tbody>${done.map((a) => `<tr><td class="n">W${a.decidedWeek}</td><td>${h(a.cat)}</td><td>${h(a.title)}</td><td><b>${h((a.options.find((o) => o.k === a.choice) || {}).label)}</b></td><td>${a.by === '기한 경과' ? '<span class="chip h">기한 경과</span>' : h(a.by)}</td><td>${a.followed ? '<span class="chip g">채택</span>' : '<span class="chip a">불채택</span>'}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">이력 없음</td></tr>'}</tbody></table></div></div>`;
  }

  /* ---------- 경쟁 정보 ---------- */
  function viewIntel() {
    const cards = Object.keys(AX.COMPETITORS).map((k) => {
      const C = AX.COMPETITORS[k], st = S.comps[k], ds = S.deals.filter((d) => d.status === 'active' && d.comp && d.comp.id === k), lost = S.deals.filter((d) => d.status === 'lost' && d.comp && d.comp.id === k);
      return `<div class="card" style="${st.active ? 'border-color:#ea6a7055' : 'opacity:.6'}"><h3><span>${C.name}</span>${st.active ? `<span class="chip h">식별 W${st.since || 1}</span>` : `<span class="chip">미식별 · 예상 W${C.from}</span>`}</h3>
        <p class="mut" style="margin:0 0 8px">${C.desc}</p><div class="row sp"><small>전력</small><small class="num">${C.str}</small></div><div class="bar h"><i style="width:${C.str}%"></i></div>
        <h4 style="margin:10px 0 4px">약점에 맞는 대응 카드</h4><div class="row">${C.weak.map((w) => { const need = AX.CARDS[w].need, ok = !need || (need === 'partner' ? S.sup.partner : true); return `<span class="chip ${ok ? 'g' : ''}" data-tip="${h(AX.CARDS[w].name)}|${h(AX.CARDS[w].desc)}">${AX.CARDS[w].name}${ok ? '' : ' (결재 필요)'}</span>`; }).join('')}</div>
        <h4 style="margin:10px 0 4px">교전 중인 안건 ${ds.length} · 내준 안건 ${lost.length}</h4>${ds.map((d) => `<div class="row sp" style="margin:3px 0"><button class="btn sm ghost" data-act="deal:${d.id}">${h(d.client)}</button><span style="flex:1"><div class="bar h"><i style="width:${d.comp.inf}%"></i></div></span><small class="num">영향력 ${d.comp.inf}</small></div>`).join('') || '<small>없음</small>'}</div>`;
    });
    return `<div class="head"><div><h2>경쟁 정보</h2><p>영업 시트의 ‘주요 경쟁사’ 칸은 비어 있다. 아래 세력은 전략 시트가 언급한 유형(설비 AI · LG 연합 · 공공 범용)과 영업 시트의 실제 사례(상생형 주관기관)를 바탕으로 한 유형이며, 전력과 등장 시점은 가정이다. 방침은 정면 대결 회피, 폐쇄망 자체 LLM · 방산 규격 · 온톨로지로 차별화.</p></div><span class="pill">경쟁 대응 ${S.stats.counters}회</span></div>
      <div class="grid g3">${cards.join('')}</div>
      <div class="card" style="margin-top:12px"><h3>핵심 기술 3종과 에이전트 성숙도</h3><div class="grid g2"><div>${AX.TECH.map((t) => `<p style="margin:0 0 8px"><b>${t.name}</b><br><span class="mut">${t.desc}</span></p>`).join('')}</div><div>${Object.keys(AX.PRODUCTS).map((k) => `<div class="row sp" style="margin:4px 0"><span style="width:44%">${AX.PRODUCTS[k].name}${S.flags['ref_' + k] ? ' <span class="chip g">레퍼런스</span>' : ''}</span><span style="flex:1"><div class="bar ${S.mat[k] >= 70 ? 'g' : 'a'}" data-tip="${AX.PRODUCTS[k].name}|${AX.PRODUCTS[k].ref}"><i style="width:${S.mat[k]}%"></i></div></span><small class="num" style="width:26px;text-align:right">${Math.round(S.mat[k])}</small></div>`).join('')}<small>성숙도는 구축 사례 보유 여부를 기준으로 둔 가정값이다. 수주와 제품화 투입으로 오른다.</small></div></div></div>`;
  }

  /* ---------- 모니터링 ---------- */
  function chart(k) {
    const W = 380, H = 200, L = 30, R = 50, Tp = 12, B = 22, f = E.forecast(S), hist = S.hist, last = hist.length ? hist[hist.length - 1] : null;
    const key = { contract: 'c', revenue: 'r', net: 'n' }[k], cur = S.kpi[k], fv = f[k];
    let cum = 0; const plan = [[0, 0]]; for (let m = 1; m <= 12; m++) { const ws = E.weeksInMonth(m); cum += AX.PLAN_M[k][m - 1]; plan.push([ws[ws.length - 1], cum]); }
    const max = Math.max(T[k], cur, fv, cum) * 1.12, x = (w) => L + (w / 52) * (W - L - R), y = (v) => H - B - (v / max) * (H - Tp - B);
    const step = max > 6000 ? 2000 : 1000; let grid = '';
    for (let v = 0; v <= max; v += step) grid += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 5}" y="${y(v) + 3}" text-anchor="end">${v / 100}</text>`;
    [1, 4, 7, 10].forEach((m) => { const w0 = E.weeksInMonth(m)[0] - 1; grid += `<text x="${x(w0)}" y="${H - 6}">${m}월</text>`; });
    const pts = [[0, 0]].concat(hist.map((p) => [p.w, p[key]])), path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' ');
    const lw = last ? last.w : 0;
    return `<div class="card chart"><h3>${AX.KPI_LABEL[k]} 누계 <small>억원</small></h3><svg viewBox="0 0 ${W} ${H}" data-chart="${k}" role="img" aria-label="${AX.KPI_LABEL[k]} 누계 실적 ${eok(cur)}억, 목표 ${eok(T[k])}억">${grid}
      <line class="tg" x1="${L}" x2="${W - R}" y1="${y(T[k])}" y2="${y(T[k])}"/><text class="dl" x="${W - R + 4}" y="${y(T[k]) + 4}">목표 ${eok(T[k])}</text>
      <path class="pl" d="${plan.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' ')}"/>
      <path class="aa" d="${path} L${x(lw)} ${y(0)} L${x(0)} ${y(0)}Z"/><path class="ac" d="${path}"/>
      ${S.over ? '' : `<path class="fc" d="M${x(lw)} ${y(cur)} L${x(52)} ${y(fv)}"/><circle class="dotf" cx="${x(52)}" cy="${y(fv)}" r="4"/><text class="dl" x="${W - R + 6}" y="${y(fv) + (Math.abs(y(fv) - y(T[k])) < 12 ? (fv < T[k] ? 16 : -8) : 4)}">전망 ${eok(fv)}</text>`}
      <circle class="dot" cx="${x(lw)}" cy="${y(cur)}" r="4"/><text class="dl" x="${Math.min(x(lw) + 6, W - R - 30)}" y="${y(cur) - 7}">${eok(cur)}</text>
      <line class="xh" y1="${Tp}" y2="${H - B}" x1="-9" x2="-9"/><rect class="hit" x="${L}" y="${Tp}" width="${W - L - R}" height="${H - Tp - B}" fill="transparent"/></svg>
      <div class="lg"><span><i></i>실적</span><span><i class="p"></i>사업계획 누계</span><span><i class="f"></i>확률 적용 연말 전망</span><span><i class="t"></i>목표</span></div></div>`;
  }
  function lanes() {
    const W = 860, L = 76, x = (w) => L + ((w - 0.5) / 52) * (W - L - 8), rows = [['win', '수주'], ['loss', '실주'], ['gate', '등급 상향'], ['gov', '지원사업'], ['comp', '경쟁'], ['appr', '결재'], ['event', '사건']], H = 26 + rows.length * 24;
    let g = ''; for (let m = 1; m <= 12; m++) { const w0 = E.weeksInMonth(m)[0]; g += `<line class="ln" x1="${x(w0 - 0.5)}" x2="${x(w0 - 0.5)}" y1="16" y2="${H}"/><text x="${x(w0 - 0.5) + 3}" y="12">${m}월</text>`; }
    rows.forEach(([c, n], i) => {
      const yy = 30 + i * 24; g += `<text x="0" y="${yy + 4}">${n}</text><line class="ln" x1="${L}" x2="${W - 8}" y1="${yy}" y2="${yy}"/>`;
      const seenW = {};
      S.log.filter((l) => l.cat === c && !/^결재 상신/.test(l.text) && !(c === 'win' && /유상 PoC|이월 매출/.test(l.text))).forEach((l) => {
        const k = l.w; seenW[k] = (seenW[k] || 0) + 1; const xx = x(l.w), y2 = yy - (seenW[k] - 1) * 3, tip = `W${l.w}|${h(l.text)}`;
        if (c === 'win') { const d = S.deals.find((z) => z.id === l.dealId), r = d ? 3 + Math.sqrt(d.amt || 100) / 6 : 4; g += `<circle cx="${xx}" cy="${yy}" r="${r.toFixed(1)}" fill="var(--good)" fill-opacity=".8" stroke="#06101c" data-tip="${tip}"/>`; }
        else if (c === 'loss') g += `<path d="M${xx - 4} ${y2 - 4} l8 8 m0 -8 l-8 8" stroke="var(--hostile)" stroke-width="2" data-tip="${tip}"/><rect class="ev" x="${xx - 5}" y="${y2 - 5}" width="10" height="10" fill="transparent" data-tip="${tip}"/>`;
        else if (c === 'gate') g += `<rect class="ev" x="${xx - 1.5}" y="${y2 - 6}" width="3" height="12" fill="var(--blue)" data-tip="${tip}"/>`;
        else if (c === 'gov') g += `<rect class="ev" x="${xx - 4}" y="${y2 - 4}" width="8" height="8" fill="${/선정/.test(l.text) ? 'var(--blue)' : 'none'}" stroke="${/탈락/.test(l.text) ? 'var(--hostile)' : 'var(--blue)'}" stroke-width="1.5" data-tip="${tip}"/>`;
        else if (c === 'comp') g += `<path d="M${xx} ${y2 - 5} l5 9 h-10z" fill="${/격퇴/.test(l.text) ? 'none' : 'var(--hostile)'}" stroke="var(--hostile)" data-tip="${tip}"/>`;
        else if (c === 'appr') g += `<rect class="ev" x="${xx - 4}" y="${y2 - 4}" width="8" height="8" transform="rotate(45 ${xx} ${y2})" fill="${/기한 경과/.test(l.text) ? 'none' : 'var(--amber)'}" stroke="var(--amber)" data-tip="${tip}"/>`;
        else g += `<circle cx="${xx}" cy="${y2}" r="3" fill="#8fa1b8" data-tip="${tip}"/>`;
      });
    });
    return `<svg class="lanes" viewBox="0 0 ${W} ${H}" style="min-width:680px;width:100%" role="img" aria-label="주차별 주요 사건">${g}</svg>`;
  }
  function viewMonitor() {
    const wins = S.deals.filter((d) => d.status === 'won').sort((a, b) => a.wonWeek - b.wonWeek); let cum = 0;
    const stages = [1, 2, 3, 4].map((s) => { const ds = E.active(S).filter((d) => d.stage === s); return { s, n: ds.length, a: ds.reduce((x, d) => x + E.amtOf(d), 0) }; }), mx = Math.max(1, ...stages.map((s) => s.a));
    const rep = S.reports.slice().reverse(), f = E.forecast(S);
    const gap = T.net - f.net;
    let cc = 0, cr = 0, cn = 0; const mrows = AX.PLAN_M.contract.map((_, i) => { cc += AX.PLAN_M.contract[i]; cr += AX.PLAN_M.revenue[i]; cn += AX.PLAN_M.net[i]; const r = S.reports.find((z) => z.m === i + 1); return `<tr><td>${i + 1}월</td><td class="n">${eok(cc)}</td><td class="n">${r ? eok(r.kpi.contract) : '-'}</td><td class="n">${eok(cr)}</td><td class="n">${r ? eok(r.kpi.revenue) : '-'}</td><td class="n">${eok(cn)}</td><td class="n">${r ? eok(r.kpi.net) : '-'}</td></tr>`; }).join('');
    return `<div class="head"><div><h2>센터장 모니터링</h2><p>목표에 이르는 과정을 수치·사건·의사결정으로 되짚는다. ${S.over ? '작전이 종료됐다.' : gap > 0 ? `현재 확률 적용 순매출 전망은 목표보다 ${eok(gap)}억 낮다.` : `현재 확률 적용 순매출 전망은 목표를 ${eok(-gap)}억 웃돈다.`}</p></div>${S.over ? '<button class="btn warn" data-act="final">연말 결산 보기</button>' : ''}</div>
      <div class="grid g3">${chart('contract')}${chart('revenue')}${chart('net')}</div>
      <details class="rep-m" style="margin-top:8px"><summary>월별 누계 표 (사업계획 대 실적, 억원)</summary><div class="scroll"><table><thead><tr><th>월</th><th class="n">계약 계획</th><th class="n">계약 실적</th><th class="n">매출 계획</th><th class="n">매출 실적</th><th class="n">순매출 계획</th><th class="n">순매출 실적</th></tr></thead><tbody>${mrows}</tbody></table></div></details>
      <div class="card" style="margin-top:12px"><h3>작전 경과 <small>표식에 마우스를 올리면 내용이 보인다</small></h3><div class="scroll">${lanes()}</div></div>
      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3>목표 달성 경로 — 수주 내역</h3><div class="scroll"><table><thead><tr><th>주차</th><th>고객</th><th class="n">계약</th><th class="n">누계</th><th>재원</th><th>비고</th></tr></thead><tbody>${wins.map((d) => { cum += d.amt; return `<tr><td class="n">W${d.wonWeek}</td><td><button class="btn sm ghost" data-act="deal:${d.id}">${h(d.client)}</button></td><td class="n">${eok(d.amt)}</td><td class="n">${eok(cum)}</td><td class="mut">${d.fund === 'own' ? '자체' : AX.PROGRAMS[d.fund].name}</td><td class="mut">${[d.isNew ? '신규 발굴' : '', d.disc ? `할인 ${d.disc * 100}%` : '', d.tf < 1 ? `매출 반영 ${pct(d.tf)}` : '', d.poc === 'paid' ? '유상 PoC' : ''].filter(Boolean).join(' · ')}</td></tr>`; }).join('') || '<tr><td colspan="6" class="mut">아직 수주가 없다.</td></tr>'}</tbody></table></div></div>
        <div class="card"><h3>등급별 잔여 파이프라인</h3>${stages.map((s) => `<div class="row sp" style="margin:6px 0"><span class="gr ${AX.GRADES[s.s]}">${AX.GRADES[s.s]}</span><span style="width:74px">${AX.STAGES[s.s]}</span><span style="flex:1"><div class="bar" style="height:10px"><i style="width:${(s.a / mx) * 100}%"></i></div></span><small class="num" style="width:96px;text-align:right">${s.n}건 · ${eok(s.a)}억</small></div>`).join('')}
          <h4 style="margin:12px 0 6px">판정 통계</h4><div class="kv"><div><span>단계 통과</span><b>${S.stats.gates.ok}</b></div><div><span>단계 실패</span><b>${S.stats.gates.fail}</b></div><div><span>지원사업 선정</span><b>${S.log.filter((l) => /^지원사업 선정/.test(l.text)).length}</b></div><div><span>지원사업 탈락</span><b>${S.log.filter((l) => /^지원사업 탈락/.test(l.text)).length}</b></div><div><span>경쟁 격퇴</span><b>${S.log.filter((l) => /^경쟁 격퇴/.test(l.text)).length}</b></div><div><span>매출 인식률</span><b>${pct(S.capRatio)}</b></div></div></div>
      </div>
      <div class="card" style="margin-top:12px"><h3>월간 결산 보고 <small>${rep.length}건</small></h3>${rep.map((r, i) => `<details class="rep-m" ${i === 0 ? 'open' : ''}><summary><b>${r.m}월</b><span class="num">계약 +${eok(r.delta.contract)} · 매출 +${eok(r.delta.revenue)} · 순매출 +${eok(r.delta.net)}억</span><span class="pill ${r.done === r.missions.length ? 'ok' : ''}">미션 ${r.done}/${r.missions.length}</span><span class="pill ${r.kpi.net >= r.planCum.net ? 'ok' : 'warn'}">순매출 누계 ${eok(r.kpi.net)} / 계획 ${eok(r.planCum.net)}</span></summary><div>
          <p>${r.notes.map(h).join(' ')}</p><div class="grid g3"><div><h4>미션</h4>${r.missions.map((x) => msRow(x, false)).join('')}</div><div><h4>수주 · 실주</h4>${r.wins.map((w) => `<div><span class="chip g">수주</span> ${h(w.client)} ${eok(w.amt)}억</div>`).join('')}${r.losses.map((w) => `<div><span class="chip h">실주</span> ${h(w.client)} — <span class="mut">${h(w.why)}</span></div>`).join('') || (r.wins.length ? '' : '<small>없음</small>')}</div><div><h4>센터장 결재</h4>${r.decisions.map((d) => `<div style="margin-bottom:4px">${h(d.title)} → <b>${h(d.choice)}</b> <small>(${h(d.by)})</small></div>`).join('') || '<small>없음</small>'}</div></div></div></details>`).join('') || '<p class="mut">첫 월말 결산 뒤에 보고가 쌓인다.</p>'}</div>
      <div class="card" style="margin-top:12px"><h3>작전 일지 <small>전체 ${S.log.length}건</small></h3><div class="log" style="max-height:320px;overflow:auto">${S.log.slice().reverse().map(logRow).join('')}</div></div>`;
  }
  const logRow = (l) => `<span class="w">W${l.w}</span><span class="t c-${l.cat}">${h(l.text)}</span>`;

  /* ---------- 보상 ---------- */
  function viewRewards() {
    const A = S.agent, hof = store.get(HOF) || [], led = A.ledger.slice(-40).reverse();
    const rules = [['S', '3대 목표 달성 + 전략 미션 5개 이상', '특별 성과급 3,000만원 + 순매출 초과분의 2% · 특진 · 2028 영업 총괄 지명 · 포상휴가 10일 · 다음 시즌 전 역량 +1'], ['A', '3대 목표 달성', '특별 성과급 3,000만원 + 순매출 초과분의 2% · 특진 · 명예의 전당 · 다음 시즌 전 역량 +1'], ['B', '목표 2개 달성', '성과급 800만원 · 우수 영업 표창'], ['C', '평균 달성률 70% 이상', '격려금 200만원'], ['D', '그 밖', '보상 없음']];
    return `<div class="head"><div><h2>영업 에이전트 보상</h2><p>미션·수주·등급 상향마다 RP를 받는다. 연말에 3대 목표를 모두 달성하면 대보상이 주어진다. 보상 규정은 게임 설정값이며 회사의 실제 규정이 아니다.</p></div></div>
      <div class="grid g2"><div class="card"><div class="lv"><span class="n">Lv.${A.level + 1}</span><div><h2>${AX.LEVELS[A.level][1]}</h2><div class="mut num">${A.rp.toLocaleString()} RP · 수주 ${A.wins}건 · 유상 PoC ${A.pocPaid}건</div></div></div>
          <h4 style="margin:14px 0 6px">역량</h4>${Object.keys(A.skills).map((k) => `<div class="row sp" style="margin:5px 0"><span style="width:70px">${E.SKILL_NAME[k]}</span><span class="skill">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < A.skills[k] ? 'on' : ''}"></i>`).join('')}</span><small style="flex:1;text-align:right">${{ rel: '관계 구축 · 경쟁 대응 효과', prop: '과제 정의 · 제안 진척', nego: '계약 체결 확률', gov: '지원사업 선정 확률' }[k]}</small></div>`).join('')}
          <h4 style="margin:14px 0 6px">승급 단계</h4><div class="row">${AX.LEVELS.map((l, i) => `<span class="chip ${i <= A.level ? 'a' : ''}">${l[1]} ${l[0].toLocaleString()}</span>`).join('')}</div></div>
        <div class="card"><h3>연말 보상 규정 <span class="assume">게임 설정</span></h3><table><thead><tr><th>평가</th><th>조건</th><th>보상</th></tr></thead><tbody>${rules.map((r) => `<tr><td><b class="num" style="font-size:18px;color:var(--amber)">${r[0]}</b></td><td>${r[1]}</td><td class="mut">${r[2]}</td></tr>`).join('')}</tbody></table>${S.final ? `<p style="margin:10px 0 0"><span class="pill warn">이번 작전 ${S.final.rank}등급</span> ${h(S.final.reward.title)}</p>` : ''}</div></div>
      <div class="grid g2" style="margin-top:12px"><div class="card"><h3>최근 보상 내역</h3><table><tbody>${led.map((l) => `<tr><td class="n" style="width:40px">W${l.w}</td><td>${h(l.why)}</td><td class="n rp">+${l.pts}</td></tr>`).join('') || '<tr><td class="mut">아직 없음</td></tr>'}</tbody></table></div>
        <div class="card"><h3>명예의 전당 <small>이 브라우저에 저장</small></h3><table><thead><tr><th>평가</th><th class="n">계약</th><th class="n">매출</th><th class="n">순매출</th><th>조건</th></tr></thead><tbody>${hof.map((r) => `<tr><td><b class="num" style="color:var(--amber)">${r.rank}</b></td><td class="n">${eok(r.c)}</td><td class="n">${eok(r.r)}</td><td class="n">${eok(r.n)}</td><td class="mut">${h(r.scen)} · 시드 ${r.seed}${r.deleg ? ' · 전결 위임' : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="mut">완료한 작전이 없다.</td></tr>'}</tbody></table></div></div>`;
  }

  /* ---------- 레일 ---------- */
  function renderRail() {
    const P = S.cur, p = pending();
    $('rail').innerHTML = `<section><h3><span>결재 대기</span><small>${p.length}건</small></h3><div class="grid" style="gap:8px">${p.slice(0, 3).map((a) => apCard(a, true)).join('') || '<small>대기 중인 결재가 없다.</small>'}${p.length > 3 ? `<button class="btn sm" data-act="tab:approvals">나머지 ${p.length - 3}건 보기</button>` : ''}</div></section>
      <section><h3><span>${P ? `W${P.w} 금주 작전` : '금주 작전'}</span><small>${P && P.result ? `미션 ${P.result.done}/${P.result.total} · 접점 +${P.result.dContacts}` : ''}</small></h3>${P ? P.actions.map(actRow).join('') : '<small>1주 진행을 누르면 에이전트가 주간 계획을 세워 수행한다.</small>'}</section>
      <section style="flex:1;border-bottom:0"><h3><span>작전 일지</span><button class="btn sm ghost" data-act="tab:monitor">전체</button></h3><div class="log">${S.log.slice(-14).reverse().map(logRow).join('')}</div></section>`;
  }

  /* ---------- 안건 상세 ---------- */
  function renderDrawer() {
    const el = $('drawer'), d = ui.sel && S.deals.find((x) => x.id === ui.sel); if (!d) { el.hidden = true; return; }
    const C = d.comp ? AX.COMPETITORS[d.comp.id] : null, act = d.status === 'active', na = act ? E.nextAction(S, d) : null, fit = E.fitOf(S, d), gk = grade(d);
    el.hidden = false;
    el.innerHTML = `<button class="btn sm ghost x" data-act="close">닫기</button>
      <div class="row"><span class="gr ${gk}">${gradeTxt(d)}</span><h2>${h(d.client)}</h2><span class="chip">${AX.DOMAINS[d.dom].name}</span><span class="chip">${d.grp}그룹</span></div>
      <p style="margin:6px 0 0">${h(d.name)}</p><p class="mut" style="margin:2px 0 0">${AX.PRODUCTS[d.prod].name} · ${AX.SITES[d.site].name} · ${AX.REPS[d.owner].name} · ${h(d.chan)}</p>
      <div class="track">${AX.STAGES.map((s, i) => `<div class="${d.status === 'won' || i < d.stage ? 'on' : i === d.stage && act ? 'cur' : ''}">${s}</div>`).join('')}</div>
      <div class="kv"><div><span>금액</span><b>${amtTxt(d)}</b></div><div><span>계약 예정</span><b>${d.status === 'won' ? `W${d.wonWeek} 체결` : d.due + '월'}</b></div><div><span>수주 전망</span><b>${pct(E.winProb(S, d))}</b></div>
        <div><span>고객 관계</span><b>${d.rel}</b><div class="bar"><i style="width:${d.rel}%"></i></div></div><div><span>제품 적합도</span><b>${Math.round(fit)}</b><div class="bar a"><i style="width:${fit}%"></i></div></div><div><span>단계 진척</span><b>${act ? Math.min(100, d.prog) + '%' : '-'}</b><div class="bar"><i style="width:${Math.min(100, d.prog)}%"></i></div></div>
        ${act ? `<div><span>다음 단계 통과 확률</span><b>${pct(E.gateP(S, d))}</b></div>` : ''}${d.status === 'won' ? `<div><span>2027 잔여 매출</span><b>${eok(d.remRev)}억</b></div><div><span>2027 매출 반영</span><b>${pct(d.tf)}</b></div>` : ''}</div>
      <h4 style="margin:14px 0 4px">재원</h4><p style="margin:0">${h(fundTxt(d))}${d.role ? ` · 컨소시엄 ${d.role}` : ''}</p>
      ${act ? `<h4 style="margin:14px 0 4px">다음 행동</h4><p style="margin:0"><b>${AX.ACTIONS[na].name}</b>${d.wait > S.week ? ` — 고객 내부 검토 중(W${d.wait}까지)` : ''}${d.needSponsor && d.sponsorUntil < S.week && d.stage >= 3 ? ' — 대표이사 설득이 필요해 센터장 동행 없이는 통과 확률이 낮다' : ''}</p>` : ''}
      ${C ? `<h4 style="margin:14px 0 4px">경쟁</h4><div class="row sp"><b style="color:var(--hostile)">${C.name}</b><small class="num">영향력 ${d.comp.inf}</small></div><div class="bar h"><i style="width:${d.comp.inf}%"></i></div><p class="mut" style="margin:6px 0 4px">${C.desc}</p><div class="row">${C.weak.map((w) => `<span class="chip g" data-tip="${h(AX.CARDS[w].name)}|${h(AX.CARDS[w].desc)}">${AX.CARDS[w].name}</span>`).join('')}</div>` : ''}
      <h4 style="margin:14px 0 4px">영업 시트 메모</h4><p class="mut" style="margin:0">${h(d.issue)}${d.est ? ' <span class="assume">금액은 가정값</span>' : ''}</p>
      <h4 style="margin:14px 0 4px">경과</h4><ul class="hist">${d.hist.slice().reverse().map((x) => `<li><span>W${x.w}</span>${h(x.t)}</li>`).join('') || '<li><span></span><span class="mut">아직 활동 없음</span></li>'}</ul>`;
  }

  /* ---------- 모달 ---------- */
  function modalNew() {
    $('modal').hidden = false;
    $('modal').innerHTML = `<div><button class="btn sm ghost x" data-act="mclose">닫기</button><h2>새 작전 시작</h2><p class="mut">같은 시드와 같은 결재를 선택하면 같은 결과가 재현된다.</p>
      <div class="grid g3" style="margin:14px 0"><label>시드<input type="number" id="ng-seed" value="${Math.floor(Math.random() * 90000) + 10000}"></label>
      <label>시나리오<select id="ng-scen"><option value="down">하방 (경쟁 강함)</option><option value="base" selected>기준</option><option value="up">상방</option></select></label>
      <label>작전 방침<select id="ng-doc">${Object.keys(G.DOCTRINE).map((k) => `<option value="${k}">${G.DOCTRINE[k].name}</option>`).join('')}</select></label></div>
      <div class="row"><button class="btn pri" data-act="start">작전 개시</button><span class="mut">현재 진행 중인 작전은 사라진다.</span></div></div>`;
  }
  function modalFinal() {
    const F = S.final, k = S.kpi, st = E.stratStatus(S), big = F.n === 3;
    $('modal').hidden = false;
    $('modal').innerHTML = `<div class="fin"><button class="btn sm ghost x" data-act="mclose">닫기</button>
      ${big ? '<div class="medal"><svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3l5 11 12 1.5-9 8.2 2.5 11.8L20 29.5 9.5 35.5 12 23.7l-9-8.2L15 14z" fill="#f0b03a"/></svg></div>' : ''}
      <div class="rank">${F.rank}</div><h2>${h(F.reward.title)}</h2>
      <p class="mut">2027년 작전 종료 — 3대 목표 중 ${F.n}개 달성, 전략 미션 ${F.sdone}/${st.length}</p>
      <div class="res">${['contract', 'revenue', 'net'].map((x) => `<div style="border-color:${F.hit[x] ? 'var(--good)' : 'var(--line)'}"><small>${AX.KPI_LABEL[x]}</small><b>${eok(k[x])}억</b><span class="pill ${F.hit[x] ? 'ok' : 'bad'}">${F.hit[x] ? '달성' : '미달'} · 목표 ${eok(T[x])}억</span></div>`).join('')}</div>
      <h3 style="margin-top:14px">영업 에이전트 보상 <span class="assume">게임 설정</span></h3><ul>${F.reward.items.map((i) => `<li>${h(i)}</li>`).join('')}${F.over > 0 ? `<li>순매출 초과분 가산 ${F.over.toLocaleString()}만원</li>` : ''}<li>보상 포인트 +${F.reward.bonusRp.toLocaleString()} RP → 최종 ${S.agent.rp.toLocaleString()} RP (Lv.${S.agent.level + 1} ${AX.LEVELS[S.agent.level][1]})</li></ul>
      <div class="row" style="justify-content:center;margin-top:14px"><button class="btn pri" data-act="tab:monitor">달성 과정 보기</button><button class="btn" data-act="new">새 작전</button></div></div>`;
    if (big) confetti();
  }
  function confetti() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = $('confetti'), ctx = c.getContext('2d'); c.hidden = false; c.width = innerWidth; c.height = innerHeight;
    const cols = ['#f0b03a', '#338ced', '#2fbf71', '#e7eef7'], ps = Array.from({ length: 160 }, () => ({ x: Math.random() * c.width, y: -Math.random() * c.height, v: 2 + Math.random() * 4, s: 4 + Math.random() * 6, r: Math.random() * 6, c: cols[Math.floor(Math.random() * 4)] }));
    let t = 0; (function tick() { ctx.clearRect(0, 0, c.width, c.height); ps.forEach((p) => { p.y += p.v; p.r += 0.1; ctx.save(); ctx.translate(p.x + Math.sin(p.r) * 12, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }); if (++t < 260) requestAnimationFrame(tick); else c.hidden = true; })();
  }

  /* ---------- 진행 ---------- */
  function toast(cat, text) { const t = document.createElement('div'); t.className = 'toast ' + cat; t.textContent = text; $('toasts').appendChild(t); while ($('toasts').children.length > 4) $('toasts').firstChild.remove(); setTimeout(() => t.remove(), 3800); }
  function flushToasts() { S.log.slice(ui.logSeen).forEach((l) => { if (['win', 'loss', 'reward'].includes(l.cat) || (l.cat === 'comp' && /식별|격퇴/.test(l.text)) || (l.cat === 'gov' && /선정|탈락/.test(l.text)) || (l.cat === 'appr' && /상신/.test(l.text) && !S.opts.delegate)) toast(l.cat, `W${l.w} ${l.text}`); }); ui.logSeen = S.log.length; }
  function stopAuto() { ui.auto = false; clearTimeout(ui.timer); }
  function doStep() {
    if (S.over) return;
    E.step(S); flushToasts(); save();
    if (S.over) { stopAuto(); const hof = store.get(HOF) || []; hof.unshift({ rank: S.final.rank, c: S.kpi.contract, r: S.kpi.revenue, n: S.kpi.net, seed: S.seed, scen: E.SCEN[S.opts.scenario].name, deleg: S.opts.delegate }); store.set(HOF, hof.slice(0, 12)); render(); modalFinal(); return; }
    render();
  }
  function loop() {
    if (!ui.auto || S.over) return;
    if (S.opts.pauseOnApproval && !S.opts.delegate && pending().length) { stopAuto(); toast('appr', '결재 대기 — 자동 진행을 멈췄다. 결재 후 다시 진행한다.'); render(); return; }
    doStep(); ui.timer = setTimeout(loop, ui.speed);
  }
  function render() {
    renderTop(); renderKpis(); renderTabs();
    const v = $('view'), keep = v.scrollTop;
    v.innerHTML = { map: viewMap, pipeline: viewPipeline, missions: viewMissions, approvals: viewApprovals, intel: viewIntel, monitor: viewMonitor, rewards: viewRewards }[ui.tab]();
    v.scrollTop = keep; renderRail(); renderDrawer();
  }
  function setTab(t) { ui.tab = t; try { history.replaceState(null, '', '#' + t); } catch (e) { location.hash = t; } $('view').scrollTop = 0; $('modal').hidden = true; render(); }
  function start(st) {
    S = st; ui.logSeen = S.log.length; ui.sel = null; stopAuto(); $('modal').hidden = true; render();
    if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => ({ S, brief: ui.brief }));
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) { if (!e.target.closest('#drawer') && !$('drawer').hidden) { ui.sel = null; renderDrawer(); } return; }
    const [a, x, y] = el.dataset.act.split(':');
    if (a === 'step') { stopAuto(); doStep(); }
    else if (a === 'auto') { if (ui.auto) { stopAuto(); render(); } else { ui.auto = true; render(); loop(); } }
    else if (a === 'tab') setTab(x);
    else if (a === 'deal') { ui.sel = x; renderDrawer(); }
    else if (a === 'close') { ui.sel = null; renderDrawer(); }
    else if (a === 'decide') { E.decide(S, +x, y, '센터장'); flushToasts(); save(); render(); }
    else if (a === 'hidebrief') { ui.brief = false; save(); render(); }
    else if (a === 'new') { stopAuto(); modalNew(); }
    else if (a === 'mclose') { $('modal').hidden = true; }
    else if (a === 'final') modalFinal();
    else if (a === 'start') { const carry = store.get(HOF) || []; const st = E.newGame(+$('ng-seed').value || 1, { scenario: $('ng-scen').value, doctrine: $('ng-doc').value, delegate: S.opts.delegate }); if (carry[0] && (carry[0].rank === 'S' || carry[0].rank === 'A')) { for (const k in st.agent.skills) st.agent.skills[k] = 1; E.addLog(st, 'reward', '지난 시즌 대보상 승계 — 전 역량 +1로 시작'); } ui.brief = true; start(st); save(); }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'speed') ui.speed = +t.value;
    else if (t.id === 'delegate') { S.opts.delegate = t.checked; if (t.checked) pending().forEach((a) => E.decide(S, a.id, a.rec, '전결 위임')); save(); render(); }
    else if (t.id === 'doctrine') { S.opts.doctrine = t.value; E.addLog(S, 'plan', `센터장 지침 — 작전 방침을 ‘${G.DOCTRINE[t.value].name}’(으)로 변경`); save(); render(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $('modal').hidden = true; ui.sel = null; renderDrawer(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.tok')) { e.preventDefault(); ui.sel = e.target.dataset.act.split(':')[1]; renderDrawer(); }
  });
  // 툴팁 · 차트 십자선
  const tip = $('tip');
  function showTip(html, x, y) { tip.innerHTML = html; tip.hidden = false; const r = tip.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x + 14)) + 'px'; tip.style.top = Math.max(8, Math.min(innerHeight - r.height - 8, y + 14)) + 'px'; }
  document.addEventListener('mousemove', (e) => {
    const hit = e.target.closest && e.target.closest('rect.hit');
    if (hit) {
      const svg = hit.ownerSVGElement, k = svg.dataset.chart, r = hit.getBoundingClientRect(), w = Math.max(1, Math.min(52, Math.round(((e.clientX - r.left) / r.width) * 52)));
      const key = { contract: 'c', revenue: 'r', net: 'n' }[k], p = S.hist.find((z) => z.w === w), m = E.monthOf(w), ws = E.weeksInMonth(m), pc = AX.PLAN_M[k].slice(0, w === ws[ws.length - 1] ? m : m - 1).reduce((a, b) => a + b, 0);
      const xh = svg.querySelector('.xh'), vb = svg.viewBox.baseVal, xx = 30 + (w / 52) * (vb.width - 80); xh.setAttribute('x1', xx); xh.setAttribute('x2', xx);
      showTip(`<b>W${w} · ${E.weekLabel(w)}</b><span>실적 ${p ? eok(p[key]) + '억' : '-'}</span><span>사업계획 누계 ${eok(pc)}억</span>${p ? `<span>당시 연말 전망 ${eok(p['f' + key])}억</span>` : ''}`, e.clientX, e.clientY); return;
    }
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el) { const [a, b] = el.dataset.tip.split('|'); showTip(`<b>${h(a)}</b>${b ? `<span>${h(b)}</span>` : ''}`, e.clientX, e.clientY); } else tip.hidden = true;
  });
  window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS.some((x) => x[0] === t) && t !== ui.tab) { ui.tab = t; render(); } });

  function boot(d) {
    const hsh = location.hash.slice(1); if (TABS.some((x) => x[0] === hsh)) ui.tab = hsh;
    const sv = (d && d.S && d.S.v === 2 ? d : null) || store.get(SAVE);
    if (sv && sv.S && sv.S.v === 2) { ui.brief = sv.brief !== false; start(sv.S); } else start(E.newGame(20270104, {}));
  }
  if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(boot); else boot((window.claude && window.claude.hot && window.claude.hot.data) || {});
})();
