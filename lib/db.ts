import Database from "better-sqlite3";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = process.env.DATABASE_PATH || path.join(DATA_DIR, "local.db");

function ensureDb(dbPath: string): void {
  const dir = path.dirname(dbPath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

  if (!existsSync(dbPath)) {
    const db = new Database(dbPath);
    const schema = readFileSync(path.join(DATA_DIR, "schema.sql"), "utf-8");
    db.exec(schema);
    db.pragma("journal_mode = WAL");
    db.close();
  }
}

let _readDb: Database.Database | null = null;
let _writeDb: Database.Database | null = null;

function getDb() {
  if (!_readDb) {
    ensureDb(DB_PATH);
    _readDb = new Database(DB_PATH, { readonly: true });
  }
  return _readDb;
}

export function getWriteDb() {
  if (!_writeDb) {
    ensureDb(DB_PATH);
    _writeDb = new Database(DB_PATH);
    _writeDb.pragma("journal_mode = WAL");
  }
  return _writeDb;
}

export type RecordRow = {
  id: number;
  created_at: string;
  parts_index: number | null;
  parts_prompt: string | null;
  prompt_tag: string | null;
  output: string;
  alignment_covered: string | null;
  alignment_missing: string | null;
  alignment_extra: string | null;
  alignment_count_covered: number | null;
  alignment_count_missing: number | null;
  alignment_count_extra: number | null;
  alignment_error: string | null;
};

export function getAllRecords(): RecordRow[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT
        id, created_at, parts_index, parts_prompt, prompt_tag, output,
        alignment_covered, alignment_missing, alignment_extra,
        alignment_count_covered, alignment_count_missing, alignment_count_extra,
        alignment_error
      FROM records
      ORDER BY parts_index ASC, id ASC`,
    )
    .all() as RecordRow[];
}

export type EssayTask = {
  question: string;
  answer: string;
};

export function getEssayTask(): EssayTask {
  const p = path.join(DATA_DIR, "essay-task.json");
  return JSON.parse(readFileSync(p, "utf-8")) as EssayTask;
}

export function getTeacherReference(): string {
  return readFileSync(path.join(DATA_DIR, "teacher-feedback-reference.md"), "utf-8");
}

export function getNextPartsIndex(): number {
  const db = getDb();
  const row = db.prepare("SELECT MAX(parts_index) as m FROM records").get() as { m: number | null };
  return (row.m ?? 0) + 1;
}

export function getRecordById(id: number): RecordRow | undefined {
  const db = getDb();
  return db
    .prepare(
      `SELECT
        id, created_at, parts_index, parts_prompt, prompt_tag, output,
        alignment_covered, alignment_missing, alignment_extra,
        alignment_count_covered, alignment_count_missing, alignment_count_extra,
        alignment_error
      FROM records
      WHERE id = ?`,
    )
    .get(id) as RecordRow | undefined;
}
