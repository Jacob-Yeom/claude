import cron, { type ScheduledTask } from 'node-cron';
import { config } from './config.js';
import { hasScheduledReportToday, runDaily } from './pipeline.js';
import { runWeekly, weeklyDue } from './weekly.js';

let task: ScheduledTask | null = null;
let logger: (msg: string) => void = () => {};

/** 화면에서 리포트 시각을 바꿨을 때 예약을 다시 건다(보충 실행은 하지 않는다). */
export function reschedule() {
  startScheduler(logger, false);
  logger(`자동 리포트 시각 변경: ${config.reportCron}`);
}

/** 매일 정해진 시각(기본 07:00 KST)에 리포트를 만든다. */
export function startScheduler(log: (msg: string) => void, catchUp = true) {
  logger = log;
  task?.stop();
  // 주간 리포트는 지정 요일의 일일 리포트가 끝난 직후에 만든다(그날 수집분까지 묶음 정보가 반영된 뒤).
  const weekly = () => {
    if (!weeklyDue()) return;
    runWeekly('schedule').then((r) => r && log(`주간 리포트 생성 완료 (#${r.reportId})`)).catch((e) => log(`주간 리포트 실패: ${e.message}`));
  };
  if (!cron.validate(config.reportCron)) throw new Error(`REPORT_CRON 형식 오류: ${config.reportCron}`);
  task = cron.schedule(config.reportCron, () => {
    runDaily('schedule').then((r) => log(r ? `자동 리포트 생성 완료 (#${r.reportId})` : '이미 실행 중이라 건너뜀'))
      .catch((e) => log(`자동 리포트 실패: ${e.message}`)).then(weekly);
  }, { timezone: config.timezone });

  // PC가 예약 시각에 꺼져 있었다면, 켜진 직후 그날 리포트를 보충 생성한다.
  const [min, hour] = config.reportCron.split(/\s+/).map(Number);
  if (catchUp && Number.isInteger(min) && Number.isInteger(hour)) {
    const now = new Date().toLocaleTimeString('en-GB', { timeZone: config.timezone, hour12: false });
    const [h, m] = now.split(':').map(Number);
    if (h * 60 + m > hour * 60 + min && !hasScheduledReportToday()) {
      log('오늘 예약 리포트가 없어 지금 보충 생성합니다.');
      runDaily('catchup').catch((e) => log(`보충 리포트 실패: ${e.message}`)).then(weekly);
    } else weekly();
  }
}
