import { getAllRecords } from "@/lib/db";

function escCsv(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const format = url.searchParams.get("format") || "json";
  const tag = url.searchParams.get("tag");
  const starred = url.searchParams.get("starred");

  let rows = await getAllRecords();

  if (tag && tag !== "ALL") {
    rows = rows.filter((r) => r.prompt_tag === tag);
  }
  if (starred === "true") {
    rows = rows.filter((r) => r.starred);
  }

  if (format === "csv") {
    const headers = [
      "id", "created_at", "parts_index", "prompt_tag", "starred",
      "parts_prompt", "output", "notes",
      "alignment_count_covered", "alignment_count_missing", "alignment_count_extra",
      "alignment_error",
    ];
    const csvRows = [headers.join(",")];
    for (const r of rows) {
      csvRows.push(headers.map((h) => escCsv(r[h as keyof typeof r])).join(","));
    }
    return new Response(csvRows.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="essay-eval-export.csv"`,
      },
    });
  }

  return new Response(JSON.stringify(rows, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="essay-eval-export.json"`,
    },
  });
}
