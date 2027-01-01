// 서버 없이 리포트를 한 번 만든다:  npm run report
import { join } from 'node:path';
import { config } from './config.js';
import { runDaily } from './pipeline.js';
import { loadSettings } from './settings.js';
import { get } from './db.js';

loadSettings();
const r = await runDaily('manual');
const rep = get<{ file_name: string; item_count: number; mail_status: string; pdf_file: string; xlsx_file: string }>('SELECT file_name, item_count, mail_status, pdf_file, xlsx_file FROM reports WHERE id=?', r!.reportId);
console.log(`리포트 생성: ${join(config.reportsDir, rep!.file_name)} (신규 ${rep!.item_count}건)`);
console.log(rep!.pdf_file ? `PDF: ${join(config.reportsDir, rep!.pdf_file)}` : 'PDF: 생성되지 않음');
console.log(rep!.xlsx_file ? `엑셀: ${join(config.reportsDir, rep!.xlsx_file)}` : '엑셀: 생성되지 않음');
if (rep!.mail_status) console.log(`메일: ${rep!.mail_status}`);
