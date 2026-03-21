"use client";

import { useCallback, useMemo, useState, useTransition, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { RecordRow, EssayTask, EssayRow } from "@/lib/db";

type SortKey = "coverage" | "index" | "tag" | "starred" | "score";
type TagFilter = string;

function parseJsonArray(json: string | null): string[] {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function coverage(r: RecordRow) {
  const c = r.alignment_count_covered ?? parseJsonArray(r.alignment_covered).length;
  const m = r.alignment_count_missing ?? parseJsonArray(r.alignment_missing).length;
  const t = c + m;
  return t > 0 ? Math.round((c / t) * 100) : null;
}

function formatDate(iso: string) {
  try {
    const d = new Date(iso.includes("T") ? iso : iso + "Z");
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

/* ---------- small UI atoms ---------- */

function Badge({ count, color }: { count: number; color: string }) {
  return (
    <span className={`inline-flex min-w-[1.75rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${color}`}>
      {count}
    </span>
  );
}

function ScorePill({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-[10px] text-zinc-300">—</span>;
  const cls =
    pct >= 70 ? "bg-emerald-500 text-white"
    : pct >= 40 ? "bg-amber-400 text-amber-900"
    : "bg-red-500 text-white";
  return (
    <span className={`inline-flex min-w-[2.25rem] items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${cls}`}>
      {pct}%
    </span>
  );
}

const TAG_COLORS: Record<string, string> = {
  CUSTOM: "bg-purple-100 text-purple-700",
  PARTS: "bg-blue-100 text-blue-700",
  RTRI: "bg-teal-100 text-teal-700",
};

function TagBadge({ tag }: { tag: string | null }) {
  if (!tag) return null;
  const cls = TAG_COLORS[tag] ?? "bg-zinc-100 text-zinc-600";
  return (
    <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${cls}`}>
      {tag}
    </span>
  );
}

function AlignmentList({ items, color }: { items: string[]; color: string }) {
  if (items.length === 0) return <p className="text-xs text-zinc-300 italic py-2">—</p>;
  return (
    <ul className="space-y-1">
      {items.map((item, i) => (
        <li key={i} className={`rounded px-2.5 py-1.5 text-xs leading-snug ${color}`}>{item}</li>
      ))}
    </ul>
  );
}

function StarIcon({ filled, className }: { filled: boolean; className?: string }) {
  return (
    <svg className={className} width="12" height="12" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

/* ---------- sorting / filtering ---------- */

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "coverage", label: "Coverage %" },
  { key: "index", label: "Prompt #" },
  { key: "tag", label: "Tag" },
  { key: "starred", label: "★ First" },
  { key: "score", label: "Score" },
];

function collectTags(rows: RecordRow[]): string[] {
  const set = new Set<string>();
  for (const r of rows) if (r.prompt_tag) set.add(r.prompt_tag);
  return [...set].sort();
}

function sortRecords(rows: RecordRow[], key: SortKey): RecordRow[] {
  return [...rows].sort((a, b) => {
    if (key === "starred") {
      const sa = a.starred ? 1 : 0;
      const sb = b.starred ? 1 : 0;
      if (sa !== sb) return sb - sa;
      return (coverage(b) ?? -1) - (coverage(a) ?? -1);
    }
    if (key === "coverage") return (coverage(b) ?? -1) - (coverage(a) ?? -1);
    if (key === "score") return (b.score ?? -1) - (a.score ?? -1);
    if (key === "tag") {
      const ta = a.prompt_tag ?? "";
      const tb = b.prompt_tag ?? "";
      return ta.localeCompare(tb) || (a.parts_index ?? a.id) - (b.parts_index ?? b.id);
    }
    return (a.parts_index ?? a.id) - (b.parts_index ?? b.id);
  });
}

/* ---------- Inline Note Editor ---------- */

function NoteEditor({ id, initial, onSave }: { id: number; initial: string | null; onSave: () => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(initial ?? "");
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && ref.current) ref.current.focus();
  }, [editing]);

  const save = async () => {
    setEditing(false);
    const trimmed = value.trim() || null;
    await fetch(`/api/prompts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: trimmed }),
    });
    onSave();
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => { setValue(initial ?? ""); setEditing(true); }}
        className="flex items-center gap-1 text-[10px] text-zinc-400 hover:text-blue-500 transition-colors"
        title={initial || "Add note"}
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
          <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
          <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" />
        </svg>
        {initial ? (
          <span className="max-w-[160px] truncate">{initial}</span>
        ) : (
          <span className="italic">note</span>
        )}
      </button>
    );
  }

  return (
    <div className="flex items-start gap-1.5">
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === "Escape") setEditing(false); }}
        rows={2}
        className="flex-1 rounded border border-blue-300 px-2 py-1 text-[11px] leading-snug text-zinc-700 focus:outline-none focus:ring-1 focus:ring-blue-400 resize-none"
      />
      <button type="button" onClick={save} className="rounded bg-blue-600 px-2 py-1 text-[10px] text-white hover:bg-blue-700">Save</button>
      <button type="button" onClick={() => setEditing(false)} className="rounded px-2 py-1 text-[10px] text-zinc-400 hover:text-zinc-600">Esc</button>
    </div>
  );
}

/* ---------- Add Prompt Modal ---------- */

type PipelineStep = {
  step: string;
  message: string;
  status: "active" | "done" | "error";
};

function StepIndicator({ steps }: { steps: PipelineStep[] }) {
  return (
    <div className="space-y-1.5">
      {steps.map((s) => (
        <div key={s.step} className="flex items-center gap-2">
          {s.status === "active" ? (
            <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-blue-500 border-t-transparent shrink-0" />
          ) : s.status === "done" ? (
            <span className="inline-flex h-3 w-3 items-center justify-center rounded-full bg-emerald-500 text-white text-[8px] shrink-0">✓</span>
          ) : (
            <span className="inline-flex h-3 w-3 items-center justify-center rounded-full bg-red-500 text-white text-[8px] shrink-0">!</span>
          )}
          <span className={`text-xs ${s.status === "active" ? "text-blue-600 font-medium" : s.status === "error" ? "text-red-600" : "text-zinc-500"}`}>
            {s.message}
          </span>
        </div>
      ))}
    </div>
  );
}

function AddPromptModal({ essays, onClose, onDone }: { essays: EssayRow[]; onClose: () => void; onDone: () => void }) {
  const [prompt, setPrompt] = useState("");
  const [tag, setTag] = useState("CUSTOM");
  const [essayId, setEssayId] = useState<number | "">(essays[0]?.id ?? "");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<PipelineStep[]>([]);
  const [result, setResult] = useState<{ id: number; coverage: number | null } | null>(null);

  const submit = async () => {
    setRunning(true);
    setError(null);
    setSteps([]);
    setResult(null);

    try {
      const res = await fetch("/api/prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, tag, essay_id: essayId || null }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "request failed");
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("no response body");

      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          const eventMatch = part.match(/^event:\s*(.+)$/m);
          const dataMatch = part.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;

          const event = eventMatch[1];
          const data = JSON.parse(dataMatch[1]);

          if (event === "step") {
            setSteps((prev) => {
              const updated = prev.map((s) =>
                s.status === "active" ? { ...s, status: "done" as const } : s,
              );
              if (data.step === "align_error") {
                return [...updated, { step: data.step, message: data.message, status: "error" as const }];
              }
              return [...updated, { step: data.step, message: data.message, status: "active" as const }];
            });
          } else if (event === "done") {
            setSteps((prev) => prev.map((s) => (s.status === "active" ? { ...s, status: "done" as const } : s)));
            setResult({ id: data.id, coverage: data.coverage });
            onDone();
          } else if (event === "error") {
            throw new Error(data.message);
          }
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSteps((prev) => prev.map((s) => (s.status === "active" ? { ...s, status: "error" as const } : s)));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={running ? undefined : onClose}>
      <div className="w-full max-w-xl rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
          <h3 className="text-sm font-bold">New Prompt</h3>
          {!running && (
            <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-600 text-lg leading-none">&times;</button>
          )}
        </div>

        <div className="p-5 space-y-4">
          <div className="flex gap-4">
            <div className="flex-1">
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">Tag</label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {["CUSTOM", "PARTS", "RTRI"].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => !running && setTag(t)}
                    className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                      tag === t ? "bg-zinc-800 text-white" : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200"
                    } ${running ? "opacity-50 cursor-not-allowed" : ""}`}
                  >
                    {t}
                  </button>
                ))}
                <span className="text-[10px] text-zinc-300">or</span>
                <input
                  type="text"
                  value={!["CUSTOM", "PARTS", "RTRI"].includes(tag) ? tag : ""}
                  onChange={(e) => setTag(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
                  onFocus={() => { if (["CUSTOM", "PARTS", "RTRI"].includes(tag)) setTag(""); }}
                  disabled={running}
                  placeholder="custom tag…"
                  className="w-28 rounded border border-zinc-200 px-2 py-1 text-xs text-zinc-700 placeholder-zinc-300 focus:border-blue-400 focus:outline-none disabled:opacity-50"
                />
              </div>
            </div>

            {essays.length > 0 && (
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">Essay</label>
                <select
                  value={essayId}
                  onChange={(e) => setEssayId(e.target.value ? Number(e.target.value) : "")}
                  disabled={running}
                  className="rounded border border-zinc-200 px-2 py-1 text-xs text-zinc-700 focus:border-blue-400 focus:outline-none disabled:opacity-50"
                >
                  <option value="">Default essay</option>
                  {essays.map((e) => (
                    <option key={e.id} value={e.id}>{e.title}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">Prompt</label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={6}
              disabled={running}
              placeholder="As an English teacher, ..."
              className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs leading-relaxed text-zinc-700 placeholder-zinc-300 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 resize-y disabled:opacity-50 disabled:cursor-not-allowed"
            />
          </div>

          {steps.length > 0 && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3">
              <h4 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">Pipeline</h4>
              <StepIndicator steps={steps} />
            </div>
          )}

          {error && <div className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}

          {result && (
            <div className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-700 font-medium">
              Done — Prompt #{result.id} · Coverage: {result.coverage !== null ? `${result.coverage}%` : "N/A"}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-5 py-3">
          <button type="button" onClick={onClose} disabled={running} className="rounded px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-700 disabled:opacity-40">Close</button>
          <button
            type="button"
            onClick={submit}
            disabled={running || !prompt.trim()}
            className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {running ? "Running…" : "Run"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Add Essay Modal ---------- */

function AddEssayModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/essays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, question, answer, teacher_feedback: feedback || null }),
      });
      if (!res.ok) throw new Error("Failed to save essay");
      onDone();
      onClose();
    } catch {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
          <h3 className="text-sm font-bold">New Essay</h3>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-600 text-lg leading-none">&times;</button>
        </div>
        <div className="p-5 space-y-3">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded border border-zinc-200 px-3 py-1.5 text-xs text-zinc-700 focus:border-blue-400 focus:outline-none"
              placeholder="e.g. Friendship Essay"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">Question</label>
            <textarea value={question} onChange={(e) => setQuestion(e.target.value)} rows={3} className="w-full rounded border border-zinc-200 px-3 py-1.5 text-xs text-zinc-700 focus:border-blue-400 focus:outline-none resize-y" />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">Student Answer</label>
            <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={5} className="w-full rounded border border-zinc-200 px-3 py-1.5 text-xs text-zinc-700 focus:border-blue-400 focus:outline-none resize-y" />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">Teacher Feedback <span className="font-normal text-zinc-300">(optional)</span></label>
            <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={4} className="w-full rounded border border-zinc-200 px-3 py-1.5 text-xs text-zinc-700 focus:border-blue-400 focus:outline-none resize-y" />
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-700">Cancel</button>
          <button
            type="button"
            onClick={submit}
            disabled={saving || !title.trim() || !question.trim() || !answer.trim()}
            className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {saving ? "Saving…" : "Save Essay"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Export Dropdown ---------- */

function ExportButton({ tagFilter, starFilter }: { tagFilter: string; starFilter: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const download = (format: string) => {
    const params = new URLSearchParams({ format });
    if (tagFilter !== "ALL") params.set("tag", tagFilter);
    if (starFilter) params.set("starred", "true");
    window.open(`/api/export?${params}`, "_blank");
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="rounded-md bg-zinc-100 px-2 py-1 text-[10px] font-medium text-zinc-500 hover:bg-zinc-200 transition-colors"
        title="Export"
      >
        ↓ Export
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-20 rounded-lg border border-zinc-200 bg-white shadow-lg py-1 w-28">
          <button type="button" onClick={() => download("csv")} className="w-full px-3 py-1.5 text-left text-xs text-zinc-600 hover:bg-zinc-50">CSV</button>
          <button type="button" onClick={() => download("json")} className="w-full px-3 py-1.5 text-left text-xs text-zinc-600 hover:bg-zinc-50">JSON</button>
        </div>
      )}
    </div>
  );
}

/* ---------- Compare View ---------- */

function CompareView({ a, b, essayTask, essays }: { a: RecordRow; b: RecordRow; essayTask: EssayTask; essays: EssayRow[] }) {
  const pctA = coverage(a);
  const pctB = coverage(b);

  function Half({ r, pct }: { r: RecordRow; pct: number | null }) {
    const cov = parseJsonArray(r.alignment_covered);
    const mis = parseJsonArray(r.alignment_missing);
    const ext = parseJsonArray(r.alignment_extra);
    const essay = r.essay_id ? essays.find((e) => e.id === r.essay_id) : null;

    return (
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="shrink-0 bg-zinc-50 px-4 py-2 border-b border-zinc-200 flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            #{r.parts_index ?? r.id}
          </span>
          <TagBadge tag={r.prompt_tag} />
          <ScorePill pct={pct} />
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <div>
            <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-500">Prompt</h4>
            <p className="text-xs leading-relaxed text-zinc-700 whitespace-pre-wrap">{r.parts_prompt ?? "—"}</p>
          </div>
          <hr className="border-zinc-200" />
          <div>
            <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">AI Output</h4>
            <p className="text-xs leading-relaxed text-zinc-600 whitespace-pre-wrap">{r.output}</p>
          </div>
          <hr className="border-zinc-200" />
          <div>
            <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-600">Covered ({cov.length})</h4>
            <AlignmentList items={cov} color="bg-emerald-50 text-emerald-800" />
          </div>
          <div>
            <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-red-500">Missing ({mis.length})</h4>
            <AlignmentList items={mis} color="bg-red-50 text-red-800" />
          </div>
          <div>
            <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-amber-500">Extra ({ext.length})</h4>
            <AlignmentList items={ext} color="bg-amber-50 text-amber-800" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <main className="flex flex-1 flex-col overflow-hidden">
      <header className="shrink-0 border-b border-zinc-200 bg-white px-6 py-3 flex items-center gap-4">
        <h2 className="text-sm font-bold">Compare Mode</h2>
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <span>#{a.parts_index ?? a.id}</span>
          <ScorePill pct={pctA} />
          <span className="text-zinc-300">vs</span>
          <span>#{b.parts_index ?? b.id}</span>
          <ScorePill pct={pctB} />
        </div>
      </header>
      <div className="flex flex-1 overflow-hidden divide-x divide-zinc-200">
        <Half r={a} pct={pctA} />
        <Half r={b} pct={pctB} />
      </div>
    </main>
  );
}

/* ---------- Score Stars ---------- */

function ScoreStars({ score, onChange }: { score: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(score === v ? null : v)}
          className={`transition-colors ${v <= (score ?? 0) ? "text-amber-400" : "text-zinc-200 hover:text-amber-300"}`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill={v <= (score ?? 0) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
            <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
          </svg>
        </button>
      ))}
    </div>
  );
}

/* ---------- Search Highlight ---------- */

function HighlightText({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-yellow-200 text-yellow-900 rounded-sm px-0.5">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
}

function matchesSearch(r: RecordRow, q: string): boolean {
  if (!q) return true;
  const low = q.toLowerCase();
  return (
    (r.parts_prompt?.toLowerCase().includes(low) ?? false) ||
    r.output.toLowerCase().includes(low) ||
    (r.notes?.toLowerCase().includes(low) ?? false)
  );
}

/* ---------- Heatmap View ---------- */

function HeatmapView({ records }: { records: RecordRow[] }) {
  const { findings, promptIds } = useMemo(() => {
    const findingMap = new Map<string, Map<number, "covered" | "missing">>();
    for (const r of records) {
      const cov = parseJsonArray(r.alignment_covered);
      const mis = parseJsonArray(r.alignment_missing);
      const pid = r.parts_index ?? r.id;
      for (const f of cov) {
        if (!findingMap.has(f)) findingMap.set(f, new Map());
        findingMap.get(f)!.set(pid, "covered");
      }
      for (const f of mis) {
        if (!findingMap.has(f)) findingMap.set(f, new Map());
        if (!findingMap.get(f)!.has(pid)) findingMap.get(f)!.set(pid, "missing");
      }
    }

    const pids = [...new Set(records.map((r) => r.parts_index ?? r.id))].sort((a, b) => a - b);

    const findingsArr = [...findingMap.entries()]
      .map(([name, map]) => {
        let covCount = 0;
        for (const v of map.values()) if (v === "covered") covCount++;
        return { name, map, covCount, total: map.size };
      })
      .sort((a, b) => (a.covCount / Math.max(a.total, 1)) - (b.covCount / Math.max(b.total, 1)));

    return { findings: findingsArr, promptIds: pids };
  }, [records]);

  if (findings.length === 0) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-400">No alignment data yet</div>;
  }

  return (
    <main className="flex flex-1 flex-col overflow-hidden">
      <header className="shrink-0 border-b border-zinc-200 bg-white px-6 py-3">
        <h2 className="text-sm font-bold">Coverage Heatmap</h2>
        <p className="text-[10px] text-zinc-400 mt-0.5">{findings.length} findings × {promptIds.length} prompts — sorted by least covered first</p>
      </header>
      <div className="flex-1 overflow-auto">
        <table className="text-[10px] border-collapse">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-20 bg-white border-b border-r border-zinc-200 px-3 py-2 text-left font-semibold text-zinc-500 min-w-[240px] max-w-[400px]">
                Finding
              </th>
              {promptIds.map((pid) => (
                <th key={pid} className="sticky top-0 z-10 bg-white border-b border-zinc-200 px-1.5 py-2 text-center font-mono font-semibold text-zinc-400 min-w-[32px]">
                  {pid}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {findings.map(({ name, map, covCount }) => (
              <tr key={name} className="hover:bg-zinc-50/50">
                <td className="sticky left-0 z-10 bg-white border-r border-b border-zinc-100 px-3 py-1.5 text-zinc-600 max-w-[400px]">
                  <span className="line-clamp-2">{name}</span>
                </td>
                {promptIds.map((pid) => {
                  const status = map.get(pid);
                  return (
                    <td key={pid} className="border-b border-zinc-100 px-1.5 py-1.5 text-center">
                      {status === "covered" ? (
                        <span className="inline-block w-4 h-4 rounded bg-emerald-400/80" title="Covered" />
                      ) : status === "missing" ? (
                        <span className="inline-block w-4 h-4 rounded bg-red-400/80" title="Missing" />
                      ) : (
                        <span className="inline-block w-4 h-4 rounded bg-zinc-100" />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

/* ---------- Bulk Actions Bar ---------- */

function BulkBar({
  selectedIds,
  allTags,
  onAction,
}: {
  selectedIds: number[];
  allTags: string[];
  onAction: (action: string, value?: string | number | null) => void;
}) {
  const [tagInput, setTagInput] = useState("");

  if (selectedIds.length === 0) return null;

  return (
    <div className="shrink-0 border-b border-zinc-200 bg-zinc-50 px-4 py-2 flex items-center gap-2 flex-wrap">
      <span className="text-[10px] font-medium text-zinc-500">{selectedIds.length} selected</span>
      <button
        type="button"
        onClick={() => onAction("delete")}
        className="rounded bg-red-500 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-600"
      >
        Delete
      </button>
      <span className="text-zinc-300">|</span>
      <div className="flex items-center gap-1">
        <span className="text-[10px] text-zinc-400">Tag:</span>
        {allTags.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onAction("tag", t)}
            className="rounded bg-zinc-200 px-1.5 py-0.5 text-[9px] font-medium text-zinc-600 hover:bg-zinc-300"
          >
            {t}
          </button>
        ))}
        <input
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && tagInput) { onAction("tag", tagInput); setTagInput(""); }
          }}
          placeholder="custom…"
          className="w-16 rounded border border-zinc-200 px-1 py-0.5 text-[9px] text-zinc-600 focus:border-blue-400 focus:outline-none"
        />
      </div>
      <span className="text-zinc-300">|</span>
      <div className="flex items-center gap-1">
        <span className="text-[10px] text-zinc-400">Score:</span>
        {[1, 2, 3, 4, 5].map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onAction("score", v)}
            className="rounded bg-zinc-200 px-1.5 py-0.5 text-[9px] font-medium text-zinc-600 hover:bg-zinc-300"
          >
            {v}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onAction("score", null)}
          className="rounded bg-zinc-200 px-1.5 py-0.5 text-[9px] font-medium text-zinc-400 hover:bg-zinc-300"
        >
          ×
        </button>
      </div>
      <button
        type="button"
        onClick={() => onAction("clear")}
        className="ml-auto text-[10px] text-zinc-400 hover:text-zinc-600"
      >
        Clear selection
      </button>
    </div>
  );
}

/* ---------- Collapsible Section ---------- */

function Disclosure({ label, defaultOpen = true, children }: { label: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-600 transition-colors"
      >
        {label}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <div className={`overflow-hidden transition-all duration-150 ${open ? "max-h-96 opacity-100" : "max-h-0 opacity-0"}`}>
        {children}
      </div>
    </div>
  );
}

/* ---------- Mini Coverage Bar ---------- */

function MiniBar({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="shrink-0 text-[9px] text-zinc-300 w-[3.5rem] text-right">—</span>;
  const color = pct >= 70 ? "bg-emerald-500" : pct >= 40 ? "bg-amber-400" : "bg-red-400";
  return (
    <div className="flex shrink-0 items-center gap-1 w-[3.5rem]">
      <div className="flex-1 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
        <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className={`text-[9px] font-bold tabular-nums ${pct >= 70 ? "text-emerald-600" : pct >= 40 ? "text-amber-600" : "text-red-500"}`}>{pct}</span>
    </div>
  );
}

/* ---------- Stats Bar ---------- */

function StatsBar({ records }: { records: RecordRow[] }) {
  const stats = useMemo(() => {
    const coverages = records.map(coverage).filter((c): c is number => c !== null);
    const avg = coverages.length > 0 ? Math.round(coverages.reduce((a, b) => a + b, 0) / coverages.length) : null;
    const best = coverages.length > 0 ? Math.max(...coverages) : null;
    const worst = coverages.length > 0 ? Math.min(...coverages) : null;
    const scored = records.filter((r) => r.score !== null);
    const avgScore = scored.length > 0 ? (scored.reduce((a, r) => a + (r.score ?? 0), 0) / scored.length).toFixed(1) : null;
    const aligned = records.filter((r) => r.alignment_covered !== null).length;
    return { total: records.length, avg, best, worst, avgScore, scored: scored.length, aligned };
  }, [records]);

  if (stats.total === 0) return null;

  const Stat = ({ label, value, color = "text-zinc-700" }: { label: string; value: string | number; color?: string }) => (
    <div className="flex flex-col items-center gap-0.5 px-3">
      <span className={`text-base font-bold tabular-nums leading-none ${color}`}>{value}</span>
      <span className="text-[9px] text-zinc-400 uppercase tracking-wider">{label}</span>
    </div>
  );

  return (
    <div className="shrink-0 border-b border-zinc-100 bg-gradient-to-r from-zinc-50/80 to-white px-6 py-3 flex items-center">
      <div className="flex items-center divide-x divide-zinc-200">
        <Stat label="Prompts" value={stats.total} />
        {stats.avg !== null && <Stat label="Avg Coverage" value={`${stats.avg}%`} color={stats.avg >= 70 ? "text-emerald-600" : stats.avg >= 40 ? "text-amber-600" : "text-red-500"} />}
        {stats.best !== null && <Stat label="Best" value={`${stats.best}%`} color="text-emerald-600" />}
        {stats.worst !== null && <Stat label="Worst" value={`${stats.worst}%`} color="text-red-500" />}
        {stats.avgScore && <Stat label="Avg Score" value={`${stats.avgScore}★`} color="text-amber-500" />}
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 rounded-full bg-emerald-400" />
          <span className="text-[9px] text-zinc-400">{stats.aligned} aligned</span>
        </div>
        <span className="text-[9px] text-zinc-300">·</span>
        <span className="text-[9px] text-zinc-400">{stats.total - stats.aligned} pending</span>
      </div>
    </div>
  );
}

/* ---------- Hover Preview Tooltip ---------- */

function HoverPreview({ record, essayMap, top }: { record: RecordRow; essayMap: Map<number, EssayRow>; top: number }) {
  const pct = coverage(record);
  const essay = record.essay_id ? essayMap.get(record.essay_id) : null;
  const clampedTop = Math.min(top, typeof window !== "undefined" ? window.innerHeight - 220 : top);

  return (
    <div className="fixed z-40 w-72 rounded-lg border border-zinc-200 bg-white shadow-xl p-3 space-y-2 pointer-events-none animate-in fade-in duration-100" style={{ left: 296, top: clampedTop }}>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[10px] font-mono font-bold text-zinc-400">#{record.parts_index ?? record.id}</span>
        <TagBadge tag={record.prompt_tag} />
        {pct !== null && <ScorePill pct={pct} />}
        {record.score && <span className="text-[10px] font-bold text-amber-500">{record.score}★</span>}
      </div>
      <p className="text-[11px] leading-relaxed text-zinc-600" style={{ display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
        {record.parts_prompt ?? "—"}
      </p>
      {essay && <p className="text-[9px] text-violet-400">Essay: {essay.title}</p>}
      {record.notes && <p className="text-[10px] text-blue-400 italic truncate">Note: {record.notes}</p>}
      <p className="text-[9px] text-zinc-300">{formatDate(record.created_at)}</p>
    </div>
  );
}

/* ---------- Empty States ---------- */

function EmptyState({ type, onAdd }: { type: "no-data" | "no-results" | "compare" | "select"; onAdd?: () => void }) {
  const configs = {
    "no-data": {
      icon: (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="text-zinc-300">
          <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
          <path d="M14 2v6h6M12 18v-6M9 15h6" />
        </svg>
      ),
      title: "No evaluations yet",
      desc: "Add your first prompt to start evaluating student essays with AI and compare them against teacher feedback.",
      actionLabel: "+ Add First Prompt",
    },
    "no-results": {
      icon: (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="text-zinc-300">
          <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35M8 11h6" />
        </svg>
      ),
      title: "No matching prompts",
      desc: "Try adjusting your filters, search query, or essay selection to see results.",
      actionLabel: undefined,
    },
    compare: {
      icon: (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="text-indigo-300">
          <rect x="2" y="3" width="8" height="18" rx="1" /><rect x="14" y="3" width="8" height="18" rx="1" />
        </svg>
      ),
      title: "Compare Mode",
      desc: "Select 2 prompts from the sidebar to compare their AI outputs and teacher alignment side by side.",
      actionLabel: undefined,
    },
    select: {
      icon: (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="text-zinc-300">
          <path d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5" />
        </svg>
      ),
      title: "Select a prompt",
      desc: "Choose a prompt from the sidebar to view its AI output, teacher alignment, and detailed analysis.",
      actionLabel: undefined,
    },
  };
  const c = configs[type];

  return (
    <main className="flex flex-1 items-center justify-center bg-gradient-to-br from-zinc-50/50 to-white">
      <div className="flex flex-col items-center gap-4 text-center max-w-xs">
        <div className="rounded-2xl bg-zinc-50 p-5">{c.icon}</div>
        <h3 className="text-sm font-semibold text-zinc-600">{c.title}</h3>
        <p className="text-xs text-zinc-400 leading-relaxed">{c.desc}</p>
        {c.actionLabel && onAdd && (
          <button type="button" onClick={onAdd} className="mt-1 rounded-lg bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors shadow-sm">
            {c.actionLabel}
          </button>
        )}
      </div>
    </main>
  );
}

/* ---------- Re-run Progress Toast ---------- */

function RerunToast({ steps }: { steps: PipelineStep[] }) {
  if (steps.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 w-80 rounded-xl border border-zinc-200 bg-white shadow-lg p-4">
      <h4 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">Re-run in progress</h4>
      <StepIndicator steps={steps} />
    </div>
  );
}

/* ---------- Detail View ---------- */

function DetailView({ selected, essayTask, essays, covered, missing, extra, pct, refresh, onRerun }: {
  selected: RecordRow;
  essayTask: EssayTask;
  essays: EssayRow[];
  covered: string[];
  missing: string[];
  extra: string[];
  pct: number | null;
  refresh: () => void;
  onRerun: (r: RecordRow) => void;
}) {
  const essay = selected.essay_id ? essays.find((e) => e.id === selected.essay_id) : null;
  const question = essay?.question ?? essayTask.question;
  const answer = essay?.answer ?? essayTask.answer;

  const handleStar = async () => {
    await fetch(`/api/prompts/${selected.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred: !selected.starred }),
    });
    refresh();
  };

  const handleScore = async (v: number | null) => {
    await fetch(`/api/prompts/${selected.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ score: v }),
    });
    refresh();
  };

  const [colWidths, setColWidths] = useState([33.33, 33.33, 33.34]);
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ idx: number; startX: number; startWidths: number[] } | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current || !panelRef.current) return;
      const cw = panelRef.current.offsetWidth;
      const dPct = ((e.clientX - dragRef.current.startX) / cw) * 100;
      const nw = [...dragRef.current.startWidths];
      const i = dragRef.current.idx;
      nw[i] = Math.max(15, dragRef.current.startWidths[i] + dPct);
      nw[i + 1] = Math.max(15, dragRef.current.startWidths[i + 1] - dPct);
      const sum = nw.reduce((a, b) => a + b, 0);
      setColWidths(nw.map((w) => (w / sum) * 100));
    };
    const onUp = () => { dragRef.current = null; document.body.style.cursor = ""; document.body.style.userSelect = ""; };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    return () => { document.removeEventListener("mousemove", onMove); document.removeEventListener("mouseup", onUp); };
  }, []);

  const startDrag = (idx: number, e: React.MouseEvent) => {
    dragRef.current = { idx, startX: e.clientX, startWidths: [...colWidths] };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  return (
    <main className="flex flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-6 py-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleStar} className={`transition-colors ${selected.starred ? "text-amber-400" : "text-zinc-300 hover:text-amber-400"}`}>
            <StarIcon filled={selected.starred} className="w-4 h-4" />
          </button>
          <h2 className="text-sm font-bold">Variant #{selected.parts_index ?? selected.id}</h2>
          <TagBadge tag={selected.prompt_tag} />
          <span className="text-[10px] text-zinc-300">·</span>
          <p className="text-[10px] text-zinc-400">{formatDate(selected.created_at)}</p>
          <span className="text-[10px] text-zinc-300">·</span>
          <ScoreStars score={selected.score} onChange={handleScore} />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onRerun(selected)}
            className="rounded-md bg-zinc-100 px-2.5 py-1 text-[10px] font-medium text-zinc-600 hover:bg-zinc-200 transition-colors"
            title="Re-run this prompt"
          >
            ↻ Re-run
          </button>
          <Badge count={covered.length} color="bg-emerald-100 text-emerald-700" />
          <Badge count={missing.length} color="bg-red-100 text-red-700" />
          <Badge count={extra.length} color="bg-amber-100 text-amber-700" />
          {pct !== null && (
            <span className="ml-1 text-xs text-zinc-500">
              Coverage <span className="font-bold">{pct}%</span>
            </span>
          )}
        </div>
      </header>

      {/* Notes bar */}
      <div className="shrink-0 border-b border-zinc-100 bg-zinc-50/50 px-6 py-1.5">
        <NoteEditor id={selected.id} initial={selected.notes} onSave={refresh} />
      </div>

      <div ref={panelRef} className="flex flex-1 overflow-hidden">
        {/* Left: Prompt + Essay */}
        <div style={{ width: `${colWidths[0]}%` }} className="flex flex-col overflow-hidden">
          <div className="shrink-0 bg-zinc-50 px-4 py-2 border-b border-zinc-200">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Prompt + Student Essay
              {essay && <span className="ml-1 text-zinc-300">({essay.title})</span>}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
            <div>
              <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-500">Prompt</h4>
              <p className="text-xs leading-relaxed text-zinc-700 whitespace-pre-wrap">{selected.parts_prompt ?? "—"}</p>
            </div>
            <hr className="border-zinc-200" />
            <div>
              <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-violet-500">Question</h4>
              <p className="text-xs leading-relaxed text-zinc-600 whitespace-pre-wrap">{question}</p>
            </div>
            <div>
              <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-violet-500">Student Essay</h4>
              <p className="text-xs leading-relaxed text-zinc-600 whitespace-pre-wrap">{answer}</p>
            </div>
          </div>
        </div>

        <div className="w-1 shrink-0 cursor-col-resize bg-zinc-200 hover:bg-blue-400 active:bg-blue-500 transition-colors" onMouseDown={(e) => startDrag(0, e)} />

        {/* Center: AI Output */}
        <div style={{ width: `${colWidths[1]}%` }} className="flex flex-col overflow-hidden">
          <div className="shrink-0 bg-zinc-50 px-4 py-2 border-b border-zinc-200">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">AI Output</span>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-3">
            <div className="text-xs leading-relaxed text-zinc-700 whitespace-pre-wrap">{selected.output}</div>
          </div>
        </div>

        <div className="w-1 shrink-0 cursor-col-resize bg-zinc-200 hover:bg-blue-400 active:bg-blue-500 transition-colors" onMouseDown={(e) => startDrag(1, e)} />

        {/* Right: Teacher Alignment */}
        <div style={{ width: `${colWidths[2]}%` }} className="flex flex-col overflow-hidden">
          <div className="shrink-0 bg-zinc-50 px-4 py-2 border-b border-zinc-200">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Teacher Alignment</span>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
            {selected.alignment_error ? (
              <div className="rounded-md bg-red-50 p-3 text-xs text-red-700">{selected.alignment_error}</div>
            ) : selected.alignment_covered !== null ? (
              <>
                <div>
                  <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-600">Covered ({covered.length})</h4>
                  <AlignmentList items={covered} color="bg-emerald-50 text-emerald-800" />
                </div>
                <div>
                  <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-red-500">Missing ({missing.length})</h4>
                  <AlignmentList items={missing} color="bg-red-50 text-red-800" />
                </div>
                <div>
                  <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-500">Extra ({extra.length})</h4>
                  <AlignmentList items={extra} color="bg-amber-50 text-amber-800" />
                </div>
              </>
            ) : (
              <p className="text-xs text-zinc-400 italic py-4 text-center">Not aligned yet</p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

/* ---------- Main Dashboard ---------- */

type ViewTab = "detail" | "heatmap";

export function Dashboard({ records, essayTask, essays }: { records: RecordRow[]; essayTask: EssayTask; essays: EssayRow[] }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<number>(records[0]?.id ?? 0);
  const [sortKey, setSortKey] = useState<SortKey>("coverage");
  const [tagFilter, setTagFilter] = useState<TagFilter>("ALL");
  const [starFilter, setStarFilter] = useState(false);
  const [essayFilter, setEssayFilter] = useState<number | "" | "__none">("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [showAddEssay, setShowAddEssay] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkIds, setBulkIds] = useState<number[]>([]);
  const [viewTab, setViewTab] = useState<ViewTab>("detail");
  const [rerunSteps, setRerunSteps] = useState<PipelineStep[]>([]);
  const [hoverInfo, setHoverInfo] = useState<{ id: number; top: number } | null>(null);
  const [, startTransition] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);

  const allTags = useMemo(() => collectTags(records), [records]);
  const essayMap = useMemo(() => new Map(essays.map((e) => [e.id, e])), [essays]);

  const filtered = useMemo(() => {
    let rows = records;
    if (tagFilter !== "ALL") rows = rows.filter((r) => r.prompt_tag === tagFilter);
    if (starFilter) rows = rows.filter((r) => r.starred);
    if (essayFilter === "__none") rows = rows.filter((r) => !r.essay_id);
    else if (essayFilter !== "") rows = rows.filter((r) => r.essay_id === essayFilter);
    if (searchQuery) rows = rows.filter((r) => matchesSearch(r, searchQuery));
    return rows;
  }, [records, tagFilter, starFilter, essayFilter, searchQuery]);

  const sorted = useMemo(() => sortRecords(filtered, sortKey), [filtered, sortKey]);
  const selected = records.find((r) => r.id === selectedId);

  const covered = selected ? parseJsonArray(selected.alignment_covered) : [];
  const missing = selected ? parseJsonArray(selected.alignment_missing) : [];
  const extra = selected ? parseJsonArray(selected.alignment_extra) : [];
  const pct = selected ? coverage(selected) : null;

  const refresh = useCallback(() => {
    startTransition(() => router.refresh());
  }, [router, startTransition]);

  // Keyboard navigation
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (compareMode || bulkMode) return;

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const idx = sorted.findIndex((r) => r.id === selectedId);
        const next = e.key === "ArrowDown" ? Math.min(idx + 1, sorted.length - 1) : Math.max(idx - 1, 0);
        if (sorted[next]) setSelectedId(sorted[next].id);
      }
      if (e.key === "Escape") setSelectedId(0);
      if (e.key === "/" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [sorted, selectedId, compareMode, bulkMode]);

  const handleDelete = useCallback(async (id: number) => {
    if (!confirm("Delete this prompt and its results?")) return;
    const res = await fetch(`/api/prompts/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (selectedId === id) setSelectedId(records.find((r) => r.id !== id)?.id ?? 0);
      refresh();
    }
  }, [selectedId, records, refresh]);

  const handleStar = useCallback(async (id: number, currentStarred: boolean) => {
    await fetch(`/api/prompts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred: !currentStarred }),
    });
    refresh();
  }, [refresh]);

  const handleCompareToggle = (id: number) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const handleBulkToggle = (id: number) => {
    setBulkIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };

  const handleBulkAction = useCallback(async (action: string, value?: string | number | null) => {
    if (action === "clear") { setBulkIds([]); return; }
    if (action === "delete" && !confirm(`Delete ${bulkIds.length} prompts?`)) return;

    await fetch("/api/prompts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: bulkIds, action, value }),
    });
    setBulkIds([]);
    refresh();
  }, [bulkIds, refresh]);

  const handleRerun = useCallback(async (r: RecordRow) => {
    setRerunSteps([]);
    try {
      const res = await fetch("/api/prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: r.parts_prompt, tag: r.prompt_tag, essay_id: r.essay_id }),
      });
      if (!res.ok) throw new Error("Re-run failed");

      const reader = res.body?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const eventMatch = part.match(/^event:\s*(.+)$/m);
          const dataMatch = part.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const event = eventMatch[1];
          const data = JSON.parse(dataMatch[1]);
          if (event === "step") {
            setRerunSteps((prev) => {
              const updated = prev.map((s) => s.status === "active" ? { ...s, status: "done" as const } : s);
              return [...updated, { step: data.step, message: data.message, status: data.step === "align_error" ? "error" as const : "active" as const }];
            });
          } else if (event === "done") {
            setRerunSteps((prev) => prev.map((s) => s.status === "active" ? { ...s, status: "done" as const } : s));
            refresh();
            setTimeout(() => setRerunSteps([]), 3000);
          } else if (event === "error") {
            setRerunSteps((prev) => prev.map((s) => s.status === "active" ? { ...s, status: "error" as const } : s));
          }
        }
      }
    } catch {
      setRerunSteps((prev) => prev.map((s) => s.status === "active" ? { ...s, status: "error" as const } : s));
    }
  }, [refresh]);

  const compareA = compareMode && compareIds.length === 2 ? records.find((r) => r.id === compareIds[0]) : null;
  const compareB = compareMode && compareIds.length === 2 ? records.find((r) => r.id === compareIds[1]) : null;

  const isMultiSelect = compareMode || bulkMode;
  const hoveredRecord = hoverInfo && !isMultiSelect ? records.find((r) => r.id === hoverInfo.id) : null;

  return (
    <div className="flex h-screen overflow-hidden bg-zinc-50">
      {showAdd && <AddPromptModal essays={essays} onClose={() => setShowAdd(false)} onDone={refresh} />}
      {showAddEssay && <AddEssayModal onClose={() => setShowAddEssay(false)} onDone={refresh} />}
      <RerunToast steps={rerunSteps} />

      {/* Hover preview tooltip */}
      {hoveredRecord && hoverInfo && (
        <HoverPreview record={hoveredRecord} essayMap={essayMap} top={hoverInfo.top} />
      )}

      {/* Sidebar */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between">
            <h1 className="text-sm font-bold tracking-tight">Essay Eval</h1>
            <div className="flex items-center gap-1.5">
              <ExportButton tagFilter={tagFilter} starFilter={starFilter} />
              <button
                type="button"
                onClick={() => setShowAdd(true)}
                className="rounded-md bg-blue-600 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-blue-700 transition-colors"
              >
                + New
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="relative">
            <input
              ref={searchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search prompts, notes, output… (/)"
              className="w-full rounded-md border border-zinc-200 bg-zinc-50 pl-7 pr-7 py-1.5 text-[11px] text-zinc-600 placeholder-zinc-300 focus:border-blue-400 focus:bg-white focus:outline-none transition-colors"
            />
            <svg className="absolute left-2 top-1/2 -translate-y-1/2 text-zinc-300" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
            </svg>
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-300 hover:text-zinc-500 text-xs">×</button>
            )}
          </div>

          {/* Collapsible: Filters */}
          <Disclosure label="Filters" defaultOpen={true}>
            <div className="space-y-2 pb-1">
              <div className="flex items-center gap-1.5">
                <select
                  value={essayFilter}
                  onChange={(e) => {
                    const v = e.target.value;
                    setEssayFilter(v === "__none" ? "__none" : v ? Number(v) : "");
                  }}
                  className="flex-1 rounded border border-zinc-200 px-2 py-1 text-[10px] text-zinc-600 focus:border-blue-400 focus:outline-none"
                >
                  <option value="">All essays</option>
                  <option value="__none">No essay (legacy)</option>
                  {essays.map((e) => (
                    <option key={e.id} value={e.id}>{e.title} — {e.question.slice(0, 40)}…</option>
                  ))}
                </select>
                <button type="button" onClick={() => setShowAddEssay(true)} className="rounded bg-zinc-100 px-2 py-1 text-[10px] text-zinc-500 hover:bg-zinc-200 transition-colors shrink-0">+ Essay</button>
              </div>
              <div className="flex gap-1 flex-wrap">
                {["ALL", ...allTags].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTagFilter(t)}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${tagFilter === t ? "bg-zinc-800 text-white" : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200"}`}
                  >
                    {t}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setStarFilter(!starFilter)}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${starFilter ? "bg-amber-400 text-amber-900" : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200"}`}
                >
                  ★
                </button>
              </div>
            </div>
          </Disclosure>

          {/* Collapsible: Sort & View */}
          <Disclosure label="Sort & View" defaultOpen={true}>
            <div className="space-y-2 pb-1">
              <div className="flex gap-1 flex-wrap">
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSortKey(opt.key)}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${sortKey === opt.key ? "bg-zinc-600 text-white" : "bg-zinc-50 text-zinc-400 hover:bg-zinc-100"}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => { setCompareMode(!compareMode); setCompareIds([]); setBulkMode(false); setBulkIds([]); }}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${compareMode ? "bg-indigo-600 text-white" : "bg-zinc-50 text-zinc-400 hover:bg-zinc-100"}`}
                >
                  Compare
                </button>
                <button
                  type="button"
                  onClick={() => { setBulkMode(!bulkMode); setBulkIds([]); setCompareMode(false); setCompareIds([]); }}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${bulkMode ? "bg-orange-600 text-white" : "bg-zinc-50 text-zinc-400 hover:bg-zinc-100"}`}
                >
                  Select
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab(viewTab === "heatmap" ? "detail" : "heatmap")}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${viewTab === "heatmap" ? "bg-emerald-600 text-white" : "bg-zinc-50 text-zinc-400 hover:bg-zinc-100"}`}
                >
                  Heatmap
                </button>
              </div>
            </div>
          </Disclosure>

          <div className="flex items-center justify-between pt-0.5">
            <span className="text-[10px] text-zinc-400">{filtered.length}/{records.length} prompts</span>
            <div className="flex items-center gap-2">
              {compareMode && <span className="text-[10px] text-indigo-500">{compareIds.length}/2</span>}
              <span className="text-[9px] text-zinc-300">↑↓ navigate · / search</span>
            </div>
          </div>
        </div>

        {bulkMode && (
          <BulkBar selectedIds={bulkIds} allTags={allTags} onAction={handleBulkAction} />
        )}

        <nav className="flex-1 overflow-y-auto">
          {sorted.map((r) => {
            const p = coverage(r);
            const active = !isMultiSelect && r.id === selectedId;
            const checked = compareMode ? compareIds.includes(r.id) : bulkIds.includes(r.id);
            return (
              <div
                key={r.id}
                className={`group relative flex w-full items-center gap-1.5 border-b border-zinc-100 px-3 py-2 text-left transition-colors ${
                  active
                    ? "bg-blue-50 border-l-2 border-l-blue-500"
                    : checked
                      ? (compareMode ? "bg-indigo-50 border-l-2 border-l-indigo-400" : "bg-orange-50 border-l-2 border-l-orange-400")
                      : "hover:bg-zinc-50 border-l-2 border-l-transparent"
                }`}
                onMouseEnter={(e) => {
                  if (!isMultiSelect) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHoverInfo({ id: r.id, top: rect.top });
                  }
                }}
                onMouseLeave={() => setHoverInfo(null)}
              >
                {isMultiSelect && (
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => compareMode ? handleCompareToggle(r.id) : handleBulkToggle(r.id)}
                    className={`shrink-0 h-3 w-3 ${compareMode ? "accent-indigo-600" : "accent-orange-600"}`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (compareMode) handleCompareToggle(r.id);
                    else if (bulkMode) handleBulkToggle(r.id);
                    else setSelectedId(r.id);
                  }}
                  className="flex flex-1 min-w-0 items-center gap-1.5"
                >
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleStar(r.id, r.starred); }}
                    className={`shrink-0 transition-colors ${r.starred ? "text-amber-400" : "text-zinc-200 hover:text-amber-300"}`}
                  >
                    <StarIcon filled={r.starred} />
                  </button>
                  <span className="shrink-0 w-5 text-center text-[10px] font-mono font-bold text-zinc-400">
                    {r.parts_index ?? r.id}
                  </span>
                  <TagBadge tag={r.prompt_tag} />
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] text-zinc-600">
                      <HighlightText text={r.parts_prompt?.slice(0, 50) ?? "—"} query={searchQuery} />
                    </span>
                    {r.essay_id && essayMap.has(r.essay_id) && (
                      <span className="block truncate text-[9px] text-zinc-350 leading-tight">
                        {essayMap.get(r.essay_id)!.title}
                      </span>
                    )}
                  </div>
                  {r.score && <span className="shrink-0 text-[9px] font-bold text-amber-500">{r.score}★</span>}
                  {r.notes && <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-blue-400" title="Has note" />}
                  <MiniBar pct={p} />
                </button>
                {!isMultiSelect && (
                  <button
                    type="button"
                    onClick={() => handleDelete(r.id)}
                    className="shrink-0 opacity-0 group-hover:opacity-100 text-zinc-300 hover:text-red-500 text-xs transition-opacity px-0.5"
                    title="Delete"
                  >
                    &times;
                  </button>
                )}
              </div>
            );
          })}
          {sorted.length === 0 && records.length > 0 && (
            <div className="px-4 py-8 text-center">
              <p className="text-[11px] text-zinc-400">No matching prompts</p>
              <button type="button" onClick={() => { setSearchQuery(""); setTagFilter("ALL"); setStarFilter(false); setEssayFilter(""); }} className="mt-2 text-[10px] text-blue-500 hover:text-blue-700">
                Clear all filters
              </button>
            </div>
          )}
        </nav>
      </aside>

      {/* Main content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <StatsBar records={filtered} />

        {viewTab === "heatmap" ? (
          <HeatmapView records={filtered} />
        ) : compareMode && compareA && compareB ? (
          <CompareView a={compareA} b={compareB} essayTask={essayTask} essays={essays} />
        ) : selected ? (
          <DetailView selected={selected} essayTask={essayTask} essays={essays} covered={covered} missing={missing} extra={extra} pct={pct} refresh={refresh} onRerun={handleRerun} />
        ) : records.length === 0 ? (
          <EmptyState type="no-data" onAdd={() => setShowAdd(true)} />
        ) : sorted.length === 0 ? (
          <EmptyState type="no-results" />
        ) : compareMode ? (
          <EmptyState type="compare" />
        ) : (
          <EmptyState type="select" />
        )}
      </div>
    </div>
  );
}
