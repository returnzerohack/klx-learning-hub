"use client";

import * as React from "react";
import { Check, FileUp, Globe, Loader2, RotateCcw, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { api, upload } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/misc";
import { EmptyState, ErrorState, LoadingBlock, MethodNote, Notice } from "@/components/data/states";
import { cn } from "@/lib/utils";
import { StatusPill } from "./ImpactInspector";
import type { ReviewItem, TraceStep } from "./types";

const ENTITY_LABEL: Record<ReviewItem["entity"], string> = {
  regulation: "Regulation", obligation: "Obligation", mapping: "Role mapping", competency: "Competency", requirement: "Requirement", resource: "Course link",
};

interface Queue { items: ReviewItem[]; pending: number; history: { entity: string; id: string; decision: string; comment: string | null; actor: string; role: string; at: string }[] }

export function ReviewQueue({ focusRegulation, onChanged }: { focusRegulation?: string | null; onChanged: () => void }) {
  const q = useApi<Queue>("/api/regdna/reviews");
  const act = useAction();
  const [filter, setFilter] = React.useState<"draft" | "validated" | "rejected" | "all">("draft");
  const [comment, setComment] = React.useState("");
  const [reg, setReg] = React.useState<string>(focusRegulation || "");
  React.useEffect(() => { if (focusRegulation) setReg(focusRegulation); }, [focusRegulation]);

  const items = (q.data?.items || []).filter((i) => (filter === "all" || i.review_status === filter) && (!reg || i.regulation_id === reg || i.id === reg));
  const regs = (q.data?.items || []).filter((i) => i.entity === "regulation");
  const groups = new Map<string, ReviewItem[]>();
  for (const i of items) groups.set(i.regulation_id || "_", [...(groups.get(i.regulation_id || "_") || []), i]);

  const decide = (list: ReviewItem[], decision: "validated" | "rejected" | "draft") =>
    act.run(async () => {
      const r = await api<{ done: number; errors: { id: string; error: string }[] }>("/api/regdna/reviews/bulk",
        { body: { items: list.map((i) => ({ entity: i.entity, id: i.id })), decision, comment: comment.trim() || null } });
      q.reload(); onChanged();
      if (r.errors.length) toast.warning(`${r.errors.length} item(s) need a comment: ${r.errors[0].error}`);
      return r;
    }, (r) => `${r.done} item(s) ${decision === "validated" ? "validated" : decision === "rejected" ? "rejected" : "returned to draft"}.`);

  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  if (!q.data) return <LoadingBlock rows={8} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Review status" value={filter} onChange={setFilter} size="sm"
          options={[{ value: "draft", label: `To review (${q.data.pending})` }, { value: "validated", label: "Validated" }, { value: "rejected", label: "Rejected" }, { value: "all", label: "All" }]} />
        <select aria-label="Regulation" value={reg} onChange={(e) => setReg(e.target.value)} className="h-8 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 text-xs">
          <option value="">All regulations</option>
          {regs.map((r) => <option key={r.id} value={r.id}>{(r.detail.code as string) || r.title.slice(0, 40)}</option>)}
        </select>
        <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Review comment (required to validate unverified items)" className="h-8 min-w-72 flex-1 text-xs" aria-label="Review comment" />
      </div>
      {!items.length ? <EmptyState title="Nothing here" className="py-10">No {filter === "all" ? "" : filter} items{reg ? " for this regulation" : ""}.</EmptyState> : (
        [...groups.entries()].map(([rid, list]) => {
          const head = regs.find((r) => r.id === rid);
          return (
            <Card key={rid} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 border-b border-line bg-subtle/60 px-4 py-2.5">
                <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{head ? head.title : "Not linked to a regulation"}</p>
                {filter !== "validated" && <Button size="sm" variant="primary" onClick={() => decide(list.filter((i) => i.review_status !== "validated"), "validated")} loading={act.busy}><Check /> Validate all ({list.filter((i) => i.review_status !== "validated").length})</Button>}
                {filter === "draft" && <Button size="sm" variant="ghost" onClick={() => decide(list, "rejected")} disabled={act.busy}><X /> Reject all</Button>}
              </div>
              <ul className="divide-y divide-line">
                {list.map((i) => (
                  <li key={`${i.entity}:${i.id}`} className="flex items-start gap-3 px-4 py-3">
                    <Badge tone="outline" className="mt-0.5 w-24 justify-center">{ENTITY_LABEL[i.entity]}</Badge>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="font-medium text-ink">{i.title}</p>
                      <ItemDetail item={i} />
                      <p className="mt-1 text-2xs text-ink-3">{i.provenance} · {i.confidence_label} · v{i.version}{i.reviewed_by ? ` · reviewed by ${i.reviewed_by}` : ""}{i.review_comment ? ` · ${i.review_comment}` : ""}</p>
                    </div>
                    <StatusPill status={i.review_status} />
                    <div className="flex shrink-0 gap-1">
                      {i.review_status !== "validated" && <Button size="icon-sm" variant="ghost" aria-label="Validate" title="Validate" onClick={() => decide([i], "validated")} disabled={act.busy}><Check className="text-ok-700" /></Button>}
                      {i.review_status !== "rejected" && <Button size="icon-sm" variant="ghost" aria-label="Reject" title="Reject" onClick={() => decide([i], "rejected")} disabled={act.busy}><X className="text-crit-700" /></Button>}
                      {i.review_status !== "draft" && <Button size="icon-sm" variant="ghost" aria-label="Back to draft" title="Back to draft" onClick={() => decide([i], "draft")} disabled={act.busy}><RotateCcw /></Button>}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })
      )}
      {q.data.history.length > 0 && (
        <details className="rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3 text-xs">
          <summary className="cursor-pointer font-medium text-ink">Review history</summary>
          <ul className="mt-2 space-y-1 text-2xs text-ink-2">
            {q.data.history.map((h, n) => <li key={n}>{new Date(h.at + "Z").toLocaleString("en-GB")} · {h.actor} ({h.role}) · {h.decision} {h.entity} {h.id}{h.comment ? ` — ${h.comment}` : ""}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function ItemDetail({ item }: { item: ReviewItem }) {
  const d = item.detail as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (item.entity === "obligation") return (
    <>
      {d.quote && <p className="mt-1 border-l-2 border-line-strong pl-2 text-2xs italic text-ink-2">“{String(d.quote).slice(0, 260)}” <span className={cn("not-italic font-medium", d.quote_verified ? "text-ok-700" : "text-warn-700")}>{d.quote_verified ? "verified" : "not verified"}</span></p>}
      {d.source && <p className="mt-0.5 truncate text-2xs text-ink-2">{String(d.source).startsWith("http") ? <a href={d.source} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">{d.source}</a> : d.source}{d.location ? ` · ${d.location}` : ""}</p>}
    </>
  );
  if (item.entity === "mapping") return <p className="mt-0.5 text-2xs text-ink-2">Training: {d.pifor_course} · Target groups: {(d.roles || []).join(", ")}{d.rationale ? ` · ${d.rationale}` : ""}</p>;
  if (item.entity === "regulation") return <p className="mt-0.5 text-2xs text-ink-2">{[d.authority, d.jurisdiction, d.effective_date].filter(Boolean).join(" · ")} {d.source && String(d.source).startsWith("http") && <a href={d.source} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">source</a>}</p>;
  if (d.rationale || d.description) return <p className="mt-0.5 text-2xs text-ink-2">{d.rationale || d.description}</p>;
  return null;
}

/** Web research over the PIFOR trainings and document import. */
export function ImportDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [mode, setMode] = React.useState<"research" | "document">("research");
  const codes = useApi<{ code: string; course_title: string | null; roles: string[] }[]>(open ? "/api/regdna/pifor-codes" : null);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [running, setRunning] = React.useState<string | null>(null);
  const [log, setLog] = React.useState<{ code: string; ok: boolean; text: string; trace?: TraceStep[] }[]>([]);
  const [file, setFile] = React.useState<File | null>(null);
  const [meta, setMeta] = React.useState({ code: "", title: "", authority: "", jurisdiction: "" });
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<Record<string, unknown> | null>(null);

  const research = async () => {
    setLog([]);
    for (const code of [...picked]) {
      setRunning(code);
      try {
        const r = await api<{ ok: boolean; regulation?: string; error?: string; obligations?: number; rejected_unsupported?: number; competencies?: number; course_links?: number; trace: TraceStep[] }>("/api/regdna/research", { body: { code } });
        setLog((l) => [...l, { code, ok: r.ok, trace: r.trace, text: r.ok ? `${r.regulation}: ${r.obligations ?? 0} obligation(s), ${r.rejected_unsupported ?? 0} rejected as unsupported, ${r.competencies ?? 0} competenc(ies), ${r.course_links ?? 0} course link(s)` : r.error || "failed" }]);
      } catch (e) {
        setLog((l) => [...l, { code, ok: false, text: (e as Error).message }]);
      }
    }
    setRunning(null);
    onDone();
  };

  const ingest = async () => {
    if (!file) return;
    setBusy(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      Object.entries(meta).forEach(([k, v]) => v.trim() && fd.set(k, v.trim()));
      const r = await upload<Record<string, unknown>>("/api/regdna/documents", fd);
      setResult(r);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !running && !busy && onOpenChange(o)}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Import regulation</DialogTitle>
          <DialogDescription>Everything imported is a draft until a Training administrator validates it.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <Segmented label="Import mode" value={mode} onChange={setMode}
            options={[{ value: "research", label: "Research the web" }, { value: "document", label: "Upload a document" }]} />
          {mode === "research" ? (
            <>
              <p className="text-xs text-ink-2">For each mandatory training, the agents search official sources for the regulation behind it, quote the obligations word for word, and propose competencies and catalogue courses. Only course titles and codes leave the hub; no employee data is sent.</p>
              {codes.data ? (
                <ul className="grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
                  {codes.data.map((c) => (
                    <li key={c.code}>
                      <label className="flex cursor-pointer items-start gap-2 rounded-md border border-line px-2.5 py-1.5 text-xs hover:bg-subtle">
                        <input type="checkbox" className="mt-0.5" checked={picked.has(c.code)} disabled={!!running}
                          onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(c.code); else n.delete(c.code); return n; })} />
                        <span className="min-w-0"><span className="font-medium">{c.code}</span> <span className="text-ink-2">{c.course_title}</span></span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : <LoadingBlock rows={3} />}
              {log.length > 0 && (
                <ul className="space-y-1 rounded-md bg-subtle p-2.5 text-2xs">
                  {log.map((l) => (
                    <li key={l.code}>
                      <span className={l.ok ? "text-ok-700" : "text-crit-700"}>{l.ok ? "✓" : "✕"} {l.code}</span> <span className="text-ink-2">{l.text}</span>
                      {l.trace && <span className="block pl-4 text-ink-3">{l.trace.slice(1).map((t) => `${t.agent.replace(" Agent", "")} (${t.mode}, ${(t.ms / 1000).toFixed(1)} s)`).join(" → ")}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {running && <p className="flex items-center gap-2 text-xs text-ink-2"><Loader2 className="size-3.5 animate-spin" /> Researching {running} ({log.length + 1} of {picked.size}). Each takes about 30 seconds.</p>}
              <MethodNote>Web research uses the configured OpenRouter key and is billed per search by OpenRouter.</MethodNote>
            </>
          ) : (
            <>
              <label className="flex cursor-pointer flex-col items-center gap-2 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong px-4 py-6 text-center text-xs text-ink-2 hover:bg-subtle">
                <FileUp className="size-6 text-teal-700" />
                {file ? <span className="font-medium text-ink">{file.name}</span> : "PDF, DOCX, TXT, or structured JSON / CSV"}
                <input type="file" className="sr-only" accept=".pdf,.docx,.txt,.md,.json,.csv" onChange={(e) => setFile(e.target.files?.[0] || null)} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["code", "title", "authority", "jurisdiction"] as const).map((k) => (
                  <div key={k} className="space-y-1"><Label htmlFor={`m-${k}`}>{k[0].toUpperCase() + k.slice(1)} <span className="text-ink-3">(optional)</span></Label>
                    <Input id={`m-${k}`} value={meta[k]} onChange={(e) => setMeta({ ...meta, [k]: e.target.value })} /></div>
                ))}
              </div>
              {result && (
                <Notice tone="info" title="Document imported">
                  {String(result.regulation)}: {String(result.obligations ?? 0)} obligation(s) with exact quotes from {String(result.sections)} section(s); {String(result.rejected_unsupported ?? 0)} rejected as unsupported.
                  {Array.isArray(result.injection_flags) && result.injection_flags.length > 0 && " Instruction-like text was found in the document and treated as data only."}
                </Notice>
              )}
              <MethodNote>Candidate obligations are sentences with a normative verb (shall, must, doit…), quoted exactly with their section and page. With a model configured, it proposes more, and any quote not found in the document is rejected.</MethodNote>
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={!!running || busy}>Close</Button>
          {mode === "research"
            ? <Button variant="primary" onClick={research} disabled={!picked.size} loading={!!running}><Globe /> Research {picked.size || ""} training{picked.size === 1 ? "" : "s"}</Button>
            : <Button variant="primary" onClick={ingest} disabled={!file} loading={busy}><Upload /> Import and extract</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PublishDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [notes, setNotes] = React.useState("");
  const act = useAction();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Publish a mapping version</DialogTitle>
          <DialogDescription>Saves the validated mapping and its impact as a version managers can compare.</DialogDescription></DialogHeader>
        <DialogBody><Label htmlFor="vnotes">Notes</Label><Textarea id="vnotes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="What changed" /></DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" loading={act.busy} onClick={() => act.run(() => api<{ version: number }>("/api/regdna/versions", { body: { notes: notes || null } }),
            (r) => `Version ${r.version} published.`).then((r) => { if (r) { onOpenChange(false); onDone(); } })}>Publish version</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
