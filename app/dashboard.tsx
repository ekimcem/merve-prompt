"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { RecordRow, EssayTask } from "@/lib/db";

type SortKey = "coverage" | "index" | "tag";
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

/* ---------- sorting / filtering ---------- */

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "coverage", label: "Coverage %" },
  { key: "index", label: "Prompt #" },
  { key: "tag", label: "Tag" },
];

function collectTags(rows: RecordRow[]): string[] {
  const set = new Set<string>();
  for (const r of rows) if (r.prompt_tag) set.add(r.prompt_tag);
  return [...set].sort();
}

function sortRecords(rows: RecordRow[], key: SortKey): RecordRow[] {
  return [...rows].sort((a, b) => {
    if (key === "coverage") return (coverage(b) ?? -1) - (coverage(a) ?? -1);
    if (key === "tag") {
      const ta = a.prompt_tag ?? "";
      const tb = b.prompt_tag ?? "";
      return ta.localeCompare(tb) || (a.parts_index ?? a.id) - (b.parts_index ?? b.id);
    }
    return (a.parts_index ?? a.id) - (b.parts_index ?? b.id);
  });
}

/* ---------- Add Prompt Modal ---------- */

type PipelineStep = {
  step: string;
  message: string;
  status: "active" | "done" | "error";
};

const STEP_ORDER = ["prepare", "eval", "save", "align"];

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

function AddPromptModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [prompt, setPrompt] = useState("");
  const [tag, setTag] = useState("CUSTOM");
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
        body: JSON.stringify({ prompt, tag }),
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
      <div
        className="w-full max-w-xl rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
          <h3 className="text-sm font-bold">New Prompt</h3>
          {!running && (
            <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-600 text-lg leading-none">&times;</button>
          )}
        </div>

        <div className="p-5 space-y-4">
          <div>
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
          <button
            type="button"
            onClick={onClose}
            disabled={running}
            className="rounded px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-700 disabled:opacity-40"
          >
            Close
          </button>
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

/* ---------- Main Dashboard ---------- */

export function Dashboard({ records, essayTask }: { records: RecordRow[]; essayTask: EssayTask }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<number>(records[0]?.id ?? 0);
  const [sortKey, setSortKey] = useState<SortKey>("coverage");
  const [tagFilter, setTagFilter] = useState<TagFilter>("ALL");
  const [showAdd, setShowAdd] = useState(false);
  const [, startTransition] = useTransition();

  const allTags = useMemo(() => collectTags(records), [records]);

  const filtered = useMemo(() => {
    if (tagFilter === "ALL") return records;
    return records.filter((r) => r.prompt_tag === tagFilter);
  }, [records, tagFilter]);

  const sorted = useMemo(() => sortRecords(filtered, sortKey), [filtered, sortKey]);
  const selected = records.find((r) => r.id === selectedId);

  const covered = selected ? parseJsonArray(selected.alignment_covered) : [];
  const missing = selected ? parseJsonArray(selected.alignment_missing) : [];
  const extra = selected ? parseJsonArray(selected.alignment_extra) : [];
  const pct = selected ? coverage(selected) : null;

  const refresh = useCallback(() => {
    startTransition(() => router.refresh());
  }, [router, startTransition]);

  const handleDelete = useCallback(async (id: number) => {
    if (!confirm("Delete this prompt and its results?")) return;
    const res = await fetch(`/api/prompts/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (selectedId === id) setSelectedId(records.find((r) => r.id !== id)?.id ?? 0);
      refresh();
    }
  }, [selectedId, records, refresh]);

  return (
    <div className="flex h-screen overflow-hidden">
      {showAdd && (
        <AddPromptModal
          onClose={() => setShowAdd(false)}
          onDone={refresh}
        />
      )}

      {/* Sidebar */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between">
            <h1 className="text-sm font-bold tracking-tight">Essay Eval</h1>
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="rounded-md bg-blue-600 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-blue-700 transition-colors"
            >
              + New
            </button>
          </div>

          {/* Tag filter */}
          <div className="flex gap-1 flex-wrap">
            {["ALL", ...allTags].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTagFilter(t)}
                className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  tagFilter === t
                    ? "bg-zinc-800 text-white"
                    : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {/* Sort */}
          <div className="flex gap-1">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSortKey(opt.key)}
                className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  sortKey === opt.key
                    ? "bg-zinc-600 text-white"
                    : "bg-zinc-50 text-zinc-400 hover:bg-zinc-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
            <span className="ml-auto text-[10px] text-zinc-400 self-center">{filtered.length}/{records.length}</span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto">
          {sorted.map((r) => {
            const p = coverage(r);
            const active = r.id === selectedId;
            return (
              <div
                key={r.id}
                className={`group flex w-full items-center gap-1.5 border-b border-zinc-100 px-3 py-2 text-left transition-colors ${
                  active
                    ? "bg-blue-50 border-l-2 border-l-blue-500"
                    : "hover:bg-zinc-50 border-l-2 border-l-transparent"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  className="flex flex-1 min-w-0 items-center gap-1.5"
                >
                  <span className="shrink-0 w-5 text-center text-[10px] font-mono font-bold text-zinc-400">
                    {r.parts_index ?? r.id}
                  </span>
                  <TagBadge tag={r.prompt_tag} />
                  <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-600">
                    {r.parts_prompt?.slice(0, 50) ?? "—"}
                  </span>
                  <ScorePill pct={p} />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(r.id)}
                  className="shrink-0 opacity-0 group-hover:opacity-100 text-zinc-300 hover:text-red-500 text-xs transition-opacity px-0.5"
                  title="Delete"
                >
                  &times;
                </button>
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Main content */}
      {selected ? (
        <main className="flex flex-1 flex-col overflow-hidden">
          <header className="flex shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-6 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold">Variant #{selected.parts_index ?? selected.id}</h2>
              <TagBadge tag={selected.prompt_tag} />
              <span className="text-[10px] text-zinc-300">·</span>
              <p className="text-[10px] text-zinc-400">{formatDate(selected.created_at)}</p>
            </div>
            <div className="flex items-center gap-2">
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

          <div className="flex flex-1 overflow-hidden divide-x divide-zinc-200">
            {/* Left: Prompt + Essay */}
            <div className="flex w-1/3 flex-col overflow-hidden">
              <div className="shrink-0 bg-zinc-50 px-4 py-2 border-b border-zinc-200">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Prompt + Student Essay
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
                  <p className="text-xs leading-relaxed text-zinc-600 whitespace-pre-wrap">{essayTask.question}</p>
                </div>
                <div>
                  <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-violet-500">Student Essay</h4>
                  <p className="text-xs leading-relaxed text-zinc-600 whitespace-pre-wrap">{essayTask.answer}</p>
                </div>
              </div>
            </div>

            {/* Center: AI Output */}
            <div className="flex w-1/3 flex-col overflow-hidden">
              <div className="shrink-0 bg-zinc-50 px-4 py-2 border-b border-zinc-200">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">AI Output</span>
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-3">
                <div className="text-xs leading-relaxed text-zinc-700 whitespace-pre-wrap">{selected.output}</div>
              </div>
            </div>

            {/* Right: Teacher Alignment */}
            <div className="flex w-1/3 flex-col overflow-hidden">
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
      ) : (
        <main className="flex flex-1 items-center justify-center text-sm text-zinc-400">
          {records.length === 0 ? "No prompts yet — click + New to start" : "Select a prompt"}
        </main>
      )}
    </div>
  );
}
