-- Local SQLite — referans şema (npm run eval:parts açılışta aynı tabloyu CREATE IF NOT EXISTS ile kurar).
-- Elle sıfırdan kurmak için: sqlite3 data/local.db < data/schema.sql

CREATE TABLE IF NOT EXISTS records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  prompt TEXT NOT NULL,
  output TEXT NOT NULL,
  parts_index INTEGER,
  parts_prompt TEXT,
  prompt_tag TEXT,
  alignment_covered TEXT,
  alignment_missing TEXT,
  alignment_extra TEXT,
  alignment_count_covered INTEGER,
  alignment_count_missing INTEGER,
  alignment_count_extra INTEGER,
  alignment_error TEXT
);
