import { getWriteDb, getNextPartsIndex, getEssayTask } from "@/lib/db";
import { runEval, runAlignment } from "@/lib/ai";

export async function POST(req: Request) {
  const body = await req.json();
  const prompt: string = body.prompt?.trim();
  const tag: string = body.tag?.trim() || "CUSTOM";

  if (!prompt) {
    return Response.json({ error: "prompt is required" }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
        send("step", { step: "prepare", message: "Preparing prompt…" });

        const db = getWriteDb();
        const partsIndex = getNextPartsIndex();
        const task = getEssayTask();
        const fullPrompt = `## Writing task (question)\n${task.question}\n\n## Student essay\n${task.answer}\n\n## Your task\n${prompt}`;

        send("step", { step: "eval", message: "Running essay evaluation (GPT-5 Mini)…" });
        const aiOutput = await runEval(prompt);

        send("step", { step: "save", message: "Saving to database…" });
        const insertStmt = db.prepare(
          "INSERT INTO records (prompt, output, parts_index, parts_prompt, prompt_tag) VALUES (?, ?, ?, ?, ?)",
        );
        const info = insertStmt.run(fullPrompt, aiOutput, partsIndex, prompt, tag.toUpperCase());
        const id = info.lastInsertRowid as number;

        send("step", { step: "align", message: "Running teacher alignment…" });
        let coveragePct: number | null = null;
        try {
          const result = await runAlignment(aiOutput);
          db.prepare(`UPDATE records SET
            alignment_covered = ?, alignment_missing = ?, alignment_extra = ?,
            alignment_count_covered = ?, alignment_count_missing = ?, alignment_count_extra = ?,
            alignment_error = NULL
          WHERE id = ?`).run(
            JSON.stringify(result.covered), JSON.stringify(result.missing), JSON.stringify(result.extra),
            result.covered.length, result.missing.length, result.extra.length, id,
          );
          const total = result.covered.length + result.missing.length;
          coveragePct = total > 0 ? Math.round((result.covered.length / total) * 100) : null;
        } catch (alignErr) {
          const msg = alignErr instanceof Error ? alignErr.message : String(alignErr);
          db.prepare("UPDATE records SET alignment_error = ? WHERE id = ?").run(msg, id);
          send("step", { step: "align_error", message: `Alignment error: ${msg}` });
        }

        send("done", { id, parts_index: partsIndex, tag: tag.toUpperCase(), coverage: coveragePct });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        send("error", { message: msg });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
