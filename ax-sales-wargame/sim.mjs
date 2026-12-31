// 헤드리스 밸런스 점검: node sim.mjs [runs] [scenario] [policy]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('./data.js'); require('./engine.js'); require('./agent.js');
const { AX } = globalThis, E = AX.engine;
const runs = +process.argv[2] || 200, scen = process.argv[3] || 'base', pol = process.argv[4] || 'delegate';
const agg = { hit3: 0, c: 0, r: 0, n: 0, hc: 0, hr: 0, hn: 0, rank: {}, wins: 0, losses: 0, contacts: 0, appr: 0, strat: 0, rp: 0 };
for (let i = 1; i <= runs; i++) {
  const S = E.newGame(i * 7919, { scenario: scen, delegate: pol === 'delegate' });
  while (!S.over) {
    if (pol === 'reject') S.approvals.filter((a) => a.status === 'pending').forEach((a) => E.decide(S, a.id, (a.options.find((o) => o.def) || a.options.at(-1)).k, '센터장'));
    E.step(S);
  }
  const k = S.kpi, f = S.final; agg.c += k.contract; agg.r += k.revenue; agg.n += k.net; agg.hit3 += f.n === 3; agg.hc += f.hit.contract; agg.hr += f.hit.revenue; agg.hn += f.hit.net;
  agg.rank[f.rank] = (agg.rank[f.rank] || 0) + 1; agg.wins += S.agent.wins; agg.losses += S.agent.losses; agg.contacts += S.contacts; agg.appr += S.approvals.length; agg.strat += f.sdone; agg.rp += S.agent.rp;
  if (i === 1 && process.argv[5]) console.log(S.log.map((l) => `W${l.w} [${l.cat}] ${l.text}`).join('\n'));
}
const a = (v) => (v / runs).toFixed(1);
console.log(`${scen}/${pol} runs=${runs} | 3목표 ${(agg.hit3 / runs * 100).toFixed(0)}% (계약 ${(agg.hc / runs * 100).toFixed(0)}% 매출 ${(agg.hr / runs * 100).toFixed(0)}% 순매출 ${(agg.hn / runs * 100).toFixed(0)}%) | 평균 계약 ${a(agg.c / 100)}억 매출 ${a(agg.r / 100)}억 순매출 ${a(agg.n / 100)}억 | 수주 ${a(agg.wins)} 실주 ${a(agg.losses)} 접점 ${a(agg.contacts)} 결재 ${a(agg.appr)} 전략 ${a(agg.strat)} RP ${a(agg.rp)} | 등급 ${JSON.stringify(agg.rank)}`);
