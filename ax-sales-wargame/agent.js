/* AX-2027 영업 워게임 — 영업 에이전트(규칙 기반 정책)
 * 에이전트는 월간·주간 목표를 세우고, 미션을 만들어 수행하고, 센터장 결재가 필요한 사안을 상신한다. */
(function (g) {
  const AX = g.AX, E = AX.engine, clamp = E.clamp;
  const G = (AX.agent = {});
  const eok = (v) => (v / 100).toFixed(1) + '억';
  const DOCTRINE = {
    certainty: { name: '확도 우선', w: [0.5, 0.7, 1.1, 1.5, 1.9], desc: 'B·C등급 확정에 영업력 집중 (영업전략 기본 방침)' },
    balance: { name: '균형', w: [0.8, 0.9, 1.1, 1.3, 1.6], desc: '확정과 신규 발굴을 함께 추진' },
    expand: { name: '접점 확대', w: [1.25, 1.15, 1.0, 1.1, 1.4], desc: '신규 접점과 초기 안건 육성 우선' },
  };
  G.DOCTRINE = DOCTRINE;

  G.score = function (S, d) {
    const m = E.monthOf(S.week), a = E.amtOf(d), p = E.winProb(S, d), W = DOCTRINE[S.opts.doctrine].w;
    let s = a * (0.4 + d.netR * 0.6 + d.revR * 0.3) * Math.sqrt(p) * (1 + clamp((m - d.due + 2) * 0.22, 0, 1.2)) * W[d.stage] * (d.hold ? 0.45 : 1) * (d.boost || 1);
    const weeksNeed = (5 - d.stage) * 4 - (d.prog / 100) * 4; if (weeksNeed > 53 - S.week) s *= 0.25;
    const won = S.deals.filter((x) => x.status === 'won');
    if ((d.dom === 'ship' || d.dom === 'nuc') && !won.some((x) => x.dom === d.dom)) s *= 1.35;
    if (d.dom === 'def' && d.grp === 'C') s *= 1.15;
    if (E.nextAction(S, d) === 'rel') s *= 0.3;
    return s;
  };
  G.pickCard = function (S, d) {
    const C = AX.COMPETITORS[d.comp.id];
    const ok = (k) => { const n = AX.CARDS[k].need; return !n || (n === 'partner' ? !!S.sup.partner : d.sponsorUntil >= S.week); };
    const last = d.lastCard; const cands = C.weak.filter(ok);
    const k = cands.find((c) => c !== last) || cands[0] || 'kpi'; d.lastCard = k; return k;
  };

  /* ---------- 월간 작전계획 ---------- */
  G.planMonth = function (S) {
    const m = E.monthOf(S.week), act = E.active(S), cum = (k) => AX.PLAN_M[k].slice(0, m).reduce((a, b) => a + b, 0);
    const closable = act.filter((d) => d.stage >= 3 && d.due <= m + 1 && (!E.isGov(d) || d.fundState === 'won' || d.fundState === 'applied'));
    const missions = [];
    act.slice().sort((a, b) => G.score(S, b) - G.score(S, a)).slice(0, 6).forEach((d) => {
      const na = E.nextAction(S, d);
      if (na === 'rel') return;
      missions.push(na === 'apply'
        ? { type: 'apply', dealId: d.id, text: `${d.client} — ${AX.PROGRAMS[d.fund].name} 신청 완료`, rp: 60 }
        : { type: 'up', dealId: d.id, from: d.stage, text: d.stage === 4 ? `${d.client} — 계약 체결 (${eok(E.amtOf(d))})` : `${d.client} — 등급 상향 ${AX.GRADES[d.stage]} → ${AX.GRADES[d.stage + 1]}`, rp: d.stage === 4 ? 100 : 60 });
    });
    const need = Math.max(3, Math.ceil((100 - S.contacts) / Math.max(1, 12 - m)));
    if (S.contacts < 100) missions.push({ type: 'contact', goal: S.contacts + need, text: `고객 접점 +${need}개사 (누계 ${S.contacts + need})`, rp: 60 });
    S.month = {
      m, startWeek: S.week, start: Object.assign({ contacts: S.contacts }, S.kpi),
      planCum: { contract: cum('contract'), revenue: cum('revenue'), net: cum('net') },
      target: { contract: closable.reduce((s, d) => s + E.amtOf(d), 0), closable: closable.map((d) => d.id), upgrades: missions.filter((x) => x.type === 'up').length },
      missions,
    };
    const gap = S.month.planCum.contract - S.kpi.contract;
    E.addLog(S, 'plan', `${m}월 작전계획 — 계약 목표 ${eok(S.month.target.contract)}(체결 가능 ${closable.length}건), 월간 미션 ${missions.length}건. 사업계획 누계 대비 ${gap > 0 ? `${eok(gap)} 부족` : `${eok(-gap)} 초과`}.`);
  };

  /* ---------- 주간 작전계획 ---------- */
  G.planWeek = function (S) {
    const w = S.week, ap = { 1: 5, 2: 5 }, actions = [], missions = [];
    const push = (rep, type, d, extra) => { const A = AX.ACTIONS[type]; ap[rep] -= A.ap; const a = Object.assign({ rep, type, dealId: d ? d.id : null, label: d ? d.client : '' }, extra || {}); actions.push(a); return a; };
    AX.SEMINARS.forEach((sm) => { if (sm.w === w && S.flags['go_' + sm.k] === 1) { const cost = S.sup.comm ? 2 : 3; ap[1] -= cost; actions.push({ rep: 1, type: 'seminar', dealId: null, label: sm.name, res: '행사 운영' + (S.sup.comm ? ' (전략커뮤니케이션실 지원)' : '') }); } });
    const pace = 38 + (62 * w) / 44, behind = S.contacts < Math.min(100, pace);
    const reserve = behind ? 1 : 0;
    const list = E.active(S).map((d) => ({ d, s: G.score(S, d) })).sort((a, b) => b.s - a.s);
    const touched = {};
    const tryMain = (d) => {
      const na = E.nextAction(S, d); if (na === 'rel' && w - d.lastTouch < 3) return false;
      const cost = AX.ACTIONS[na].ap, own = d.owner, other = own === 1 ? 2 : 1;
      let rep = ap[own] - reserve >= cost ? own : ap[other] - reserve >= cost ? other : 0; if (!rep) return false;
      const a = push(rep, na, d, { cross: rep !== own });
      const pr = na === 'apply' ? d.fprog : d.prog;
      if (na !== 'rel' && missions.length < 5) missions.push(pr >= 62 ? { type: 'gate', a, text: na === 'apply' ? `${d.client} — 지원사업 신청 완료` : d.stage === 4 ? `${d.client} — 계약 체결 시도` : `${d.client} — 등급 상향 시도 (${AX.GRADES[d.stage]} → ${AX.GRADES[d.stage + 1]})`, rp: 25 } : { type: 'prog', a, text: `${d.client} — ${AX.ACTIONS[na].name} 진척 25%p 이상`, rp: 15 });
      return true;
    };
    const tryCounter = (d) => {
      if (!d.comp || d.comp.inf < 28) return; const rep = ap[d.owner] >= 1 ? d.owner : ap[d.owner === 1 ? 2 : 1] >= 1 ? (d.owner === 1 ? 2 : 1) : 0; if (!rep) return;
      const card = G.pickCard(S, d), a = push(rep, 'counter', d, { card });
      missions.push({ type: 'counter', a, text: `${d.client} — ${AX.COMPETITORS[d.comp.id].short} 대응 (${AX.CARDS[card].name})`, rp: 15 });
    };
    list.forEach(({ d }) => {
      if (ap[1] + ap[2] - reserve * 2 <= 0) return;
      if (d.hold && d.stage <= 1 && d.rel < 30 && S.opts.doctrine !== 'expand') return; // 보류 안건은 관계 회복 전 후순위
      if (d.comp && d.comp.inf >= 60) tryCounter(d);
      if (tryMain(d)) touched[d.id] = 1;
      if (d.comp && d.comp.inf < 60 && d.stage >= 2) tryCounter(d);
    });
    // 남은 여력: 확정 단계 안건에 재투입 → 그 다음 접점 확보
    list.forEach(({ d }) => { if (d.stage >= 3 && touched[d.id] && ap[d.owner] - reserve >= 2 && E.nextAction(S, d) !== 'rel') { push(d.owner, E.nextAction(S, d), d, { second: true }); } });
    let nc = 0; [1, 2].forEach((r) => { while (ap[r] >= 1 && (S.contacts + nc < 104)) { push(r, 'contact', null, { label: '신규 접점' }); nc++; } });
    if (nc) missions.push({ type: 'contact', n: nc, text: `신규 접점 ${nc}개사 이상 확보`, rp: 15 });
    const gates = missions.filter((x) => x.type === 'gate').length;
    return { w, m: E.monthOf(w), actions, missions, targets: { contacts: nc, upgrades: gates, actions: actions.length }, apLeft: ap[1] + ap[2] };
  };
  G.devFocus = function (S) {
    const v = {}; E.active(S).forEach((d) => { if (d.stage >= 1) v[d.prod] = (v[d.prod] || 0) + E.amtOf(d) * E.winProb(S, d) * (100 - S.mat[d.prod]); });
    return Object.keys(v).sort((a, b) => v[b] - v[a])[0] || 'fai';
  };

  /* ---------- 주간 평가 ---------- */
  G.evalWeek = function (S, plan, before) {
    let done = 0;
    plan.missions.forEach((ms) => {
      if (ms.type === 'gate') ms.done = !!(ms.a.gate && ms.a.gate.ok) || /신청 완료/.test(ms.a.res || '');
      else if (ms.type === 'prog') ms.done = !!(ms.a.gate && ms.a.gate.ok) || parseInt(((ms.a.res || '').match(/\+(\d+)%p/) || [0, 0])[1], 10) >= 25 || /계획서/.test(ms.a.res || '');
      else if (ms.type === 'counter') ms.done = /적중/.test(ms.a.res || '');
      else if (ms.type === 'contact') ms.done = S.contacts - before.contacts >= ms.n;
      if (ms.done) { done++; E.reward(S, ms.rp, `주간 미션: ${ms.text}`); }
      delete ms.a;
    });
    plan.result = { done, total: plan.missions.length, dContacts: S.contacts - before.contacts, dContract: S.kpi.contract - before.contract, upgrades: S.stats.gates.ok - before.gates, wins: S.agent.wins - before.wins };
    // 연간 전략 미션 달성 확인
    E.stratStatus(S).forEach((s) => { if (!s.yearEnd && s.v >= s.goal && !S.strat[s.k]) { S.strat[s.k] = S.week; E.reward(S, s.rp, `전략 미션: ${s.name}`); E.addLog(S, 'reward', `전략 미션 달성 — ${s.name} (+${s.rp} RP)`); } });
    if (S.week === 52) E.stratStatus(S).forEach((s) => { if (s.yearEnd && s.v >= s.goal && !S.strat[s.k]) { S.strat[s.k] = 52; E.reward(S, s.rp, `전략 미션: ${s.name}`); } });
  };

  /* ---------- 월말 보고 ---------- */
  G.closeMonth = function (S, mc) {
    const M = S.month, m = M.m; let done = 0;
    M.missions.forEach((ms) => {
      const d = ms.dealId && S.deals.find((x) => x.id === ms.dealId);
      if (ms.type === 'up') ms.done = d.status === 'won' || (d.status === 'active' && d.stage > ms.from);
      else if (ms.type === 'apply') ms.done = ['applied', 'won'].includes(d.fundState);
      else ms.done = S.contacts >= ms.goal;
      if (ms.done) { done++; E.reward(S, ms.rp, `월간 미션: ${ms.text}`); }
    });
    if (M.missions.length && done === M.missions.length) E.reward(S, 150, `${m}월 월간 미션 전부 달성`);
    const wk = (x) => x >= M.startWeek && x <= S.week;
    const wins = S.deals.filter((d) => d.status === 'won' && wk(d.wonWeek)), losses = S.deals.filter((d) => d.status === 'lost' && wk(d.lostWeek));
    const dec = S.approvals.filter((a) => a.status !== 'pending' && wk(a.decidedWeek));
    const d = { contract: S.kpi.contract - M.start.contract, revenue: S.kpi.revenue - M.start.revenue, net: S.kpi.net - M.start.net };
    const gap = M.planCum.net - S.kpi.net, f = E.forecast(S), T = AX.TARGET;
    const notes = [];
    notes.push(gap > 0 ? `순매출 누계가 사업계획보다 ${eok(gap)} 낮다.` : `순매출 누계가 사업계획보다 ${eok(-gap)} 높다.`);
    notes.push(`확률 적용 연말 전망은 계약 ${eok(f.contract)} · 매출 ${eok(f.revenue)} · 순매출 ${eok(f.net)}${f.net >= T.net ? '로 목표권이다.' : `로 순매출 목표에 ${eok(T.net - f.net)} 모자란다.`}`);
    if (mc.cap.ratio < 0.95) notes.push(`수행 부하(${mc.cap.load.toFixed(1)})가 수행 능력(${mc.cap.cap.toFixed(1)})을 넘어 이번 달 매출 인식이 ${Math.round(mc.cap.ratio * 100)}%에 그쳤다.`);
    const comp = E.active(S).filter((x) => x.comp && x.comp.inf >= 50); if (comp.length) notes.push(`경쟁 영향력 50 이상 안건 ${comp.length}건: ${comp.slice(0, 3).map((x) => x.client).join(', ')}.`);
    S.reports.push({ m, week: S.week, kpi: Object.assign({}, S.kpi), delta: d, planCum: M.planCum, target: M.target, missions: M.missions, done, wins: wins.map((x) => ({ client: x.client, amt: x.amt })), losses: losses.map((x) => ({ client: x.client, why: x.lostWhy })), decisions: dec.map((a) => ({ title: a.title, choice: (a.options.find((o) => o.k === a.choice) || {}).label, by: a.by, followed: a.followed })), cap: mc.cap, recog: { rev: mc.rev, net: mc.net }, forecast: { contract: Math.round(f.contract), revenue: Math.round(f.revenue), net: Math.round(f.net) }, contacts: S.contacts, notes });
    E.addLog(S, 'plan', `${m}월 결산 — 계약 +${eok(d.contract)} · 매출 +${eok(d.revenue)} · 순매출 +${eok(d.net)}, 월간 미션 ${done}/${M.missions.length}. ${notes[0]}`);
  };

  /* ---------- 결재 상신 ---------- */
  G.raiseApprovals = function (S) {
    const w = S.week, m = E.monthOf(w), R = (k, ap) => E.raise(S, k, ap);
    const sup = (k, title, sit, basis, okEff, noEff, cat) => R('sup_' + k, { type: 'support', sup: k, cat: cat || '전사 지원 요청', title, situation: sit, basis, rec: 'ok', options: [{ k: 'ok', label: '요청 승인', effect: okEff }, { k: 'no', label: '보류', effect: noEff, def: true }] });
    if (w === 1) {
      sup('ietm', 'AX혁신본부 — KAI 전자교범 제안·수행 지원 요청', 'KAI 차세대 전자교범(IETM)은 계약 15.0억으로 신규 계약의 25%를 차지하는 최대 건이다. 센터 단독으로는 대규모 SI 제안·수행 역량이 부족하다.', [`현재 제품 적합도 ${Math.round(E.fitOf(S, S.deals.find((d) => d.id === 'kai_ietm')))} / 100`, '센터 인원 6명(영업 2 · 개발 3)', '대기업 SI 연합의 진입이 예상됨'], '전자교범 적합도 +35, 수행 능력 +2. 공동 수행에 따라 이 건 순매출 배분 −10%(가정)', '센터 단독 제안. 적합도 변화 없음');
      sup('pe', 'PE센터 — 온톨로지 상품화 지원 요청', '에이전트 6종 가운데 구축 사례는 영풍전자 고장탐구 1종뿐이다. 온톨로지 자동 설계와 설비·공정 지식 에이전트를 반복 판매할 수 있는 상품으로 만들어야 한다.', ['설비관리·공정관리·품질관리 에이전트 성숙도 40~45', '“다음 고객 6주 내 착수”가 제품화 목표'], '개발팀 제품화 속도 1.6배', '개발팀 단독으로 제품화');
    }
    if (w === 2) {
      sup('comm', '전략커뮤니케이션실 — 세미나·전시회 운영 지원 요청', '2027년 접점 100개사 확보 목표. 아웃바운드가 금액 반영 8건 46.0억을 만들었다. 연 6회 행사를 영업 2명이 직접 운영하면 영업 여력이 줄어든다.', ['행사 6회 예산 68백만원', '행사 주간 영업 여력 3 소모'], '행사당 접점 1.5배, 신규 안건 +1, 운영 부담 3 → 2', '센터 자체 운영');
      sup('lab', '연구소 — VLM/LLM 경량화 지원 요청', '온디바이스 결합 제조 AX 영업을 위해 VLM 경량화가 필요하다. 도면 에이전트 2종(자재 산출·견적, 초도품 검사 성적서)의 현장 적용성이 걸려 있다.', [`초도품 검사 성적서 에이전트 성숙도 ${Math.round(S.mat.fai)}`, 'KAI 도면이해 PoC 5.0억이 2월 계약 예정'], '8주 뒤 도면 에이전트 3종 성숙도 +14', '현 모델로 진행');
    }
    AX.SEMINARS.forEach((sm) => {
      if (w !== Math.max(1, sm.w - 2)) return;
      const over = S.budgetUsed + sm.cost > AX.BUDGET;
      R(sm.k, { type: 'seminar', sem: sm.k, cat: '예산 집행', title: `${sm.name} 개최 (${sm.w}주차, ${sm.cost}백만원)`, situation: `${AX.SITES[sm.site].name} 권역 ${sm.doms.map((x) => AX.DOMAINS[x].name).join('·')} 수요기업 접점 확보 행사다. 현재 접점 ${S.contacts}개사 / 목표 100개사.`, basis: [`기타 비용 집행 ${S.budgetUsed} / ${AX.BUDGET}백만원`, `개최 주간 영업 여력 ${S.sup.comm ? 2 : 3} 소모`, '예상 접점 +7~12개사, 신규 안건 1~2건'], rec: over ? 'no' : 'ok', options: [{ k: 'ok', label: '개최 승인', effect: `접점·신규 안건 확보, 비용 ${sm.cost}백만원` }, { k: 'no', label: '미개최', effect: '예산 절감, 접점 기회 상실', def: true }] });
    });
    if (w === 10) { const d = S.deals.find((x) => x.id === 'kai_ietm'); if (d.status === 'active') R('altdeal', { type: 'altdeal', cat: '리스크 대응', title: 'KAI 전자교범 지연 대비 — 하반기 대체 건 지정', situation: `KAI 전자교범은 2월 계약 예정이었으나 아직 ${AX.GRADES[d.stage]}등급(${AX.STAGES[d.stage]})이다. 영업전략의 리스크 대응은 “지연에 대비한 하반기 대체 건 지정”이다.`, basis: [`계약 15.0억 · 2027 순매출 6.0억이 이 건에 걸려 있음`, `현재 수주 전망 ${Math.round(E.winProb(S, d) * 100)}%`], rec: 'ok', options: [{ k: 'ok', label: '대체 건 지정', effect: 'KAI SCM · 산자부-KAI 암묵지 · 한화에어로스페이스를 대체 건으로 지정(우선순위 1.5배, 관계 +8)' }, { k: 'no', label: '지정 안 함', effect: '기존 우선순위 유지', def: true }] }); }
    if ((w >= 9 && E.active(S).some((d) => d.comp && d.comp.id === 'c_pub')) || w === 14) R('alliance', { type: 'alliance', cat: '제휴', title: '클라우드 파트너 공동상품 제휴 (네이버클라우드/메가존)', situation: '범용 LLM 사업자가 낮은 가격의 RAG 플랫폼으로 들어오고 있다. 전략은 정면 대결을 피하고 “플랫폼 = 파트너, 온톨로지 = 코난” 공동상품으로 대응하는 것이다.', basis: [`RAG 계열 진행 안건 ${E.active(S).filter((d) => d.prod === 'rag').length}건`, '무상 PoC는 파트너 번들로 전환하는 것이 가격(안)'], rec: 'ok', options: [{ k: 'ok', label: '제휴 추진', effect: '대응 카드 ‘클라우드 파트너 공동상품’ 사용 가능, 접점 +5. RAG 안건 순매출 배분 −10%(가정)' }, { k: 'no', label: '단독 대응', effect: '변화 없음', def: true }] });
    if (w === 13) { const c = E.capacity(S), wins = S.agent.wins; R('hire', { type: 'hire', cat: '인력', title: '기술팀 FDE 채용 시점', situation: '사업계획은 FDE 2명을 7월·8월에 충원한다. 수주가 상반기에 몰리면 수행 인력이 부족해 매출 인식이 늦어진다.', basis: [`현재 수행 부하 ${c.load.toFixed(1)} / 능력 ${c.cap.toFixed(1)}`, `수주 ${wins}건, B등급 이상 ${E.active(S).filter((d) => d.stage >= 3).length}건 대기`], rec: wins >= 2 || E.active(S).filter((d) => d.stage >= 3).length >= 4 ? 'early' : 'plan', options: [{ k: 'early', label: '5·6월 조기 채용', effect: 'FDE 합류를 약 2개월 당김(본부 인건비 협의 필요)' }, { k: 'plan', label: '계획대로 7·8월', effect: '사업계획 유지', def: true }] }); }
    if (w >= 16) { const c = E.capacity(S); if (c.ratio < 0.85) R('outsource', { type: 'outsource', cat: '수행', title: '수행 인력 외주 투입', situation: `수행 부하(${c.load.toFixed(1)})가 능력(${c.cap.toFixed(1)})을 넘었다. 이대로면 월 매출 인식이 ${Math.round(c.ratio * 100)}% 수준에 그치고 일부가 2028년으로 넘어간다.`, basis: ['순매출 = 매출 − 외주·상품 원가', `수행 중 ${S.deals.filter((d) => d.status === 'won' && d.remRev > 0).length}건`], rec: 'ok', options: [{ k: 'ok', label: '외주 투입', effect: '수행 능력 +4. 이후 수주 건 순매출 −7%(가정)' }, { k: 'no', label: '자체 수행', effect: '매출 인식 지연 감수', def: true }] }); }
    let drops = 0;
    E.active(S).forEach((d) => {
      const a = E.amtOf(d), C = d.comp ? AX.COMPETITORS[d.comp.id] : null;
      if (d.stage === 4 && d.prog >= 35 && (!E.isGov(d) || d.fundState === 'won') && ((C && d.comp.inf >= 35) || d.fails >= 1)) {
        const rec = C && d.comp.inf >= 62 ? '0.2' : '0.1', p0 = E.gateP(S, d);
        R('disc_' + d.id, { type: 'discount', dealId: d.id, cat: '가격', title: `${d.client} — 계약 가격 조정`, situation: C ? `${C.name}가 영향력 ${d.comp.inf}까지 올라왔다. 고객이 가격 조정을 요청했다.` : '계약 합의가 한 차례 무산됐다. 고객이 가격 조정을 요청했다.', basis: [`계약액 ${eok(a)}`, `현재 계약 체결 확률 ${Math.round(p0 * 100)}%`, '할인액만큼 계약·매출·순매출이 줄어든다'], rec, options: [{ k: '0', label: '정가 유지', effect: '확률 변화 없음', def: true }, { k: '0.1', label: '10% 할인', effect: `−${eok(a * 0.1)}, 체결 확률 +11%p, 경쟁 영향력 −10` }, { k: '0.2', label: '20% 할인', effect: `−${eok(a * 0.2)}, 체결 확률 +22%p, 경쟁 영향력 −20` }] });
      }
      if (d.stage === 3 && a >= 300 && d.prog < 60 && (S.mat[d.prod] < 72 || C)) R('poc_' + d.id, { type: 'poc', dealId: d.id, cat: 'PoC', title: `${d.client} — PoC 방식`, situation: `${AX.PRODUCTS[d.prod].name}의 성숙도는 ${Math.round(S.mat[d.prod])}이다. 본 제안 전에 업무 하나로 실증해 KPI로 검증할 수 있다.`, basis: ['가격(안): 유상 PoC 5천만원, 본계약 시 50% 공제', '무상 PoC는 기술 인력 3주 소요', `유상 PoC 누계 ${S.agent.pocPaid}/6건`], rec: 'paid', options: [{ k: 'paid', label: '유상 PoC', effect: '즉시 계약 0.5억, 제안 통과 확률 +10%p, 본계약에서 0.25억 공제' }, { k: 'free', label: '무상 PoC', effect: '제안 통과 확률 +15%p, 관계 +9, 기술지원 3주 감소' }, { k: 'none', label: 'PoC 생략', effect: '변화 없음', def: true }] });
      if (d.fund === 'max' && d.fundState === 'prep' && a >= 500 && !d.role) { const fit = E.fitOf(S, d); R('cons_' + d.id, { type: 'consortium', dealId: d.id, cat: '컨소시엄', title: `${d.client} — M.AX 암묵지 과제 컨소시엄 역할`, situation: '산업부 제조 암묵지 AI솔루션 과제에 컨소시엄으로 참여한다. 주관이면 코난 몫이 크지만 선정 부담이 크다.', basis: [`코난 몫 ${eok(a)}`, `제품 적합도 ${Math.round(fit)}`, `M.AX 기본 선정 확률 ${Math.round(AX.PROGRAMS.max.base * 100)}%(가정)`], rec: fit < 58 ? 'member' : 'lead', options: [{ k: 'lead', label: '핵심 역할 유지', effect: `코난 몫 ${eok(a)} 유지`, def: true }, { k: 'member', label: '참여기관으로 축소', effect: `코난 몫 ${eok(a * 0.6)}, 선정 확률 +15%p` }] }); }
      if (d.fundState === 'failed') {
        const P = AX.PROGRAMS[d.fund], later = P && P.rounds.some((r) => r[0] > w + 3), opts = [];
        if (later) opts.push({ k: 'retry', label: '차기 공고 재도전', effect: '계약 예정 3개월 지연, 계획서 60%에서 재시작' });
        opts.push({ k: 'own', label: '자체 예산 전환', effect: `범위를 줄여 ${eok(a * 0.5)}로 제안` }, { k: 'drop', label: '철수', effect: '안건 종료, 영업 여력 재배치', def: true });
        R('fb_' + d.id + '_' + (d.fRound || 0) + (d.noRound ? 'n' : ''), { type: 'fallback', dealId: d.id, cat: '리스크 대응', title: `${d.client} — 지원사업 ${d.noRound ? '공고 종료' : '탈락'} 후 대안`, situation: `${P ? P.name : '지원사업'} ${d.noRound ? '올해 남은 공고가 없다' : '선정에서 탈락했다'}. 영업전략은 “건별 탈락 시 대안(자체 예산, 차기 공고)을 고객과 사전 합의”하도록 했다.`, basis: [`안건 금액 ${eok(a)}`, `고객 관계 ${d.rel}`, later ? '올해 차기 공고 있음' : '올해 차기 공고 없음'], rec: later && m <= 8 ? 'retry' : a >= 300 || d.rel >= 55 ? 'own' : 'drop', options: opts });
      }
      if (d.sponsorUntil < w && E.sponsorCount(S) < 2 && d.stage >= 3 && ((d.needSponsor) || (a >= 500 && (d.fails >= 1 || (C && d.comp.inf >= 45))))) R('sp_' + d.id + '_' + Math.floor(w / 8), { type: 'sponsor', dealId: d.id, cat: '센터장 동행', title: `${d.client} — 센터장 동행 경영진 보고`, situation: d.needSponsor ? '자체 예산 투입에는 본부장·대표이사 설득이 필요하다. 실무선에서는 더 올라가지 못한다.' : `${eok(a)} 규모 안건이 ${C ? C.name + '와 경합 중이다' : '합의 단계에서 막혀 있다'}. 의사결정권자 직접 설득이 필요하다.`, basis: [`현재 단계 통과 확률 ${Math.round(E.gateP(S, d) * 100)}%`, `센터장 동행 진행 중 ${E.sponsorCount(S)}/2건`], rec: 'ok', options: [{ k: 'ok', label: '동행 승인', effect: '6주간 단계 통과 확률 +9%p, 관계 +6' + (d.needSponsor ? ', 대표이사 설득 감점(−18%p) 해소' : '') }, { k: 'no', label: '영업대표에게 일임', effect: '변화 없음', def: true }] });
      if (w >= 14 && drops < 2 && d.stage <= 1 && (d.hold || d.rel < 30) && w - d.lastTouch >= 8 && !(d.keepUntil > w) && !S.flags['ap_drop_' + d.id + '_' + Math.floor(w / 13)] && ++drops) R('drop_' + d.id + '_' + Math.floor(w / 13), { type: 'drop', dealId: d.id, cat: 'Go / No-Go', title: `${d.client} — 안건 철수 여부`, situation: `${w - d.lastTouch}주째 진전이 없다. ${d.issue}.`, basis: [`관계 ${d.rel}`, `수주 전망 ${Math.round(E.winProb(S, d) * 100)}%`, `잠재 금액 ${eok(a)}${d.est ? '(가정)' : ''}`], rec: 'drop', options: [{ k: 'drop', label: '철수', effect: '안건 종료, 파이프라인 정리' }, { k: 'keep', label: '지속 관리', effect: '12주 뒤 재검토', def: true }] });
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
