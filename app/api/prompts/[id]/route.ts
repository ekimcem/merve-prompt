import { NextResponse } from "next/server";
import { deleteRecord, updateNotes, toggleStar, updateScore } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

function parseId(raw: string) {
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const numId = parseId((await params).id);
  if (!numId) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const count = await deleteRecord(numId);
  if (count === 0) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({ deleted: numId });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const numId = parseId((await params).id);
  if (!numId) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const body = await req.json();

  if (typeof body.notes === "string" || body.notes === null) {
    await updateNotes(numId, body.notes || null);
  }

  if (typeof body.starred === "boolean") {
    await toggleStar(numId, body.starred);
  }

  if (typeof body.score === "number" || body.score === null) {
    await updateScore(numId, body.score);
  }

  return NextResponse.json({ ok: true });
}
