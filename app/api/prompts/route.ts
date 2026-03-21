import { getNextPartsIndex, getEssayTask, insertRecord, updateAlignment, updateAlignmentError } from "@/lib/db";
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

        const partsIndex = await getNextPartsIndex();
        const task = getEssayTask();
        const fullPrompt = `## Writing task (question)\n${task.question}\n\n## Student essay\n${task.answer}\n\n## Your task\n${prompt}`;

        send("step", { step: "eval", message: "Running essay evaluation (GPT-5 Mini)…" });
        const aiOutput = await runEval(prompt);

        send("step", { step: "save", message: "Saving to database…" });
        const id = await insertRecord(fullPrompt, aiOutput, partsIndex, prompt, tag.toUpperCase());

        send("step", { step: "align", message: "Running teacher alignment…" });
        let coveragePct: number | null = null;
        try {
          const result = await runAlignment(aiOutput);
          await updateAlignment(
            id,
            JSON.stringify(result.covered),
            JSON.stringify(result.missing),
            JSON.stringify(result.extra),
            result.covered.length,
            result.missing.length,
            result.extra.length,
          );
          const total = result.covered.length + result.missing.length;
          coveragePct = total > 0 ? Math.round((result.covered.length / total) * 100) : null;
        } catch (alignErr) {
          const msg = alignErr instanceof Error ? alignErr.message : String(alignErr);
          await updateAlignmentError(id, msg);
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
