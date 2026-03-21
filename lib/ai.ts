import { generateText, Output } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { readFileSync } from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");

const ALIGNMENT_SYSTEM = `You compare AI-generated essay feedback to a teacher's reference feedback.

1) Treat the teacher text as ground truth. Split it into distinct findings: each concrete issue, correction pair, or explicit strength. Section headers (e.g. "INTRO PARAGRAPH") are not findings by themselves.

2) covered: Each teacher finding that the AI feedback substantially addresses (same issue or praise; wording may differ).

3) missing: Teacher findings with no clear counterpart in the AI feedback.

4) extra: Specific points the AI raises that are not reflected in the teacher reference (including possible hallucinations or overreach).

Be concise: each array item one short sentence or phrase identifying the finding. Do not copy entire paragraphs.`;

const AlignmentSchema = z.object({
  covered: z.array(z.string()),
  missing: z.array(z.string()),
  extra: z.array(z.string()),
});

export type AlignmentResult = z.infer<typeof AlignmentSchema>;

function getEssayTask() {
  const raw = readFileSync(path.join(DATA_DIR, "essay-task.json"), "utf-8");
  return JSON.parse(raw) as { question: string; answer: string };
}

function getTeacherReference() {
  return readFileSync(path.join(DATA_DIR, "teacher-feedback-reference.md"), "utf-8");
}

export async function runEval(promptText: string): Promise<string> {
  const task = getEssayTask();
  const userMessage = `## Writing task (question)\n${task.question}\n\n## Student essay\n${task.answer}\n\n## Your task\n${promptText}`;

  const result = await generateText({
    model: openai("gpt-5-mini"),
    prompt: userMessage,
  });

  return result.text;
}

export async function runAlignment(aiOutput: string): Promise<AlignmentResult> {
  const teacherRef = getTeacherReference();
  const userMessage = `## Teacher reference feedback (ground truth)\n${teacherRef}\n\n## AI feedback to score\n${aiOutput}`;

  const result = await generateText({
    model: openai("gpt-5-mini"),
    system: ALIGNMENT_SYSTEM,
    prompt: userMessage,
    experimental_output: Output.object({ schema: AlignmentSchema }),
  });

  return AlignmentSchema.parse(result.experimental_output);
}
