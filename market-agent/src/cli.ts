// 서버 없이 리포트를 한 번 만든다:  npm run report
import { join } from 'node:path';
import { config } from './config.js';
import { runDaily } from './pipeline.js';
import { get } from './db.js';

const r = await runDaily('manual');
const rep = get<{ file_name: string; item_count: number; mail_status: string }>('SELECT file_name, item_count, mail_status FROM reports WHERE id=?', r!.reportId);
console.log(`리포트 생성: ${join(config.reportsDir, rep!.file_name)} (신규 ${rep!.item_count}건)`);
if (rep!.mail_status) console.log(`메일: ${rep!.mail_status}`);
