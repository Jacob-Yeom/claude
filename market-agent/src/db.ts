import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { config } from './config.js';

export const db = new DatabaseSync(join(config.dataDir, 'market-agent.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT '회사',
  homepage_url TEXT NOT NULL DEFAULT '',
  news_url TEXT NOT NULL DEFAULT '',
  aliases TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  source TEXT NOT NULL,           -- news | naver_news | blog | cafe | homepage
  category TEXT NOT NULL,         -- news(동정) | people(인사)
  title TEXT NOT NULL,
  title_key TEXT NOT NULL,
  url TEXT NOT NULL,
  snippet TEXT NOT NULL DEFAULT '',
  publisher TEXT NOT NULL DEFAULT '',
  published_at TEXT,
  collected_at TEXT NOT NULL,
  is_baseline INTEGER NOT NULL DEFAULT 0,  -- 최초 수집 시 기준선(리포트 제외)
  relevant INTEGER NOT NULL DEFAULT 1,     -- LLM이 무관하다고 본 자료는 0
  UNIQUE(customer_id, url)
);
CREATE INDEX IF NOT EXISTS idx_items_cust ON items(customer_id, collected_at);

CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  dept TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'candidate',  -- candidate(자동 추출, 미확인) | confirmed(사용자 확정)
  note TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(customer_id, name)
);

CREATE TABLE IF NOT EXISTS people_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,       -- 신규 식별 | 직함 변경 감지 | 인사 동정 | 언급
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(person_id, item_id, event_type)
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  trigger TEXT NOT NULL,
  llm_used INTEGER NOT NULL,
  item_count INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  html TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL,           -- running | ok | error
  detail TEXT NOT NULL DEFAULT ''
);
`);

// 대상 분류(고객·경쟁사 등). 기존에 등록된 대상은 '고객'으로 둔다.
export const RELATIONS = ['고객', '잠재고객', '경쟁사', '협력사', '기타'] as const;
if (!(db.prepare(`PRAGMA table_info(customers)`).all() as { name: string }[]).some((c) => c.name === 'relation'))
  db.exec(`ALTER TABLE customers ADD COLUMN relation TEXT NOT NULL DEFAULT '고객'`);
export const relationOrder = (r: string) => { const i = (RELATIONS as readonly string[]).indexOf(r); return i < 0 ? RELATIONS.length : i; };

// 기존 DB에 새 컬럼 추가(유사 기사 묶음의 대표 자료 id)
if (!(db.prepare(`PRAGMA table_info(items)`).all() as { name: string }[]).some((c) => c.name === 'group_id'))
  db.exec('ALTER TABLE items ADD COLUMN group_id INTEGER');

if (!(db.prepare(`PRAGMA table_info(reports)`).all() as { name: string }[]).some((c) => c.name === 'kind'))
  db.exec(`ALTER TABLE reports ADD COLUMN kind TEXT NOT NULL DEFAULT 'daily'`);
for (const col of ['email_html', 'email_subject', 'mail_status', 'pdf_file', 'xlsx_file', 'data_json'])
  if (!(db.prepare(`PRAGMA table_info(reports)`).all() as { name: string }[]).some((c) => c.name === col))
    db.exec(`ALTER TABLE reports ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);

export interface Customer {
  id: number; name: string; type: string; relation: string; homepage_url: string; news_url: string;
  aliases: string; memo: string; active: number; created_at: string;
}
export interface Item {
  id: number; customer_id: number; source: string; category: string; title: string;
  title_key: string; url: string; snippet: string; publisher: string;
  published_at: string | null; collected_at: string; is_baseline: number; relevant: number; group_id: number | null;
}
export interface Person {
  id: number; customer_id: number; name: string; title: string; dept: string;
  status: string; note: string; source_url: string; created_at: string; updated_at: string;
}

export const all = <T>(sql: string, ...p: any[]) => db.prepare(sql).all(...p) as T[];
export const get = <T>(sql: string, ...p: any[]) => db.prepare(sql).get(...p) as T | undefined;
export const run = (sql: string, ...p: any[]) => db.prepare(sql).run(...p);
export const nowIso = () => new Date().toISOString();
