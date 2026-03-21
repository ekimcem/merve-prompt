import postgres from "postgres";
import { readFileSync } from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve(process.cwd(), "data");

const sql = postgres(process.env.DATABASE_URL!, {
  max: 10,
  idle_timeout: 20,
  connect_timeout: 10,
});

export async function ensureSchema() {
  await sql`
    CREATE TABLE IF NOT EXISTS records (
      id SERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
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
    )
  `;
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

export async function getAllRecords(): Promise<RecordRow[]> {
  await ensureSchema();
  const rows = await sql`
    SELECT
      id, created_at::text, parts_index, parts_prompt, prompt_tag, output,
      alignment_covered, alignment_missing, alignment_extra,
      alignment_count_covered, alignment_count_missing, alignment_count_extra,
      alignment_error
    FROM records
    ORDER BY parts_index ASC, id ASC
  `;
  return rows as unknown as RecordRow[];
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

export async function getNextPartsIndex(): Promise<number> {
  const [row] = await sql`SELECT COALESCE(MAX(parts_index), 0) AS m FROM records`;
  return (row.m as number) + 1;
}

export async function insertRecord(
  prompt: string,
  output: string,
  partsIndex: number,
  partsPrompt: string,
  promptTag: string,
): Promise<number> {
  const [row] = await sql`
    INSERT INTO records (prompt, output, parts_index, parts_prompt, prompt_tag)
    VALUES (${prompt}, ${output}, ${partsIndex}, ${partsPrompt}, ${promptTag})
    RETURNING id
  `;
  return row.id as number;
}

export async function updateAlignment(
  id: number,
  covered: string,
  missing: string,
  extra: string,
  countCovered: number,
  countMissing: number,
  countExtra: number,
) {
  await sql`
    UPDATE records SET
      alignment_covered = ${covered},
      alignment_missing = ${missing},
      alignment_extra = ${extra},
      alignment_count_covered = ${countCovered},
      alignment_count_missing = ${countMissing},
      alignment_count_extra = ${countExtra},
      alignment_error = NULL
    WHERE id = ${id}
  `;
}

export async function updateAlignmentError(id: number, error: string) {
  await sql`UPDATE records SET alignment_error = ${error} WHERE id = ${id}`;
}

export async function deleteRecord(id: number): Promise<number> {
  const result = await sql`DELETE FROM records WHERE id = ${id}`;
  return result.count;
}
