import { NextResponse } from "next/server";
import { getAllEssays, insertEssay, deleteEssay } from "@/lib/db";

export async function GET() {
  const essays = await getAllEssays();
  return NextResponse.json(essays);
}

export async function POST(req: Request) {
  const body = await req.json();
  const title: string = body.title?.trim();
  const question: string = body.question?.trim();
  const answer: string = body.answer?.trim();
  const teacherFeedback: string | null = body.teacher_feedback?.trim() || null;

  if (!title || !question || !answer) {
    return NextResponse.json({ error: "title, question, and answer are required" }, { status: 400 });
  }

  const id = await insertEssay(title, question, answer, teacherFeedback);
  return NextResponse.json({ id });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  const count = await deleteEssay(id);
  if (count === 0) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({ deleted: id });
}
