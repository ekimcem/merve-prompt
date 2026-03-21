import { getNextPartsIndex, getEssayTask, getTeacherReference, insertRecord, updateAlignment, updateAlignmentError, getEssayById } from "@/lib/db";
import { runEvalWithEssay, runAlignmentWithRef } from "@/lib/ai";

export async function POST(req: Request) {
  const body = await req.json();
  const prompt: string = body.prompt?.trim();
  const tag: string = body.tag?.trim() || "CUSTOM";
  const essayId: number | null = body.essay_id ?? null;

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

        let question: string;
        let answer: string;
        let teacherFeedback: string | null = null;

        if (essayId) {
          const essay = await getEssayById(essayId);
          if (!essay) throw new Error("Essay not found");
          question = essay.question;
          answer = essay.answer;
          teacherFeedback = essay.teacher_feedback;
        } else {
          const task = getEssayTask();
          question = task.question;
          answer = task.answer;
        }

        const fullPrompt = `## Writing task (question)\n${question}\n\n## Student essay\n${answer}\n\n## Your task\n${prompt}`;

        send("step", { step: "eval", message: "Running essay evaluation (GPT-5 Mini)…" });
        const aiOutput = await runEvalWithEssay(prompt, question, answer);

        send("step", { step: "save", message: "Saving to database…" });
        const id = await insertRecord(fullPrompt, aiOutput, partsIndex, prompt, tag.toUpperCase(), essayId);

        send("step", { step: "align", message: "Running teacher alignment…" });
        let coveragePct: number | null = null;
        try {
          const teacherRef = teacherFeedback ?? getTeacherReference();
          const result = await runAlignmentWithRef(aiOutput, teacherRef);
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
