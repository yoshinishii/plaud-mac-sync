// SPEC.md セクション 3 のスキーマ。CREATE IF NOT EXISTS で運用する。

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS processed_files (
  file_id           TEXT PRIMARY KEY,
  plaud_title       TEXT,
  generated_title   TEXT NOT NULL,
  recorded_at       TEXT NOT NULL,
  duration_seconds  INTEGER,
  saved_path        TEXT NOT NULL,
  file_size_bytes   INTEGER NOT NULL,
  processed_at      TEXT NOT NULL,
  transcript_hash   TEXT,
  raw_metadata      TEXT
);

CREATE INDEX IF NOT EXISTS idx_processed_at ON processed_files(processed_at);
CREATE INDEX IF NOT EXISTS idx_recorded_at ON processed_files(recorded_at);

CREATE TABLE IF NOT EXISTS sync_runs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  exit_code     INTEGER,
  new_files     INTEGER DEFAULT 0,
  error_message TEXT
);
`;
