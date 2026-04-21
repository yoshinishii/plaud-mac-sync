import Database from "better-sqlite3";
import { ensureAppDir } from "../config/loader.js";
import { DB_PATH } from "../utils/paths.js";
import { SCHEMA_SQL } from "./schema.js";

export interface ProcessedFileRecord {
  file_id: string;
  plaud_title: string | null;
  generated_title: string;
  recorded_at: string; // ISO8601
  duration_seconds: number | null;
  saved_path: string;
  file_size_bytes: number;
  processed_at: string; // ISO8601
  transcript_hash: string | null;
  raw_metadata: string | null;
}

export type NewProcessedFile = Omit<ProcessedFileRecord, "processed_at"> & {
  processed_at?: string;
};

export class DB {
  private readonly db: Database.Database;

  constructor(dbPath = DB_PATH) {
    ensureAppDir();
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SCHEMA_SQL);
  }

  close(): void {
    this.db.close();
  }

  isProcessed(fileId: string): boolean {
    const row = this.db
      .prepare("SELECT 1 FROM processed_files WHERE file_id = ? LIMIT 1")
      .get(fileId);
    return !!row;
  }

  listProcessedIds(): Set<string> {
    const rows = this.db.prepare("SELECT file_id FROM processed_files").all() as Array<{
      file_id: string;
    }>;
    return new Set(rows.map((r) => r.file_id));
  }

  markProcessed(file: NewProcessedFile): void {
    const now = file.processed_at ?? new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO processed_files
          (file_id, plaud_title, generated_title, recorded_at, duration_seconds,
           saved_path, file_size_bytes, processed_at, transcript_hash, raw_metadata)
         VALUES
          (@file_id, @plaud_title, @generated_title, @recorded_at, @duration_seconds,
           @saved_path, @file_size_bytes, @processed_at, @transcript_hash, @raw_metadata)`,
      )
      .run({ ...file, processed_at: now });
  }

  listRecent(limit = 20): ProcessedFileRecord[] {
    return this.db
      .prepare("SELECT * FROM processed_files ORDER BY processed_at DESC LIMIT ?")
      .all(limit) as ProcessedFileRecord[];
  }

  startSyncRun(): number {
    const info = this.db
      .prepare("INSERT INTO sync_runs (started_at) VALUES (?)")
      .run(new Date().toISOString());
    return Number(info.lastInsertRowid);
  }

  finishSyncRun(id: number, opts: { exitCode: number; newFiles: number; errorMessage?: string }): void {
    this.db
      .prepare(
        `UPDATE sync_runs
            SET finished_at = ?, exit_code = ?, new_files = ?, error_message = ?
          WHERE id = ?`,
      )
      .run(
        new Date().toISOString(),
        opts.exitCode,
        opts.newFiles,
        opts.errorMessage ?? null,
        id,
      );
  }
}
