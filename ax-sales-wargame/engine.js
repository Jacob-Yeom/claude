/* AX-2027 영업 워게임 — 시뮬레이션 엔진 (상태는 전부 JSON 직렬화 가능) */
(function (g) {
  const AX = g.AX;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const E = (AX.engine = {});

  /* ---------- 난수(시드 재현) ---------- */
  function rnd(S) {
    let t = (S.rng = (S.rng + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const U = (S, a, b) => a + rnd(S) * (b - a);
  const pick = (S, arr) => arr[Math.floor(rnd(S) * arr.length)];

  /* ---------- 달력: 1주차 = 2027-01-04(월) ---------- */
  E.weekDate = (w) => new Date(Date.UTC(2027, 0, 4 + (w - 1) * 7));
  E.monthOf = (w) => E.weekDate(clamp(w, 1, 52)).getUTCMonth() + 1;
  E.isMonthStart = (w) => w === 1 || E.monthOf(w) !== E.monthOf(w - 1);
  E.isMonthEnd = (w) => w === 52 || E.monthOf(w) !== E.monthOf(w + 1);
  E.weekLabel = (w) => { const d = E.weekDate(w); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
  E.weeksInMonth = (m) => { const a = []; for (let w = 1; w <= 52; w++) if (E.monthOf(w) === m) a.push(w); return a; };

  const SCEN = { down: { p: -0.07, comp: 1.25, name: '하방' }, base: { p: 0, comp: 1, name: '기준' }, up: { p: 0.06, comp: 0.8, name: '상방' } };
  E.SCEN = SCEN;

  /* ---------- 새 게임 ---------- */
  E.newGame = function (seed, opts) {
    opts = Object.assign({ scenario: 'base', delegate: false, doctrine: 'certainty', pauseOnApproval: true }, opts || {});
    const S = {
      v: 2, seed, rng: seed | 0, week: 1, over: false, opts,
      kpi: { contract: 0, revenue: 0, net: 0 }, contacts: 38, budgetUsed: 65,
      staff: { sales: 2, dev: 3, fde: 0 }, fdePlan: [27, 31], sup: {}, flags: {},
      mat: {}, comps: {}, deals: [], leadIdx: 0, leadOrder: [],
      approvals: [], apSeq: 0, log: [], hist: [], reports: [], cur: null, month: null,
      agent: { rp: 0, level: 0, skills: { rel: 0, prop: 0, nego: 0, gov: 0 }, ledger: [], pocPaid: 0, wins: 0, losses: 0 },
      stats: { ap: {}, gates: { ok: 0, fail: 0 }, counters: 0 }, strat: {}, carry: AX.CARRY.map((c) => ({ id: c.id, done: false, m: c.m })), final: null,
      techDebuff: 0, capRatio: 1,
    };
    for (const k in AX.PRODUCTS) S.mat[k] = AX.PRODUCTS[k].mat;
    for (const k in AX.COMPETITORS) S.comps[k] = { active: false, wins: 0 };
    S.deals = AX.DEALS.map((d) => {
      const x = JSON.parse(JSON.stringify(d));
      x.status = x.dead ? 'dead' : 'active';
      x.fundState = x.fundState || (x.fund === 'own' ? 'own' : 'none');
      x.fprog = 0; x.comp = x.comp0 || null; delete x.comp0; x.disc = 0; x.pocB = 0; x.sponsorUntil = 0; x.lastTouch = 0; x.hist = []; x.src = '영업 시트';
      return x;
    });
    const idx = AX.LEADS.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd(S) * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    S.leadOrder = idx;
    addLog(S, 'plan', '작전 개시. 2027년 목표 — 신규 계약 56.0억 · 매출 38.0억 · 순매출 31.0억. 이월 3건(매출 9.5억)은 수행 중.');
    return S;
  };

  function addLog(S, cat, text, dealId) { S.log.push({ w: S.week, cat, text, dealId: dealId || null }); }
  E.addLog = addLog;
  function reward(S, pts, why) {
    const A = S.agent; A.rp += pts; A.ledger.push({ w: S.week, pts, why });
    let lv = 0; AX.LEVELS.forEach((l, i) => { if (A.rp >= l[0]) lv = i; });
    if (lv > A.level) {
      A.level = lv;
      const use = S.stats.ap; // 가장 많이 쓴 활동에 맞춰 역량이 오른다
      const cand = [['nego', use.close || 0], ['prop', (use.propose || 0) + (use.define || 0)], ['gov', use.apply || 0], ['rel', (use.rel || 0) + (use.counter || 0) + (use.diag || 0)]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const sk = cand.find((c) => A.skills[c[0]] < 4) || cand[0];
      A.skills[sk[0]]++;
      addLog(S, 'reward', `승급 — ${AX.LEVELS[lv][1]}. 역량 ‘${E.SKILL_NAME[sk[0]]}’ +1`);
    }
  }
  E.SKILL_NAME = { rel: '관계', prop: '제안', nego: '협상', gov: '정부과제' };

  /* ---------- 파생 값 ---------- */
  const amtOf = (d) => (d.amt != null ? d.amt : d.pot);
  E.amtOf = amtOf;
  E.fitOf = function (S, d) {
    let f = S.mat[d.prod] || 40;
    if (d.prod === 'ietm' && S.sup.ietm) f += 35;
    return clamp(f, 5, 98);
  };
  E.isGov = (d) => d.fund !== 'own';
  E.active = (S) => S.deals.filter((d) => d.status === 'active');
  // 사업계획 등급 확률을 기본으로 관계·경쟁을 반영한 수주 전망
  E.winProb = function (S, d) {
    if (d.status === 'won') return 1; if (d.status !== 'active') return 0;
    let p = AX.GRADE_P[d.stage] + (d.prog / 100) * (AX.GRADE_P[d.stage + 1] - AX.GRADE_P[d.stage]) * 0.8;
    p *= 0.75 + d.rel / 200; if (d.comp) p *= 1 - d.comp.inf / 180; if (d.hold) p *= 0.6;
    if (E.isGov(d) && d.fundState === 'won') p = Math.max(p, 0.6);
    return clamp(p, 0.01, 0.95);
  };
  E.gateP = function (S, d) {
    const fit = E.fitOf(S, d), sk = S.agent.skills;
    let p = AX.TUNE.gate[d.stage] + (d.rel - 50) / 180 + (fit - 50) / 260 + SCEN[S.opts.scenario].p;
    if (d.sponsorUntil >= S.week) p += 0.09;
    if (d.fundState === 'won') p += 0.1;
    if (d.comp) p -= (d.comp.inf / 100) * 0.4;
    if (d.hold) p -= 0.1;
    if (d.stage === 4) p += d.disc * 1.1 + sk.nego * 0.025;
    if (d.stage === 3) p += d.pocB + sk.prop * 0.02;
    if (d.needSponsor && d.stage >= 3 && d.sponsorUntil < S.week) p -= 0.18;
    if (S.week >= AX.TUNE.yearEndW) p -= AX.TUNE.yearEnd; // 연말 예산 소진: 4분기에는 신규 계약 결정이 어려워진다
    if (d.isNew) p -= AX.TUNE.newPen; // 신규 발굴 고객은 첫 거래라 단계 통과가 더디다
    return clamp(p, 0.08, 0.96);
  };
  E.forecast = function (S) {
    const f = { contract: S.kpi.contract, revenue: S.kpi.revenue, net: S.kpi.net };
    const m = E.monthOf(S.week);
    S.deals.forEach((d) => {
      if (d.status === 'won') { f.revenue += d.remRev || 0; f.net += d.remNet || 0; return; }
      if (d.status !== 'active') return;
      const p = E.winProb(S, d), a = amtOf(d) * (1 - d.disc), tf = timeFactor(d, Math.max(m + 1, d.due));
      f.contract += a * p; f.revenue += a * d.revR * tf * p; f.net += a * d.netR * tf * p;
    });
    S.carry.forEach((c, i) => { if (!c.done) { f.revenue += AX.CARRY[i].rev; f.net += AX.CARRY[i].net; } });
    return f;
  };
  // 계약이 계획월보다 늦어지면 2027년에 인식할 수 있는 매출이 줄어든다
  function timeFactor(d, m) { if (m <= d.due) return 1; return clamp(Math.pow((13 - m) / Math.max(1, 13 - d.due), AX.TUNE.tfPow), 0.15, 1); }
  E.timeFactor = timeFactor;
  E.capacity = function (S) {
    const m = E.monthOf(S.week);
    let cap = S.staff.dev * 2 + S.staff.fde * 2.5 + (S.sup.outsource ? 4 : 0) + (S.sup.ietm ? 2 : 0), load = 0;
    S.carry.forEach((c, i) => { if (!c.done) load += AX.CARRY[i].load; });
    S.deals.forEach((d) => { if (d.status === 'won' && m <= Math.min(d.endM, 12) && (d.remRev > 0 || d.amt >= 1000)) load += d.amt >= 1000 ? 2.5 : d.amt >= 400 ? 1.5 : 1; });
    return { cap, load, ratio: load > 0 ? clamp(cap / load, 0.35, 1) : 1 };
  };
  E.nextAction = function (S, d) {
    if (d.wait > S.week) return 'rel';
    if (d.stage === 0) return 'diag';
    if (d.stage === 1) return 'define';
    if (E.isGov(d) && (d.fundState === 'none' || d.fundState === 'prep')) return 'apply';
    if (d.stage === 2) return E.isGov(d) ? 'rel' : 'budget';
    if (d.stage === 3) return 'propose';
    if (d.stage === 4) return E.isGov(d) && d.fundState !== 'won' ? 'rel' : 'close';
    return 'rel';
  };

  /* ---------- 결재(센터장 의사결정) ---------- */
  E.raise = function (S, key, ap) {
    if (S.flags['ap_' + key]) return null; S.flags['ap_' + key] = 1;
    ap.id = ++S.apSeq; ap.key = key; ap.week = S.week; ap.deadline = S.week + (ap.days || 2); ap.status = 'pending';
    S.approvals.push(ap);
    addLog(S, 'appr', `결재 상신 — ${ap.title}`, ap.dealId);
    if (S.opts.delegate) E.decide(S, ap.id, ap.rec, '전결 위임');
    return ap;
  };
  E.decide = function (S, id, k, by) {
    const ap = S.approvals.find((a) => a.id === id); if (!ap || ap.status !== 'pending') return;
    const opt = ap.options.find((o) => o.k === k) || ap.options[0];
    ap.status = by === '기한 경과' ? 'expired' : 'done'; ap.choice = opt.k; ap.by = by || '센터장'; ap.decidedWeek = S.week; ap.followed = opt.k === ap.rec;
    const d = ap.dealId ? S.deals.find((x) => x.id === ap.dealId) : null;
    APPLY[ap.type](S, ap, opt.k, d);
    addLog(S, 'appr', `결재 ${ap.by === '기한 경과' ? '기한 경과(자동 처리)' : ap.by} — ${ap.title} → ${opt.label}`, ap.dealId);
  };
  const APPLY = {
    support(S, ap, k) {
      if (k !== 'ok') return;
      S.sup[ap.sup] = S.week;
      if (ap.sup === 'ietm') { const d = S.deals.find((x) => x.id === 'kai_ietm'); if (d) d.netR = +(d.netR * 0.9).toFixed(3); }
    },
    seminar(S, ap, k) { S.flags['go_' + ap.sem] = k === 'ok' ? 1 : 0; },
    discount(S, ap, k, d) { d.disc = +k; if (d.comp) d.comp.inf = Math.max(0, d.comp.inf - d.disc * 100); },
    poc(S, ap, k, d) {
      if (k === 'paid') { d.pocB = 0.1; d.rel = clamp(d.rel + 5, 0, 100); d.poc = 'paid'; S.agent.pocPaid++; S.kpi.contract += 50; S.kpi.revenue += 50; S.kpi.net += 50; d.pocCredit = 25; S.techDebuff = Math.max(S.techDebuff, 1); addLog(S, 'win', `유상 PoC 계약 0.5억 — ${d.client} (본계약 시 50% 공제)`, d.id); }
      else if (k === 'free') { d.pocB = 0.15; d.rel = clamp(d.rel + 9, 0, 100); d.poc = 'free'; S.techDebuff = Math.max(S.techDebuff, 3); }
    },
    consortium(S, ap, k, d) { if (k === 'member') { d.amt = Math.round(amtOf(d) * 0.6); d.fBonus = (d.fBonus || 0) + 0.15; d.role = '참여'; } else d.role = '주관'; },
    alliance(S, ap, k) { if (k === 'ok') { S.sup.partner = S.week; S.contacts += 5; S.deals.forEach((d) => { if (d.prod === 'rag' && d.status === 'active') d.netR = +(d.netR * 0.9).toFixed(3); }); } },
    hire(S, ap, k) { if (k === 'early') S.fdePlan = [Math.max(S.week + 4, 18), Math.max(S.week + 9, 23)]; },
    drop(S, ap, k, d) { if (k === 'drop' && d.status === 'active') { d.status = 'dropped'; d.hist.push({ w: S.week, t: '철수 결정 — 자원 재배치' }); } else if (d) d.keepUntil = S.week + 12; },
    fallback(S, ap, k, d) {
      if (d.status !== 'active') return;
      if (k === 'retry') { d.fundState = 'prep'; d.fprog = 60; d.due = Math.min(12, d.due + 3); }
      else if (k === 'own') { d.fund = 'own'; d.fundState = 'own'; d.amt = Math.round(amtOf(d) * 0.5); d.stage = Math.max(d.stage, 2); d.prog = 30; }
      else { d.status = 'dropped'; d.hist.push({ w: S.week, t: '지원사업 탈락 후 철수' }); }
    },
    sponsor(S, ap, k, d) { if (k === 'ok') { d.sponsorUntil = S.week + 6; d.rel = clamp(d.rel + 6, 0, 100); } },
    outsource(S, ap, k) { if (k === 'ok') S.sup.outsource = S.week; },
    altdeal(S, ap, k) { if (k === 'ok') ['kai_scm', 'kai_max', 'hanwha'].forEach((id) => { const d = S.deals.find((x) => x.id === id); if (d && d.status === 'active') { d.rel = clamp(d.rel + 8, 0, 100); d.boost = 1.5; } }); },
  };
  E.sponsorCount = (S) => S.deals.filter((d) => d.status === 'active' && d.sponsorUntil >= S.week).length;

  /* ---------- 수주 처리 ---------- */
  function win(S, d) {
    const m = E.monthOf(S.week);
    d.status = 'won'; d.wonWeek = S.week; d.stage = 5; d.amt = Math.round(amtOf(d) * (1 - d.disc)) - (d.pocCredit || 0); d.est = false;
    const tf = timeFactor(d, m), out = S.sup.outsource ? 0.93 : 1;
    d.remRev = Math.round(d.amt * d.revR * tf); d.remNet = Math.round(d.amt * d.netR * tf * out); d.tf = tf;
    S.kpi.contract += d.amt; S.agent.wins++;
    const first = !S.flags['ref_' + d.prod]; S.flags['ref_' + d.prod] = 1;
    S.mat[d.prod] = clamp(S.mat[d.prod] + (first ? 14 : 6), 0, 98);
    d.hist.push({ w: S.week, t: `수주 ${(d.amt / 100).toFixed(1)}억` });
    addLog(S, 'win', `수주 — ${d.client} ‘${d.name}’ ${(d.amt / 100).toFixed(1)}억${tf < 1 ? ` (계약 지연으로 2027 매출 반영 ${Math.round(tf * 100)}%)` : ''}${first ? ` · ${AX.PRODUCTS[d.prod].name} 첫 레퍼런스` : ''}`, d.id);
    reward(S, 80 + Math.round(d.amt / 20), `수주: ${d.client} ${(d.amt / 100).toFixed(1)}억`);
    // 레퍼런스 효과: 같은 도메인 안건의 관계가 오른다
    S.deals.forEach((x) => { if (x.status === 'active' && x.dom === d.dom) x.rel = clamp(x.rel + 3, 0, 100); });
  }
  function lose(S, d, why) {
    d.status = 'lost'; d.lostWeek = S.week; d.lostWhy = why; S.agent.losses++;
    if (d.comp) S.comps[d.comp.id].wins++;
    d.hist.push({ w: S.week, t: `실주 — ${why}` });
    addLog(S, 'loss', `실주 — ${d.client} ‘${d.name}’ ${(amtOf(d) / 100).toFixed(1)}억 · ${why}`, d.id);
  }

  /* ---------- 행동 해결 ---------- */
  function gate(S, d, act) {
    const p = E.gateP(S, d), roll = rnd(S), ok = roll < p;
    act.gate = { p, roll, ok, from: d.stage };
    if (ok) {
      S.stats.gates.ok++;
      if (d.stage === 4) { win(S, d); return; }
      d.stage++; d.prog = 0; d.wait = S.week + Math.round(U(S, 1, d.grp === 'A' ? AX.TUNE.waitA : AX.TUNE.waitB));
      if (d.stage === 2 && d.amt == null) { scope(S, d); }
      d.hist.push({ w: S.week, t: `등급 상향 → ${AX.GRADES[d.stage]} (${AX.STAGES[d.stage]})` });
      addLog(S, 'gate', `등급 상향 — ${d.client} ${AX.GRADES[d.stage - 1]} → ${AX.GRADES[d.stage]}`, d.id);
      reward(S, 30, `등급 상향: ${d.client} → ${AX.GRADES[d.stage]}`);
      if (d.hold && d.stage >= 2) d.hold = false;
    } else {
      S.stats.gates.fail++;
      if (d.stage === 4 && d.comp && rnd(S) < (d.comp.inf / 100) * 0.7) { lose(S, d, `${AX.COMPETITORS[d.comp.id].name}에 수주 내줌`); return; }
      d.prog = 45; d.rel = clamp(d.rel - 4, 5, 100); d.fails = (d.fails || 0) + 1;
      d.hist.push({ w: S.week, t: `${AX.STAGES[d.stage + 1] || '계약'} 단계 진입 실패 — 재시도` });
    }
  }
  // 금액 미정 건은 과제 정의 때 범위가 확정되며, 잠재 금액(총예산·가격안)보다 줄어드는 것이 보통이다
  function scope(S, d) {
    const k = U(S, AX.TUNE.scope[0], AX.TUNE.scope[1]); d.amt = Math.max(50, Math.round((d.pot * k) / 10) * 10);
    d.hist.push({ w: S.week, t: `과제 정의 — 범위 확정 ${(d.amt / 100).toFixed(1)}억 (잠재 ${(d.pot / 100).toFixed(1)}억의 ${Math.round(k * 100)}%)` });
  }
  function resolve(S, act, tech) {
    const A = AX.ACTIONS[act.type], sk = S.agent.skills; S.stats.ap[act.type] = (S.stats.ap[act.type] || 0) + A.ap;
    if (act.type === 'contact') {
      let n = 1 + (rnd(S) < 0.45 ? 1 : 0); S.contacts += n; act.res = `접점 +${n}`;
      if (rnd(S) < 0.3 + sk.rel * 0.03) { const d = spawnLead(S, null, '아웃바운드'); if (d) act.res += ` · 신규 안건: ${d.client}`; }
      return;
    }
    const d = S.deals.find((x) => x.id === act.dealId); if (!d || d.status !== 'active') { act.res = '대상 없음'; return; }
    d.lastTouch = S.week;
    if (act.type === 'rel') { const v = Math.round(U(S, 3, 6) + sk.rel); d.rel = clamp(d.rel + v, 0, 100); act.res = `관계 +${v}`; return; }
    if (act.type === 'counter') {
      if (!d.comp) { act.res = '경쟁 없음'; return; }
      const C = AX.COMPETITORS[d.comp.id], card = act.card, hit = C.weak.includes(card);
      const v = Math.round(U(S, 12, 20) * (hit ? 1.5 : 0.6) * (1 + sk.rel * 0.06));
      d.comp.inf = Math.max(0, d.comp.inf - v); S.stats.counters++;
      act.res = `${AX.CARDS[card].name} → ${C.short} 영향력 −${v}${hit ? ' (약점 적중)' : ''}`;
      d.hist.push({ w: S.week, t: `경쟁 대응: ${AX.CARDS[card].name} (−${v})` });
      if (d.comp.inf <= 5) { addLog(S, 'comp', `경쟁 격퇴 — ${d.client} 건에서 ${C.name} 이탈`, d.id); d.comp = null; reward(S, 40, `경쟁 격퇴: ${d.client}`); }
      return;
    }
    const fit = E.fitOf(S, d); let techOk = true;
    if (A.tech) { if (tech.left >= A.tech) tech.left -= A.tech; else techOk = false; }
    let gain = AX.TUNE.gain * (0.55 + (d.rel / 100) * 0.5 + (fit / 100) * 0.4) * U(S, 0.75, 1.25) * (act.cross ? 0.8 : 1) * (d.hold ? 0.6 : 1) * (techOk ? 1 : 0.6);
    gain *= 1 + 0.06 * (act.type === 'apply' ? sk.gov : act.type === 'close' ? sk.nego : sk.prop);
    if (d.fundState === 'won' && d.stage >= 3) gain *= 1.4;
    gain = Math.round(gain); d.rel = clamp(d.rel + Math.round(U(S, 1, 4)), 0, 100);
    if (act.type === 'apply') {
      d.fundState = 'prep'; d.fprog += gain; act.res = `계획서 ${Math.min(100, d.fprog)}%`;
      if (d.fprog >= 100) {
        const P = AX.PROGRAMS[d.fund], ri = P.rounds.findIndex((r) => r[0] >= S.week);
        if (ri < 0) { d.fundState = 'failed'; act.res = '올해 남은 공고 없음'; d.noRound = true; }
        else { d.fundState = 'applied'; d.fRound = ri; d.fq = d.rel; act.res = `${P.name} 신청 완료 (발표 ${P.rounds[ri][1]}주차)`; d.hist.push({ w: S.week, t: `${P.name} 신청 — 발표 ${P.rounds[ri][1]}주차` }); addLog(S, 'gov', `지원사업 신청 — ${d.client} · ${P.name}`, d.id); }
      }
      return;
    }
    d.prog += gain; act.res = `진척 +${gain}%p${techOk ? '' : ' (기술지원 부족)'}`;
    if (d.prog >= 100) gate(S, d, act);
  }
  function spawnLead(S, doms, src) {
    for (let i = S.leadIdx; i < S.leadOrder.length; i++) {
      const L = AX.LEADS[S.leadOrder[i]]; if (!L || (doms && !doms.includes(L.dom))) continue;
      S.leadOrder.splice(i, 1); S.leadOrder.splice(S.leadIdx, 0, AX.LEADS.indexOf(L)); S.leadIdx++;
      const d = { id: 'L' + S.leadIdx, name: L.name, client: L.client, dom: L.dom, grp: L.grp, prod: L.prod, site: L.site, owner: L.dom === 'def' || L.dom === 'steel' || L.dom === 'ship' ? 1 : 2,
        amt: null, pot: AX.PRICE[L.grp], revR: 0.5, netR: 0.4, stage: 0, prog: 0, rel: Math.round(U(S, 34, 48)), due: clamp(E.monthOf(S.week) + 4, 1, 12), endM: 12,
        fund: L.fund, chan: src, issue: `${L.src} 경유 신규 접점`, est: true, status: 'active', fundState: L.fund === 'own' ? 'own' : 'none', fprog: 0, comp: null, disc: 0, pocB: 0, sponsorUntil: 0, lastTouch: S.week, hist: [{ w: S.week, t: `신규 접점 (${src})` }], src: L.src, isNew: true };
      S.deals.push(d); addLog(S, 'act', `신규 안건 발굴 — ${d.client} (${AX.DOMAINS[d.dom].name}, ${src})`, d.id);
      return d;
    }
    return null;
  }
  E.spawnLead = spawnLead;

  /* ---------- 주간 사건 ---------- */
  function scripted(S) {
    const w = S.week, m = E.monthOf(w);
    // 증원
    S.fdePlan.forEach((fw, i) => { if (w === fw) { S.staff.fde = i + 1; addLog(S, 'event', `FDE ${i + 1}호 합류 — 기술팀 ${S.staff.fde}명, 센터 ${3 + S.staff.dev + S.staff.fde}명`); } });
    // 세미나
    AX.SEMINARS.forEach((sm) => {
      if (sm.w !== w) return;
      if (S.flags['go_' + sm.k] === 0) { addLog(S, 'event', `${sm.name} 미개최(결재 반려)`); return; }
      if (S.flags['go_' + sm.k] !== 1) { addLog(S, 'event', `${sm.name} 미개최 — 결재 미완료`); return; }
      const mult = S.sup.comm ? 1.5 : 1, n = Math.round(U(S, 7, 12) * mult); S.contacts += n; S.budgetUsed += sm.cost; S.flags['held_' + sm.k] = 1;
      const leads = []; const k = (rnd(S) < 0.55 ? 2 : 1) + (S.sup.comm ? 1 : 0);
      for (let i = 0; i < k; i++) { const d = spawnLead(S, sm.doms, '세미나'); if (d) leads.push(d.client); }
      S.deals.forEach((d) => { if (d.status === 'active' && d.site === sm.site) d.rel = clamp(d.rel + 4, 0, 100); });
      addLog(S, 'event', `${sm.name} 개최 — 접점 +${n}${leads.length ? `, 신규 안건 ${leads.join('·')}` : ''}`);
    });
    // 지원사업 발표
    for (const pk in AX.PROGRAMS) AX.PROGRAMS[pk].rounds.forEach((r, ri) => {
      if (r[1] !== w) return;
      S.deals.forEach((d) => {
        if (d.status !== 'active' || d.fund !== pk || d.fundState !== 'applied' || d.fRound !== ri) return;
        let p = AX.PROGRAMS[pk].base + AX.TUNE.gov + ((d.fq || d.rel) - 50) / 250 + (E.fitOf(S, d) - 50) / 300 + (d.fBonus || 0) + S.agent.skills.gov * 0.03 + (S.flags.specialist ? 0.08 : 0) + SCEN[S.opts.scenario].p;
        if (d.comp) p -= (d.comp.inf / 100) * 0.3;
        p = clamp(p, 0.08, 0.95);
        if (rnd(S) < p) {
          d.fundState = 'won'; if (d.stage < 3) { d.stage = 3; d.prog = 40; if (d.amt == null) scope(S, d); }
          d.hist.push({ w, t: `${AX.PROGRAMS[pk].name} 선정 (선정 확률 ${Math.round(p * 100)}%)` }); addLog(S, 'gov', `지원사업 선정 — ${d.client} · ${AX.PROGRAMS[pk].name}`, d.id); reward(S, 50, `지원사업 선정: ${d.client}`);
        } else {
          d.fundState = 'failed'; d.rel = clamp(d.rel - 5, 5, 100);
          d.hist.push({ w, t: `${AX.PROGRAMS[pk].name} 탈락 (선정 확률 ${Math.round(p * 100)}%)` }); addLog(S, 'gov', `지원사업 탈락 — ${d.client} · ${AX.PROGRAMS[pk].name}`, d.id);
        }
      });
    });
    if (w === 10) { S.flags.specialist = rnd(S) < 0.7 ? 1 : 0; addLog(S, 'event', S.flags.specialist ? '스마트제조 전문기업 지정 — 지원사업 선정 확률 +8%p' : '스마트제조 전문기업 지정 보류 — 하반기 재신청'); }
    if (S.sup.lab && w === S.sup.lab + 8) { ['fai', 'mto', 'vlmx'].forEach((k) => (S.mat[k] = clamp(S.mat[k] + 14, 0, 98))); addLog(S, 'event', '연구소 VLM 경량화 결과 반영 — 도면 에이전트 성숙도 +14'); }
    // 경쟁 세력 등장
    for (const ck in AX.COMPETITORS) if (!S.comps[ck].active && AX.COMPETITORS[ck].from <= w) { S.comps[ck].active = true; S.comps[ck].since = w; if (w > 1) addLog(S, 'comp', `경쟁 세력 식별 — ${AX.COMPETITORS[ck].name}`); }
    // 이월 프로젝트 종료(매출 인식)는 월말 결산에서 처리
    void m;
  }
  E.compAffinity = function (C, d) {
    const g = C.grp[d.grp] || 0; if (!g) return 0;
    const dm = Object.keys(C.dom).length ? C.dom[d.dom] || 0.15 : 0.6, pr = Object.keys(C.prod).length ? C.prod[d.prod] || 0.2 : 0.6;
    let a = g * Math.max(dm * 0.6 + pr * 0.6, 0.1);
    if (C.fund) a *= C.fund[d.fund] ? 1.2 : 0.25;
    return clamp(a, 0, 1.2);
  };
  function competitors(S) {
    const ag = SCEN[S.opts.scenario].comp;
    for (const ck in AX.COMPETITORS) {
      if (!S.comps[ck].active) continue; const C = AX.COMPETITORS[ck];
      let n = S.deals.filter((d) => d.status === 'active' && d.comp && d.comp.id === ck).length;
      E.active(S).forEach((d) => {
        if (d.comp || d.stage < 1 || n >= C.max || d.compImmune > S.week) return;
        const a = E.compAffinity(C, d); if (a < 0.25) return;
        if (rnd(S) < AX.TUNE.compEntry * a * ag * (d.stage >= 2 ? 1.5 : 0.8) * (amtOf(d) >= 500 ? AX.TUNE.bigComp : 1)) {
          d.comp = { id: ck, inf: Math.round(U(S, 18, 34)), since: S.week }; n++;
          d.hist.push({ w: S.week, t: `경쟁 진입: ${C.name}` }); addLog(S, 'comp', `경쟁 진입 — ${d.client} 건에 ${C.name}`, d.id);
        }
      });
    }
    E.active(S).forEach((d) => {
      if (!d.comp) return; const C = AX.COMPETITORS[d.comp.id];
      d.comp.inf = clamp(d.comp.inf + Math.round((2 + C.str / 22) * ag * (d.lastTouch === S.week ? 0.5 : 1) * U(S, 0.6, 1.3)), 0, 96);
      if (d.comp.inf >= 90 && rnd(S) < 0.22) lose(S, d, `${C.name}의 선점 — 대응 지연`);
    });
  }
  function decay(S) {
    const m = E.monthOf(S.week);
    E.active(S).forEach((d) => {
      if (S.week - d.lastTouch >= 3) { d.prog = Math.max(0, d.prog - 3); d.rel = Math.max(8, d.rel - 1); }
      if (m > d.due + 2 && S.week - d.lastTouch >= 2) d.rel = Math.max(8, d.rel - 1);
      if (m > d.due + 5 && d.stage <= 1 && d.rel < 25 && rnd(S) < 0.1) { d.status = 'dropped'; d.hist.push({ w: S.week, t: '장기 미진행 — 고객이 사업 보류 통보' }); addLog(S, 'loss', `사업 보류 — ${d.client} (장기 미진행)`, d.id); }
    });
  }
  function randomEvent(S) {
    if (rnd(S) > AX.TUNE.event) return; const act = E.active(S).filter((d) => d.stage >= 1); if (!act.length) return;
    const r = rnd(S), d = pick(S, act);
    if (r < 0.2) { d.rel = clamp(d.rel - 14, 5, 100); d.hist.push({ w: S.week, t: '키맨 인사이동 — 관계 −14' }); addLog(S, 'event', `키맨 인사이동 — ${d.client} 담당 교체로 관계 재구축 필요`, d.id); }
    else if (r < 0.36) { d.prog = Math.max(0, d.prog - 25); d.due = Math.min(12, d.due + 1); d.hist.push({ w: S.week, t: '고객 예산 재검토 — 일정 1개월 지연' }); addLog(S, 'event', `예산 재검토 — ${d.client} 건 일정 1개월 지연`, d.id); }
    else if (r < 0.52) { S.contacts += 3; E.active(S).forEach((x) => (x.rel = clamp(x.rel + 2, 0, 100))); addLog(S, 'event', '레퍼런스 보도 — 인콜 문의 증가(접점 +3, 전 안건 관계 +2)'); }
    else if (r < 0.7) { S.contacts += 1; const n = spawnLead(S, null, '인콜'); if (!n) addLog(S, 'event', '인콜 문의 접수(접점 +1)'); }
    else if (r < 0.82 && d.comp) { d.comp.inf = clamp(d.comp.inf + 15, 0, 96); addLog(S, 'comp', `저가 공세 — ${d.client} 건에서 ${AX.COMPETITORS[d.comp.id].name}가 가격 인하 제안`, d.id); }
    else if (r < 0.9) { S.techDebuff = Math.max(S.techDebuff, 3); addLog(S, 'event', '개발 인력 타 과제 차출 — 3주간 기술지원 여력 감소'); }
    else if (d.dom === 'def' || d.dom === 'semi') { if (d.comp) d.comp.inf = Math.max(0, d.comp.inf - 12); d.rel = clamp(d.rel + 5, 0, 100); addLog(S, 'event', `보안 심사 강화 — ${d.client}, 폐쇄망 자체 LLM 요건이 유리하게 작용`, d.id); }
  }

  /* ---------- 월말 결산: 매출 인식 ---------- */
  function monthClose(S) {
    const m = E.monthOf(S.week), cap = E.capacity(S); S.capRatio = cap.ratio;
    let rev = 0, net = 0;
    S.carry.forEach((c, i) => {
      if (c.done || c.m > m) return;
      if (cap.ratio < 0.8 && m < 12 && rnd(S) < 0.25) { c.m = m + 1; addLog(S, 'event', `이월 프로젝트 지연 — ${AX.CARRY[i].name} 종료 1개월 연기(수행 인력 부족)`); return; }
      c.done = true; rev += AX.CARRY[i].rev; net += AX.CARRY[i].net; addLog(S, 'win', `이월 매출 인식 — ${AX.CARRY[i].name} 매출 ${(AX.CARRY[i].rev / 100).toFixed(1)}억 · 순매출 ${(AX.CARRY[i].net / 100).toFixed(1)}억`);
    });
    S.deals.forEach((d) => {
      if (d.status !== 'won' || !(d.remRev > 0 || d.remNet > 0)) return;
      const end = Math.min(d.endM, 12); if (m > end && m < 12) { /* 종료월 경과분은 계속 소화 */ }
      const left = Math.max(1, end - m + 1), r = Math.round((d.remRev / left) * cap.ratio), n = Math.round((d.remNet / left) * cap.ratio);
      d.remRev -= r; d.remNet -= n; rev += r; net += n;
    });
    S.kpi.revenue += rev; S.kpi.net += net;
    return { rev, net, cap };
  }

  /* ---------- 한 주 진행 ---------- */
  E.step = function (S) {
    if (S.over) return S;
    const w = S.week;
    S.approvals.forEach((a) => { if (a.status === 'pending' && a.deadline < w) E.decide(S, a.id, (a.options.find((o) => o.def) || a.options[a.options.length - 1]).k, '기한 경과'); });
    if (E.isMonthStart(w)) AX.agent.planMonth(S);
    scripted(S);
    const plan = AX.agent.planWeek(S);
    S.cur = plan;
    const tech = { left: Math.max(0, S.staff.dev * 2 + S.staff.fde * 3 - (S.techDebuff > 0 ? 3 : 0)) }; plan.techTotal = tech.left;
    const before = { contacts: S.contacts, contract: S.kpi.contract, gates: S.stats.gates.ok, wins: S.agent.wins };
    plan.actions.forEach((a) => resolve(S, a, tech));
    // 남은 기술 여력은 제품화에 투입
    if (tech.left > 0) { const k = AX.agent.devFocus(S); const g = tech.left * 0.55 * (S.sup.pe ? 1.6 : 1); S.mat[k] = clamp(S.mat[k] + g, 0, 98); plan.dev = { k, g: +g.toFixed(1), ap: tech.left }; }
    if (S.techDebuff > 0) S.techDebuff--;
    competitors(S); decay(S); randomEvent(S);
    AX.agent.raiseApprovals(S);
    AX.agent.evalWeek(S, plan, before);
    let mc = null; if (E.isMonthEnd(w)) { mc = monthClose(S); AX.agent.closeMonth(S, mc); }
    const f = E.forecast(S), gc = { A: 0, B: 0, C: 0, D: 0 }; E.active(S).forEach((d) => { if (d.stage >= 1) gc[AX.GRADES[d.stage]]++; });
    S.hist.push({ w, c: S.kpi.contract, r: S.kpi.revenue, n: S.kpi.net, fc: Math.round(f.contract), fr: Math.round(f.revenue), fn: Math.round(f.net), contacts: S.contacts, g: gc, rp: S.agent.rp, cap: +E.capacity(S).ratio.toFixed(2) });
    if (w >= 52) finish(S); else S.week++;
    return S;
  };

  /* ---------- 연말 평가·보상 ---------- */
  E.stratStatus = function (S) {
    const won = S.deals.filter((d) => d.status === 'won'), tot = S.kpi.contract || 1;
    const kai = won.filter((d) => d.client === 'KAI').reduce((s, d) => s + d.amt, 0), def = won.filter((d) => d.dom === 'def').reduce((s, d) => s + d.amt, 0);
    const b3 = ['kai_ietm', 'kisco', 'nara'].map((id) => S.deals.find((d) => d.id === id));
    const refs = Object.keys(AX.PRODUCTS).filter((k) => ['equip', 'process', 'quality', 'mto', 'fai'].includes(k) && S.flags['ref_' + k]).length;
    return [
      { k: 's1', name: 'B등급 3건 4월까지 확정', desc: 'KAI 전자교범 · KISCO홀딩스 · 나라엠앤디 (계약 23.0억)', v: b3.filter((d) => d.status === 'won' && E.monthOf(d.wonWeek) <= 4).length, goal: 3, rp: 400, dead: 17 },
      { k: 's2', name: '고객 접점 100개사', desc: '인콜 · 세미나 · 협회 (선행 지표)', v: S.contacts, goal: 100, rp: 300 },
      { k: 's3', name: '유상 PoC 6건 · 본 구축 3건', desc: '등대고객 Quick Win 입증', v: Math.min(6, S.agent.pocPaid) + Math.min(3, won.filter((d) => d.amt >= 300).length), goal: 9, rp: 300, txt: `PoC ${S.agent.pocPaid}/6 · 본 구축 ${won.filter((d) => d.amt >= 300).length}/3` },
      { k: 's4', name: '에이전트 신규 레퍼런스 3종', desc: '구축 사례 1종 → 판매 가능한 에이전트로 검증', v: refs, goal: 3, rp: 300 },
      { k: 's5', name: '쏠림 완화', desc: 'KAI 25% 이하 · 항공·방산 45% 이하 (연말 계약 기준)', v: S.kpi.contract >= 2000 && kai / tot <= 0.25 && def / tot <= 0.45 ? 1 : 0, goal: 1, rp: 250, txt: `KAI ${Math.round((kai / tot) * 100)}% · 방산 ${Math.round((def / tot) * 100)}%`, yearEnd: true },
      { k: 's6', name: '신규 업종 진입', desc: '조선 · 원전·기계 각 1건 이상 수주', v: (won.some((d) => d.dom === 'ship') ? 1 : 0) + (won.some((d) => d.dom === 'nuc') ? 1 : 0), goal: 2, rp: 300 },
      { k: 's7', name: '방산 협력사 유상 계약 5건', desc: '항공·방산 중소 협력사 (NRL 외 2건 이상 권장)', v: won.filter((d) => d.dom === 'def' && d.grp === 'C').length, goal: 5, rp: 300 },
    ];
  };
  function finish(S) {
    S.over = true; const T = AX.TARGET, k = S.kpi;
    const hit = { contract: k.contract >= T.contract, revenue: k.revenue >= T.revenue, net: k.net >= T.net }, n = Object.values(hit).filter(Boolean).length;
    const strat = E.stratStatus(S), sdone = strat.filter((s) => s.v >= s.goal).length;
    const rate = (k.contract / T.contract + k.revenue / T.revenue + k.net / T.net) / 3;
    const rank = n === 3 ? (sdone >= 5 ? 'S' : 'A') : n === 2 ? 'B' : rate >= 0.7 ? 'C' : 'D';
    // 보상 규정은 게임 설정값이다(회사 실제 규정 아님)
    const table = {
      S: { title: '대보상 — 완전 작전 성공', bonusRp: 3000, items: ['특별 성과급 3,000만원 + 순매출 초과분의 2%', '1호봉 특진 · 2028 영업 총괄 지명', '명예의 전당 헌액 · 대표이사 표창', '포상휴가 10일', '2028 시즌 전 역량 +1 (다음 게임에 승계)'] },
      A: { title: '대보상 — 3대 목표 달성', bonusRp: 2000, items: ['특별 성과급 3,000만원 + 순매출 초과분의 2%', '1호봉 특진', '명예의 전당 헌액', '포상휴가 5일', '2028 시즌 전 역량 +1 (다음 게임에 승계)'] },
      B: { title: '우수 — 목표 2개 달성', bonusRp: 600, items: ['성과급 800만원', '우수 영업 표창'] },
      C: { title: '격려 — 목표 미달', bonusRp: 150, items: ['격려금 200만원', '미달 원인 분석 보고 제출'] },
      D: { title: '재도전', bonusRp: 0, items: ['보상 없음 — 작전 복기 후 재도전'] },
    }[rank];
    S.final = { hit, n, rank, rate, sdone, reward: table, over: n === 3 ? Math.round((k.net - T.net) * 0.02 * 100) : 0 };
    if (table.bonusRp) reward(S, table.bonusRp, table.title);
    addLog(S, 'reward', `연말 결산 — 계약 ${(k.contract / 100).toFixed(1)}억 · 매출 ${(k.revenue / 100).toFixed(1)}억 · 순매출 ${(k.net / 100).toFixed(1)}억. 평가 ${rank}등급: ${table.title}`);
  }
  E.reward = reward; E.U = U; E.rnd = rnd; E.clamp = clamp;
})(typeof window !== 'undefined' ? window : globalThis);
