import { NextResponse } from "next/server";
import { bulkDelete, bulkUpdateTag, bulkUpdateScore } from "@/lib/db";

export async function POST(req: Request) {
  const body = await req.json();
  const ids: number[] = body.ids;
  const action: string = body.action;

  if (!Array.isArray(ids) || ids.length === 0) {
    return NextResponse.json({ error: "ids required" }, { status: 400 });
  }

  if (action === "delete") {
    const count = await bulkDelete(ids);
    return NextResponse.json({ deleted: count });
  }

  if (action === "tag" && typeof body.value === "string") {
    await bulkUpdateTag(ids, body.value.toUpperCase());
    return NextResponse.json({ ok: true });
  }

  if (action === "score" && (typeof body.value === "number" || body.value === null)) {
    await bulkUpdateScore(ids, body.value);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "invalid action" }, { status: 400 });
}
