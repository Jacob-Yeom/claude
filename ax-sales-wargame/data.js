/* AX-2027 영업 워게임 — 기준 데이터
 * 출처: 2027 사업계획서(1202_v5), 2027 영업전략(1224), 사업계획 엑셀(1230_v10) 영업·수행·인원·비용 시트.
 * est:true 로 표시한 값은 원문에 금액이 없어 게임 진행을 위해 둔 가정값이다(화면에 "가정"으로 표시).
 * 고객 담당자 실명은 싣지 않는다. 단위: 백만원. */
(function (g) {
  const AX = (g.AX = g.AX || {});

  AX.TARGET = { contract: 5600, revenue: 3797, net: 3102 };
  // 사업계획서 7쪽 월별 계획(확률 미적용)
  AX.PLAN_M = {
    contract: [200, 2600, 200, 1800, 0, 300, 500, 0, 0, 0, 0, 0],
    revenue: [150, 1718, 200, 700, 0, 100, 429, 0, 0, 500, 0, 0],
    net: [100, 1173, 100, 700, 0, 100, 429, 0, 0, 500, 0, 0],
  };
  AX.KPI_LABEL = { contract: '신규 계약', revenue: '매출', net: '순매출' };

  // 이월 3건 (수행 시트)
  AX.CARRY = [
    { id: 'cv1', name: '아주대 AI 입학상담 서비스', client: '아주대학교', m: 2, rev: 218, net: 73, load: 0.5 },
    { id: 'cv2', name: '영풍전자 신속상용화(2026) SW개발', client: '영풍전자', m: 7, rev: 229, net: 229, load: 1 },
    { id: 'cv3', name: '전장인식 정보관리 SW', client: 'LIG넥스원', m: 10, rev: 500, net: 500, load: 1 },
  ];

  AX.DOMAINS = {
    def: { name: '방산제조', role: '매출' }, steel: { name: '철강', role: '매출' }, auto: { name: '자동차부품', role: '매출' },
    semi: { name: '반도체', role: '탐색' }, ship: { name: '조선', role: '탐색' }, nuc: { name: '원전·기계', role: '진입' }, etc: { name: '기타', role: '기회 대응' },
  };

  // 권역(작전지도 좌표). 개념도이며 실제 지리 좌표가 아니다.
  AX.SITES = {
    seoul: { name: '수도권', x: 222, y: 150 }, chung: { name: '충청', x: 262, y: 268 },
    pohang: { name: '포항·경북', x: 452, y: 318 }, changwon: { name: '창원', x: 408, y: 478 },
    sacheon: { name: '사천', x: 318, y: 520 }, geoje: { name: '거제', x: 432, y: 582 },
    jeonnam: { name: '순천·전남', x: 228, y: 548 }, etc: { name: '권역 미확인', x: 78, y: 400 },
  };

  // 핵심 기술 3종 · 에이전트(제품) — 영업전략 3~4쪽. mat = 초기 성숙도(가정: 구축 사례 보유 여부 기준)
  AX.TECH = [
    { k: 'aas', name: 'AAS 자동 변환', desc: '매뉴얼·도면·시스템 데이터에서 설비별 AAS(IEC 63278) 자동 생성' },
    { k: 'onto', name: '온톨로지 자동 설계', desc: '현장 문서와 숙련자의 답으로 LLM이 초안, 담당자가 확정. 연주 공정 실증 충족률 75% → 95%' },
    { k: 'vlm', name: 'VLM 기반 도면이해', desc: '2D·3D 도면의 심볼·치수·표·주기 인식, 불확실 항목만 사람에게' },
  ];
  AX.PRODUCTS = {
    fault: { name: '고장탐구 에이전트', cat: 'A', mat: 85, ref: '구축 사례 보유: 영풍전자' },
    equip: { name: '설비관리 에이전트', cat: 'A', mat: 45, ref: '첫 레퍼런스 대상: 동국제강' },
    process: { name: '공정관리 에이전트', cat: 'A', mat: 45, ref: '첫 레퍼런스 대상: 제일테크노스' },
    quality: { name: '품질관리 에이전트', cat: 'A', mat: 40, ref: '첫 레퍼런스 대상: 한화에어로스페이스' },
    mto: { name: '자재 산출·견적 에이전트', cat: 'B', mat: 32, ref: '첫 레퍼런스 대상: 금형·가공 협력사' },
    fai: { name: '초도품 검사 성적서 에이전트', cat: 'B', mat: 50, ref: '첫 레퍼런스 대상: KAI·항공 협력사' },
    harness: { name: '하네스 기반 Agent 환경', cat: 'A', mat: 65, ref: '영풍전자 산출물 표준 팩' },
    rag: { name: '제조 업무 RAG 플랫폼', cat: '-', mat: 78, ref: '기존 Agent-X/RAG 구성 재사용' },
    ietm: { name: '전자교범(IETM) 제작도구', cat: 'SI', mat: 34, ref: '대규모 SI — 전사 지원 필요' },
    vlmx: { name: 'VLM 응용(CAE 등)', cat: 'B', mat: 36, ref: '연구소 협의 필요' },
  };

  // 정부·지역 지원사업. base = 선정 기본 확률, rounds = [접수 마감 주, 선정 발표 주] — 일정·확률은 가정
  AX.PROGRAMS = {
    nrl: { name: '창원대 NRL 2.0 멤버십', base: 0.72, rounds: [[5, 8], [18, 22]] },
    smart: { name: '중기부 스마트공장', base: 0.5, rounds: [[1, 11], [20, 28]] },
    max: { name: '산업부 M.AX 암묵지', base: 0.42, rounds: [[12, 17], [30, 36]] },
    fast: { name: '중기부 신속상용화', base: 0.46, rounds: [[22, 28]] },
    rnd: { name: '지역혁신 선도기업 R&D', base: 0.42, rounds: [[14, 20], [27, 32]] },
    axzone: { name: '산단공 AX실증', base: 0.55, rounds: [[10, 15], [28, 33]] },
    tp: { name: '지역 TP AX 지원', base: 0.55, rounds: [[12, 18], [30, 36]] },
  };

  // 영업 파이프라인 (영업 시트 1230_v10, 33건). stage: 1=D 2=C 3=B 4=A
  const D = (id, name, client, dom, grp, prod, site, owner, amt, pot, revR, netR, stage, prog, rel, due, endM, fund, chan, issue, x) =>
    Object.assign({ id, name, client, dom, grp, prod, site, owner, amt, pot, revR, netR, stage, prog, rel, due, endM, fund, chan, issue, est: amt == null }, x || {});
  AX.DEALS = [
    D('kai_fai', 'VLM 도면이해(초도품 검사 성적서)', 'KAI', 'def', 'A', 'fai', 'sacheon', 1, 500, 500, 1, 0.6, 4, 15, 70, 2, 10, 'own', '아웃바운드', '협력업체 업무 개선을 위해 KAI 자체 예산 투입, PoC로 추진'),
    D('yg_nrl', '(NRL) 설비자동화 로봇·AI 적용', '율곡', 'def', 'C', 'harness', 'sacheon', 1, 200, 200, 0.75, 0.75, 4, 10, 68, 2, 3, 'nrl', '아웃바운드', '창원대 국가연구소 사업 추진 의사, 내부 검토 중', { fundState: 'applied', fRound: 0, fBonus: 0.12 }),
    D('kai_ietm', '차세대 전자교범(IETM) 제작도구', 'KAI', 'def', 'A', 'ietm', 'sacheon', 1, 1500, 1500, 0.4, 0.4, 3, 20, 60, 2, 12, 'own', '아웃바운드', '1차 미팅 후 적극 참여 의사, 내부 협의 중. 신규 계약의 25%를 차지하는 최대 건'),
    D('kisco', '제조 업무 RAG AI 플랫폼', 'KISCO홀딩스', 'steel', 'B', 'rag', 'changwon', 2, 400, 400, 1, 0.75, 3, 15, 58, 4, 12, 'own', '인콜', '자체 예산 투입 예정, 본부장·대표이사 설득 필요', { needSponsor: true }),
    D('nara', '암묵지 온톨로지 지식 구축', '나라엠앤디', 'auto', 'B', 'process', 'changwon', 2, 400, 400, 0.5, 0.5, 3, 10, 58, 4, 12, 'max', '아웃바운드', '정부지원 연계, 산자부 암묵지 과제 컨소시엄 희망'),
    D('desco', '(중기부) 온톨로지 제조 암묵지 지식', '데스코', 'auto', 'C', 'process', 'etc', 1, 200, 200, 0.75, 0.75, 2, 20, 50, 3, 9, 'smart', '아웃바운드', '진행 희망, 대표이사 승인 후 진행. 스마트공장 신청은 보류'),
    D('rist_max', '(산자부) 제조암묵지활용 AI솔루션', 'RIST', 'steel', 'A', 'equip', 'pohang', 1, 1000, 1000, 0.5, 0.5, 2, 25, 52, 4, 12, 'max', '아웃바운드', '총예산 50억 과제. 12월 29일 추진계획 협의'),
    D('hanwha', '온톨로지 기반 품질·공정 관리', '한화에어로스페이스', 'def', 'A', 'quality', 'changwon', 1, null, 500, 0.5, 0.4, 2, 15, 55, 2, 9, 'own', '인콜', '구체적 요구사항 있음, PoC 실증 후 확산 희망'),
    D('iljin', '자동차 부품 제조 AX 구축', '일진글로벌', 'auto', 'A', 'process', 'seoul', 2, 1000, 1000, 0, 0, 2, 10, 52, 8, 12, 'rnd', '인콜', '10억 이상 국책과제 컨소시엄 희망. 2027 매출 반영 없음(2028 수행)'),
    D('sydonga', 'AI 비전 검사·암묵지 온톨로지', 'SY동아', 'auto', 'B', 'quality', 'etc', 2, 300, 300, 1, 0.67, 2, 10, 50, 5, 12, 'smart', '아웃바운드', '정부지원 연계, 비전 검사·로봇팔 제어 관심'),
    D('yp_har', '연구소 하네스 기반 AI Agent 환경', '영풍전자', 'def', 'C', 'harness', 'changwon', 1, null, 200, 0.75, 0.5, 1, 30, 62, 1, 3, 'max', '아웃바운드', '추진 의지 높으나 산업부 암묵지 과제 전환 희망'),
    D('joil', '(NRL) 하네스 기반 AI Agent 환경', '조일', 'def', 'C', 'harness', 'sacheon', 1, null, 200, 0.75, 0.5, 1, 15, 38, 2, 4, 'nrl', '아웃바운드', '초기 수요 파악'),
    D('snk', '(NRL) 하네스 기반 AI Agent 환경', 'SNK항공', 'def', 'C', 'harness', 'sacheon', 1, null, 200, 0.75, 0.5, 1, 15, 36, 2, 4, 'nrl', '아웃바운드', '초기 수요 파악'),
    D('daegun', '(NRL) 하네스 기반 AI Agent 환경', '대건테크', 'def', 'C', 'harness', 'changwon', 1, null, 200, 0.75, 0.5, 1, 15, 38, 2, 5, 'nrl', '아웃바운드', '초기 수요 파악'),
    D('yg_onto', '온톨로지 기반 제조 암묵지 지식', '율곡', 'def', 'C', 'process', 'sacheon', 1, null, 200, 0.75, 0.5, 1, 10, 60, 3, 9, 'axzone', '아웃바운드', '중기부 사업 보류, 경남 AX실증산단 사업으로 추진 희망'),
    D('rist_sf', '(중기부-포스코) 온톨로지 제조 암묵지', 'RIST', 'steel', 'B', 'equip', 'pohang', 1, null, 200, 0.75, 0.5, 1, 10, 45, 3, 9, 'smart', '아웃바운드', '초기 수요 파악'),
    D('geoje', '조선 MRO 암묵지 지식 구축', '거제대학교', 'ship', 'C', 'equip', 'geoje', 1, null, 200, 0.75, 0.5, 1, 10, 36, 3, 9, 'max', '아웃바운드', '초기 수요 파악. 조선 진입 접점'),
    D('kai_max', '(산자부) 제조암묵지활용 AI솔루션', 'KAI', 'def', 'A', 'quality', 'sacheon', 1, null, 1000, 0.4, 0.4, 1, 15, 55, 4, 12, 'max', '아웃바운드', '총예산 50억 과제. 1월 KAI–코난 관계자 미팅·세미나 예정'),
    D('yp_max', '(산자부) 제조암묵지활용 AI솔루션', '영풍전자', 'def', 'C', 'fault', 'changwon', 1, null, 500, 0.4, 0.4, 1, 20, 64, 4, 12, 'max', '아웃바운드', '영풍전자에서 공동사업 제안'),
    D('hmc', 'VLM 기반 CAE 모델링 자동화', '현대자동차', 'auto', 'A', 'vlmx', 'seoul', 1, null, 500, 0.5, 0.4, 1, 5, 32, 7, 12, 'own', '인콜', '연구소 협의 필요'),
    D('rist_fast', '(중기부-철강) 신속상용화지원사업', 'RIST', 'steel', 'B', 'equip', 'pohang', 1, 500, 500, 0.4, 0.4, 1, 10, 45, 7, 9, 'fast', '아웃바운드', '초기 수요 파악'),
    D('magna', '반도체 제조용 AI 플랫폼(LLM/RAG)', '매그나칩반도체', 'semi', 'B', 'rag', 'pohang', 1, null, 500, 0.5, 0.4, 1, 5, 30, 7, 12, 'own', '아웃바운드', '폐쇄망 AX플랫폼 탐색'),
    D('kbi', '자동차 부품 제조 AX 구축', 'KBI동국실업', 'auto', 'B', 'process', 'etc', 2, null, 300, 0.5, 0.4, 1, 0, 30, 4, 12, 'smart', '인콜', '경영진이 DX부터 진행하기로 결정. 지속 관리', { hold: true }),
    D('vitzro', '비츠로셀 제조 AX 구축', '비츠로테크', 'etc', 'B', 'process', 'seoul', 2, null, 300, 0.5, 0.4, 1, 5, 34, 6, 12, 'max', '인콜', '산자부 온톨로지 AI 솔루션 수요 파악'),
    D('gc', '설비 예방정비 RCM AI Agent', 'GC녹십자', 'etc', 'B', 'equip', 'seoul', 2, null, 300, 0.5, 0.4, 1, 0, 28, 4, 12, 'smart', '인콜', '12월 16일 CJ네트웍스가 상생형 기관으로 결정됨', { hold: true, comp0: { id: 'c_win', inf: 86 } }),
    D('dsc', '자동차 부품 제조 AX 구축', '디에스시', 'auto', 'C', 'process', 'etc', 2, null, 300, 0.5, 0.4, 1, 0, 28, 4, 12, 'smart', '인콜', '사업 보류, 지속 관리', { hold: true }),
    D('rinnai', '제조 업무 RAG AI 플랫폼', '린나이코리아', 'etc', 'B', 'rag', 'seoul', 2, null, 300, 0.5, 0.4, 1, 5, 32, 4, 12, 'smart', '인콜', '스마트공장 신청 보류, 지속 관리', { hold: true }),
    D('jakomo', 'RAG 검색·자체 ERP 연동', '자코모', 'etc', 'C', 'rag', 'seoul', 2, null, 300, 0.5, 0.4, 1, 5, 32, 6, 12, 'smart', '인콜', '제조 AI 특화 신청 안 함, 지속 관리', { hold: true }),
    D('kai_scm', '제조 SCM AI 에이전트', 'KAI', 'def', 'A', 'mto', 'sacheon', 2, null, 500, 0.5, 0.4, 1, 10, 45, 7, 12, 'own', '아웃바운드', '구매본부 자체 예산 PoC(5억 내외 예상), 국책과제 연계'),
    D('autoever', 'AI 스마트빌딩 통합플랫폼', '현대오토에버', 'etc', 'A', 'rag', 'seoul', 2, null, 700, 0.4, 0.3, 1, 0, 15, 6, 12, 'own', '인콜', '연락 안 됨', { hold: true }),
    D('yp_draw', '도면 이해 기술 개발', '영풍전자', 'def', 'C', 'fai', 'changwon', 2, null, 0, 0, 0, 0, 0, 0, 4, 12, 'own', '아웃바운드', '타 부서 선 준비로 신청 불가', { dead: 'F등급 — 신청 불가' }),
    D('dypower', '공정 데이터·비전 검사·암묵지 데이터화', '디와이파워', 'nuc', 'B', 'process', 'changwon', 2, null, 0, 0, 0, 0, 0, 0, 4, 12, 'smart', '아웃바운드', '자율형공장 수행 중, 온톨로지 이미 구축 중', { dead: 'F등급 — 타사 구축 진행' }),
    D('paris', '전사 업무 RAG 구축 PoC', '파리크라상', 'etc', 'B', 'rag', 'seoul', 2, null, 0, 0, 0, 0, 0, 0, 4, 10, 'own', '인콜', '연락 안 됨', { dead: 'F등급 — 연락 두절' }),
  ];

  // 신규 접점 후보 (세미나 접수 현황·영업전략 타깃). 금액은 가격(안) Standard 2억 / Pro 3.5억 / Ent 7억 기준 가정
  const L = (client, dom, grp, prod, site, fund, name, src) => ({ client, dom, grp, prod, site, fund, name, src });
  AX.LEADS = [
    L('동국제강', 'steel', 'A', 'equip', 'pohang', 'axzone', '설비관리 지식·추론 에이전트', '포항 AX실증산단'),
    L('제일테크노스', 'steel', 'B', 'process', 'pohang', 'axzone', '성형공정 공정관리 에이전트', '포항 AX실증산단'),
    L('한국철강', 'steel', 'B', 'equip', 'changwon', 'smart', '설비 정비 추론 에이전트', '세미나 접수'),
    L('성화산업', 'nuc', 'B', 'quality', 'changwon', 'rnd', '원전 기자재 품질보증 문서 에이전트', '세미나 접수'),
    L('낙우산업', 'def', 'C', 'fai', 'sacheon', 'tp', '초도품 검사 성적서 에이전트', '세미나 1:1 상담'),
    L('제이디', 'def', 'C', 'fai', 'sacheon', 'tp', '초도품 검사 성적서 에이전트', '세미나 접수'),
    L('승산정밀', 'nuc', 'C', 'mto', 'changwon', 'tp', '도면 기반 견적 에이전트', '세미나 접수'),
    L('오페', 'nuc', 'C', 'mto', 'changwon', 'tp', '도면 기반 자재 산출 에이전트', '세미나 접수'),
    L('동성조선', 'ship', 'C', 'mto', 'geoje', 'tp', '도면 기반 물량 산출(MTO)', '세미나 접수'),
    L('한화오션 1차 협력사', 'ship', 'B', 'mto', 'geoje', 'max', '조선 MTO·작업표준 검색', '중소조선연구원 AX센터'),
    L('삼성중공업 1차 협력사', 'ship', 'B', 'mto', 'geoje', 'max', '조선 MTO 에이전트', '거제 M.AX 컨소시엄'),
    L('두산에너빌리티 협력사', 'nuc', 'B', 'quality', 'changwon', 'nrl', 'SMR 제조 품질 문서 검증', '창원대 NRL'),
    L('육군종합정비창', 'def', 'A', 'fault', 'changwon', 'own', '정비 지식·전자교범 에이전트', '세미나 접수(MRO)'),
    L('잠수함 수리창', 'def', 'B', 'fault', 'changwon', 'own', '정비 고장탐구 에이전트', '세미나 접수(MRO)'),
    L('현대로템', 'def', 'A', 'quality', 'changwon', 'own', '품질·공정 지식 에이전트', '대기업 컨택포인트'),
    L('디엔엠항공', 'def', 'C', 'harness', 'sacheon', 'nrl', '하네스 기반 AI Agent 환경', 'KAI 협력사 확산'),
    L('하이즈항공', 'def', 'C', 'fai', 'sacheon', 'nrl', '초도품 검사 성적서 에이전트', 'KAI 협력사 확산'),
    L('SK키파운드리', 'semi', 'A', 'rag', 'chung', 'own', '폐쇄망 AX플랫폼·에이전트', '탐색 도메인'),
    L('해군군수사령부', 'def', 'A', 'fault', 'changwon', 'own', 'MRO 정비 지식 에이전트', 'MRO 사업 참여'),
    L('금형·가공 협력사(후보)', 'auto', 'C', 'mto', 'changwon', 'tp', '자재 산출·견적 에이전트', '스마트공장 선정기업'),
  ];
  AX.PRICE = { C: 200, B: 350, A: 700 };

  // 경쟁 세력. 영업 시트의 '주요 경쟁사' 칸은 비어 있어, 전략 시트가 언급한 유형(설비 AI·LG 연합·공공 범용)과
  // 영업 시트의 실제 사례(상생형 주관기관)를 바탕으로 한 '유형'이다. 강도·등장 시점은 가정.
  AX.COMPETITORS = {
    c_win: { name: '상생형 주관기관 계열 SI', short: '상생형 SI', str: 70, from: 1, dom: {}, grp: { A: 0.3, B: 1, C: 0.8 }, prod: {}, fund: { smart: 1 }, max: 3,
      desc: '스마트공장 상생형 주관기관 지위로 수요기업을 선점한다. 영업 시트의 GC녹십자 건이 실제 사례.', weak: ['govplan', 'refpack'] },
    c_si: { name: '대기업 SI 연합', short: '대기업 SI', str: 76, from: 3, dom: { def: 0.6, auto: 0.7, semi: 0.9, etc: 0.6 }, grp: { A: 1, B: 0.45, C: 0.05 }, prod: { ietm: 1, rag: 0.8 }, max: 3,
      desc: '그룹 클라우드·범용 플랫폼과 인력 규모로 대형 SI를 노린다. 전략 시트의 "LG 연합" 유형.', weak: ['onprem', 'defref', 'exec'] },
    c_local: { name: '지역 스마트공장 공급기업', short: '지역 공급기업', str: 46, from: 5, dom: { auto: 0.8, nuc: 0.8, ship: 0.6, def: 0.4, etc: 0.6 }, grp: { A: 0, B: 0.5, C: 1 }, prod: {}, max: 4,
      desc: '저가 MES·비전 검사 패키지로 중소기업 지원사업 예산을 가져간다.', weak: ['kpi', 'pocdeduct'] },
    c_equip: { name: '설비 AI 전문기업', short: '설비 AI', str: 66, from: 6, dom: { steel: 1, auto: 0.8, nuc: 0.6, etc: 0.5 }, grp: { A: 0.8, B: 1, C: 0.4 }, prod: { equip: 1, process: 0.7, quality: 0.6 }, max: 3,
      desc: '센서·예지보전 레퍼런스가 많다. 데이터가 쌓인 설비에서 강하다.', weak: ['tacit', 'hitl'] },
    c_pub: { name: '공공 범용 LLM 사업자', short: '범용 LLM', str: 56, from: 9, dom: { etc: 0.9, steel: 0.6, auto: 0.6, def: 0.3, semi: 0.6 }, grp: { A: 0.6, B: 1, C: 0.7 }, prod: { rag: 1, harness: 0.6 }, max: 3,
      desc: '범용 RAG 플랫폼을 낮은 가격에 제안한다.', weak: ['partner', 'asset', 'onprem'] },
    c_glob: { name: '글로벌 온톨로지 플랫폼', short: '글로벌 온톨로지', str: 80, from: 14, dom: { steel: 0.9, semi: 0.9, ship: 0.8, auto: 0.6, def: 0.25 }, grp: { A: 1, B: 0.2, C: 0 }, prod: { equip: 0.8, quality: 0.8, process: 0.7 }, max: 2,
      desc: '온톨로지 브랜드와 대기업 본사 레퍼런스가 강점. 가격이 높고 구축이 길다.', weak: ['autodesign', 'price', 'onprem'] },
    c_vlm: { name: '도면 AI 스타트업', short: '도면 AI', str: 56, from: 18, dom: { def: 0.6, ship: 0.9, nuc: 0.8, auto: 0.7 }, grp: { A: 0.5, B: 0.8, C: 1 }, prod: { fai: 0.9, mto: 1, vlmx: 0.9 }, max: 3,
      desc: '도면 인식 정확도 데모로 빠르게 치고 들어온다.', weak: ['hitl', 'chain', 'defref'] },
  };

  // 대응 전략 카드 (전략 시트·영업전략의 차별화 요소)
  AX.CARDS = {
    onprem: { name: '폐쇄망 온프레미스 자체 LLM', desc: '방산·반도체 보안 요건. 외부 클라우드 없이 구축' },
    defref: { name: '국방·방산 레퍼런스', desc: 'LIG넥스원·영풍전자 수행 실적, 방산 규격 이해' },
    exec: { name: '센터장 동행 경영진 보고', desc: '의사결정권자 직접 설득. 결재 필요', need: 'sponsor' },
    tacit: { name: '암묵지 온톨로지', desc: '데이터가 없는 숙련자 판단을 관계와 규칙으로 전환' },
    hitl: { name: 'HITL 검증', desc: '불확실 항목만 사람에게, 판정·확정은 사람' },
    partner: { name: '클라우드 파트너 공동상품', desc: '플랫폼 = 네이버클라우드/메가존, 온톨로지 = 코난. 제휴 결재 필요', need: 'partner' },
    asset: { name: '온톨로지·검수 이력의 고객 자산화', desc: '모델은 바뀌어도 온톨로지와 검수 이력은 고객 자산으로 남는다' },
    autodesign: { name: '온톨로지 자동 설계', desc: 'LLM이 초안, 담당자가 확정 — 구축 기간과 비용 단축' },
    price: { name: '표준 가격 패키지', desc: '구축 Standard 2억 · Pro 3.5억 · Ent 7억' },
    govplan: { name: '공고 전 계획서 공동 작성', desc: '기획 단계에서 수요기업과 과제를 함께 만든다' },
    refpack: { name: '영풍전자 표준 팩', desc: '고장탐구 에이전트 구축 사례를 표준 산출물로 제시' },
    kpi: { name: '업무 개선 효과 KPI', desc: '플랫폼이 아닌 업무 하나의 개선 효과로 검증' },
    pocdeduct: { name: '유상 PoC 50% 공제', desc: '유상 PoC 5천만, 본계약 시 50% 공제' },
    chain: { name: '원청–협력사 공통 양식', desc: 'KAI 과제를 협력사 공통 양식으로 만들어 반복 납품' },
  };

  // 행사 (비용 시트). w = 개최 주
  AX.SEMINARS = [
    { k: 'sem_pohang', name: '포항 제조AX 세미나', w: 3, cost: 12, site: 'pohang', doms: ['steel'] },
    { k: 'sem_aw', name: 'AW 스마트공장·자동화산업전(코엑스)', w: 10, cost: 10, site: 'seoul', doms: ['auto', 'semi', 'etc'] },
    { k: 'sem_suncheon', name: '순천 제조AX 세미나', w: 12, cost: 12, site: 'jeonnam', doms: ['steel', 'etc'] },
    { k: 'sem_geoje', name: '거제 제조AX 세미나', w: 20, cost: 12, site: 'geoje', doms: ['ship'] },
    { k: 'sem_gn', name: '경남 제조AX 세미나', w: 41, cost: 12, site: 'changwon', doms: ['def', 'nuc'] },
    { k: 'sem_smatof', name: 'The Next AI x SMATOF(CECO)', w: 43, cost: 10, site: 'changwon', doms: ['def', 'nuc', 'auto'] },
  ];
  AX.BUDGET = 133; // 기타 비용계획 합계(센터 운영비 65 포함)

  AX.STAGES = ['접점', '진단', '과제 정의', '재원 확인', '계약 합의', '수주'];
  AX.GRADES = ['-', 'D', 'C', 'B', 'A', '수주'];
  AX.GRADE_P = [0.03, 0.1, 0.3, 0.5, 0.7, 1]; // 사업계획 등급 확률
  AX.ACTIONS = {
    diag: { name: '1:1 진단', ap: 1, tech: 0 }, define: { name: '과제 정의 워크숍', ap: 2, tech: 1 },
    apply: { name: '지원사업 계획서 공동 작성', ap: 2, tech: 1 }, budget: { name: '예산 확보 지원', ap: 2, tech: 0 },
    propose: { name: '제안·PoC 시연', ap: 2, tech: 2 }, close: { name: '계약 협상', ap: 2, tech: 0 },
    counter: { name: '경쟁 대응', ap: 1, tech: 0 }, rel: { name: '관계 유지', ap: 1, tech: 0 }, contact: { name: '접점 확보', ap: 1, tech: 0 },
    seminar: { name: '세미나 운영', ap: 3, tech: 0 },
  };
  AX.REPS = { 1: { name: '영업대표 ALPHA', area: '방산제조·철강 / 아웃바운드' }, 2: { name: '영업대표 BRAVO', area: '자동차부품·인콜' } };
  // 밸런스 계수(가정). sim.mjs 로 점검한다.
  AX.TUNE = { gain: 24, gate: [0.86, 0.72, 0.5, 0.64, 0.7], waitA: 4, waitB: 3, compEntry: 0.085, tfPow: 0.3, gov: -0.04, event: 0.24, yearEndW: 34, yearEnd: 0.28, newPen: 0.16, bigComp: 2.3, scope: [0.3, 0.65] };
  AX.LEVELS = [
    [0, '영업대표'], [800, '선임 영업대표'], [2000, '수석 영업대표'], [3600, '에이스'], [5600, '지역 총괄'], [8000, '톱 세일즈'], [11000, '레전드'],
  ];
})(typeof window !== 'undefined' ? window : globalThis);
