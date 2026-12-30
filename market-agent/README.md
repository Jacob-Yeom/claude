# 시장분석 Agent (고객 동정 모니터링)

타깃 고객(회사·기관)을 등록해 두면 매일 아침 7시에 인터넷 공개 자료를 수집해 고객별 동정 리포트를 만든다.

## 기능

| 요구사항 | 구현 |
|---|---|
| 1. 타깃 고객 등록 | [고객] 탭 — 고객명, 구분(회사/기관), 별칭, 홈페이지, 공지·보도자료 주소, 관심사항 |
| 2. 고객 동정 수집·정리 | 뉴스(Google 뉴스 RSS), 뉴스·블로그·카페(네이버 검색 오픈API), 홈페이지 새 글 → 고객별 요약 + 원문 목록 |
| 2-1. 유사 기사 묶기 | 같은 사건을 다룬 기사를 제목 유사도로 묶어 대표 1건 + '외 N건'으로 표시(펼치면 전체 원문). AI 요약에도 묶음 단위로 전달 |
| 3. 인물 동정 | 보도에 나온 이름·직함·인사 동정을 추출해 '후보'로 등록 → 사용자가 '확정' → 확정 인물은 매일 이름으로 추가 검색 |
| 4. 매일 07:00 자동 리포트 | 서버가 켜져 있으면 07:00(한국시간)에 자동 생성. 그 시각에 PC가 꺼져 있었으면 켠 직후 보충 생성 |
| 5. 참고 사이트 | Salesforce의 고객–인물–활동 이력 구조, Similarweb의 추이 그래프(언급량)를 화면 구성에 참고. 두 서비스와의 연동은 없음(유료) |

## 설계 원칙

- **유료 서비스 미사용.** Google 뉴스 RSS(키 불필요), 네이버 검색 오픈API(무료 키), 로컬 Ollama만 쓴다.
- **근거 우선.** AI 요약의 모든 문장은 원문 번호 `[n]`를 달고, 근거 번호가 없는 문장은 버린다. 자료에 이름이 없는 인물도 버린다.
- **사람이 확정.** AI가 뽑은 인물은 '후보'일 뿐이며, 직함이 달라 보여도 자동으로 덮어쓰지 않고 '직함 변경 감지'로 알린다.
- **인물 정보 범위.** 공개 보도에 나온 직함·인사 동정만 다룬다. 연락처·개인 SNS 등은 수집하지 않는다.
- **정직한 표시.** 수집하지 못한 출처(키 미설정, 접속 실패)와 AI 미사용 여부를 리포트에 그대로 표시한다.

## 설치 (PowerShell)

Node.js 22.13 이상이 필요하다.

```powershell
node -v                      # v22.13 이상인지 확인
cd market-agent
npm install
Copy-Item .env.example .env  # 설정 파일 생성
notepad .env                 # 필요한 값만 수정
```

### 선택 설정

- **AI 요약(Ollama)**: `ollama pull qwen3.5:9b` 후 Ollama를 실행해 둔다. 꺼져 있으면 요약 없이 원문 목록만 리포트한다.
- **블로그·카페 수집**: <https://developers.naver.com> 에서 애플리케이션을 등록(검색 API 선택, 무료)하고 `.env`의 `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`에 넣는다.

## 실행 (PowerShell)

```powershell
npm start
```

브라우저에서 <http://127.0.0.1:3100> 을 연다.

1. [고객] 탭에서 고객을 등록한다.
2. [지금 수집·리포트]를 눌러 바로 확인하거나, 켜 둔 채로 다음 날 07:00 리포트를 기다린다.
3. [인물] 탭에서 자동 추출된 후보를 확인해 '확정'한다.

리포트는 화면의 [리포트] 탭과 `reports\report-날짜-시각.html` 파일로 남는다.

서버 없이 한 번만 만들려면 다음을 실행한다.

```powershell
npm run report
```

### PC를 켤 때 자동으로 시작하기

```powershell
$dir = (Get-Location).Path
$action  = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c npm start" -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName "MarketAgent" -Action $action -Trigger $trigger
```

## 알아 둘 제한

- 날짜가 없는 출처(카페·홈페이지)는 첫 수집분을 기준선으로만 저장하고, 그 뒤 새로 생긴 글만 리포트에 올린다.
- 자바스크립트로 목록을 그리는 홈페이지는 새 글을 읽지 못한다. 이 경우 공지·보도자료 페이지 주소를 따로 넣어 본다.
- 고객명이 일반 명사이거나 동명 조직이 있으면 무관한 기사가 섞인다. AI 요약을 쓰면 '관련성 낮음'으로 표시된다.
- 유사 기사 묶기는 제목만 비교하며, 다른 사건을 잘못 합치지 않도록 보수적으로 잡았다. 표현이 많이 다른 같은 사건 기사는 따로 남을 수 있다. 기준값은 `src/cluster.ts`의 `SIM_THRESHOLD`(기본 0.45, 낮출수록 더 많이 묶임)다.
- Ollama 없이 쓰는 규칙 기반 인물 추출은 "홍길동 대표", "대표에 홍길동" 형태만 잡으며 오탐이 있을 수 있다.
- Similarweb식 웹 트래픽 수치는 무료로 얻을 수 없어 제공하지 않는다. 그래프는 수집된 자료 건수다.

## 테스트

```powershell
npm test
```

모의 서버로 수집 → 요약 → 인물 후보 → 리포트 전 과정을 검증한다.

## 구조

```
src/collectors/   출처별 수집기 (googleNews, naver, homepage)
src/cluster.ts    유사 기사 묶기 (제목 글자쌍 유사도 + 금액·수량 일치)
src/analyze.ts    AI 요약·인물 추출과 출력 검증
src/people.ts     인물 DB 반영 (후보 등록, 직함 변경 감지)
src/report.ts     리포트 HTML 생성
src/pipeline.ts   수집 → 분석 → 리포트 일괄 실행
src/scheduler.ts  07:00 예약 실행, 보충 실행
src/server.ts     웹 화면용 API
public/           웹 화면
data/             SQLite DB (자동 생성)
reports/          리포트 HTML (자동 생성)
```
