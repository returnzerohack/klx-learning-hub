"use client";

import * as React from "react";
import { Check, ClipboardCheck, GitCompare, Route, Send, UserCheck, X } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label, Textarea } from "@/components/ui/input";
import { EmptyState, ErrorState, LoadingBlock, MethodNote, Notice } from "@/components/data/states";
import { cn } from "@/lib/utils";
import { LEVELS, type Pathway } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-GB");

function Panel({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("flex min-w-0 flex-col", className)}>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h3 className="flex-1 text-sm font-semibold text-ink">{title}</h3>
        {action}
      </div>
      <div className="min-h-0 flex-1 p-4">{children}</div>
    </Card>
  );
}

/** Stacked bar: verified gap / missing evidence / satisfied. */
function StackBar({ g, m, s, max }: { g: number; m: number; s: number; max: number }) {
  const w = (n: number) => `${(100 * n) / Math.max(1, max)}%`;
  return (
    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-subtle" role="img" aria-label={`${g} verified gaps, ${m} missing evidence, ${s} satisfied`}>
      <span className="bg-crit" style={{ width: w(g) }} />
      <span className="bg-warn" style={{ width: w(m) }} />
      <span className="bg-ok" style={{ width: w(s) }} />
    </div>
  );
}

function Legend() {
  return (
    <p className="mt-3 flex flex-wrap gap-3 text-2xs text-ink-2">
      <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-crit" />Verified gap</span>
      <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-warn" />Missing evidence</span>
      <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-ok" />Satisfied</span>
    </p>
  );
}

export function PathwayCard({ p, role, onChanged, compact }: { p: Pathway; role: string; onChanged: () => void; compact?: boolean }) {
  const act = useAction();
  const call = (path: string, msg: string) => act.run(() => api(path, { method: "POST" }), () => msg).then((r) => r && onChanged());
  const tr = p.tracking;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start gap-2 border-b border-line px-4 py-3">
        <Route className="mt-0.5 size-4 text-teal-700" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">{p.title}</p>
          <p className="text-2xs text-ink-2">{p.objective}</p>
        </div>
        <Badge tone={p.priority === "High" ? "crit" : p.priority === "Medium" ? "warn" : "ok"}>{p.priority} priority</Badge>
        <Badge tone={p.status === "published" ? "teal" : p.status === "rejected" ? "crit" : "outline"}>{p.status === "proposed" ? "Proposed — awaiting approval" : p.status}</Badge>
      </div>
      {!compact && (
        <ol className="divide-y divide-line">
          {p.steps.map((s) => (
            <li key={s.seq} className="flex items-start gap-3 px-4 py-2 text-xs">
              <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold",
                s.kind === "course" ? "bg-teal-50 text-teal-800" : "bg-subtle text-ink-2")}>{s.seq}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">{s.title}{s.kind === "course" && s.provider ? <span className="font-normal text-ink-2"> · {s.provider}</span> : null}</p>
                <p className="text-2xs text-ink-2">{s.why}</p>
              </div>
              {s.kind === "course" && <span className="shrink-0 text-2xs text-ink-2">{s.level ? `L${s.level} ${LEVELS[s.level]}` : ""}{s.hours ? ` · ${s.hours.toFixed(1)} h` : ""}</span>}
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-subtle/50 px-4 py-2.5 text-2xs text-ink-2">
        <span>{p.steps.filter((s) => s.kind === "course").length} course(s){p.effort_hours ? ` · ${p.effort_hours.toFixed(1)} h` : ""}</span>
        {p.scope?.priority_basis && <span>{p.scope.priority_basis}</span>}
        {p.coverage_gaps.length > 0 && <span className="text-warn-700">Not covered by any course: {p.coverage_gaps.map((c) => c.name).join(", ")}</span>}
        {tr && <span className="font-medium text-ink">{tr.assigned} assigned · {tr.in_progress} in progress · {tr.completed} completed</span>}
        {p.manager_approvals > 0 && <span>{p.manager_approvals} manager approval(s)</span>}
        <span className="ml-auto flex gap-2">
          {role === "Training" && p.status === "proposed" && (
            <>
              <Button size="sm" variant="ghost" onClick={() => call(`/api/regdna/pathways/${p.id}/reject`, "Pathway rejected.")} disabled={act.busy}><X /> Reject</Button>
              <Button size="sm" variant="primary" onClick={() => call(`/api/regdna/pathways/${p.id}/publish`, "Pathway approved and published to learning paths.")} loading={act.busy}><Check /> Approve and publish</Button>
            </>
          )}
          {role === "Manager" && p.status === "published" && (
            <Button size="sm" variant="primary" onClick={() => call(`/api/regdna/pathways/${p.id}/approve`, "Approved: assigned to team members with a gap.")} loading={act.busy}><UserCheck /> Approve for my team</Button>
          )}
        </span>
      </div>
    </Card>
  );
}

export function TrainingView({ onReview, onChanged, refreshKey, onGenerate, generating }: {
  onReview: () => void; onChanged: () => void; refreshKey: number; onGenerate: (regulationId: string) => void; generating: boolean;
}) {
  const { data: d, error, reload } = useApi<any>("/api/regdna/training");
  React.useEffect(() => { if (refreshKey) reload(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!d) return <LoadingBlock rows={8} />;
  const maxReg = Math.max(1, ...d.demand.map((r: any) => r.verified_gaps + r.missing_evidence));
  const maxBu = Math.max(1, ...d.gaps_by_bu.map((r: any) => r.verified_gaps + r.missing_evidence + r.satisfied));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Regulatory learning demand">
          {d.demand.length ? (
            <ul className="space-y-3">
              {d.demand.map((r: any) => (
                <li key={r.regulation_id} className="text-xs">
                  <div className="mb-1 flex items-center justify-between gap-2"><span className="truncate font-medium text-ink">{r.code}</span>
                    <span className="flex shrink-0 items-center gap-2"><span className="tnum text-ink-2">{fmt(r.affected)} affected</span>
                      <Button size="sm" variant="ghost" className="h-6 px-2 text-2xs" onClick={() => onGenerate(r.regulation_id)} disabled={generating}><Route className="size-3" /> Generate pathway</Button></span></div>
                  <StackBar g={r.verified_gaps} m={r.missing_evidence} s={0} max={maxReg} />
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No validated regulation yet" className="py-6">Validate imported regulations to see demand.</EmptyState>}
          <Legend />
        </Panel>
        <Panel title="Competency gaps by business unit">
          {d.gaps_by_bu.length ? (
            <ul className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {d.gaps_by_bu.map((r: any) => (
                <li key={r.bu} className="grid grid-cols-[8rem_1fr_3.5rem] items-center gap-2 text-xs">
                  <span className="truncate text-ink" title={r.bu}>{r.bu}</span>
                  <StackBar g={r.verified_gaps} m={r.missing_evidence} s={r.satisfied} max={maxBu} />
                  <span className="tnum text-right text-ink-2">{fmt(r.verified_gaps)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-ink-2">No gaps.</p>}
          <Legend />
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Learning coverage">
          <p className="tnum text-3xl font-semibold text-ink">{d.coverage.covered}<span className="text-lg text-ink-2"> / {d.coverage.total}</span></p>
          <p className="text-xs text-ink-2">validated competencies with a course at the required level</p>
          {d.unmapped_competencies.length > 0 && (
            <div className="mt-3">
              <p className="text-2xs font-semibold uppercase tracking-wide text-ink-2">Without any course</p>
              <ul className="mt-1 space-y-1.5 text-xs">
                {d.unmapped_competencies.map((c: any) => (
                  <li key={c.competency_id}><span className="font-medium">{c.name}</span>
                    {c.suggestions.length > 0 && <span className="block text-2xs text-ink-2">Catalogue candidates: {c.suggestions.map((s: any) => s.title).slice(0, 2).join("; ")}</span>}</li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
        <Panel title="Pending validation" action={<Button size="sm" variant="secondary" onClick={onReview}><ClipboardCheck /> Open review queue</Button>}>
          <p className="tnum text-3xl font-semibold text-ink">{fmt(d.pending_validation)}</p>
          <p className="text-xs text-ink-2">AI or imported items waiting for a decision. None of them affect metrics or assignments.</p>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {Object.entries(d.pending_by_entity).map(([k, v]) => <Badge key={k} tone="warn">{String(v)} {k}</Badge>)}
          </ul>
        </Panel>
        <Panel title="Pathway adoption">
          {d.pathways.length ? (
            <ul className="space-y-2 text-xs">
              {d.pathways.map((p: Pathway) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">{p.title}</span>
                  <span className="shrink-0 text-2xs text-ink-2">{p.status === "published" && p.tracking ? `${p.tracking.completed}/${p.tracking.assigned} done` : p.status}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-ink-2">No pathway generated yet. Select a validated regulation in the explorer and choose Generate learning path.</p>}
        </Panel>
      </div>
      {d.pathways.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">Recommended learning pathways</h3>
          {d.pathways.map((p: Pathway) => <PathwayCard key={p.id} p={p} role="Training" onChanged={() => { reload(); onChanged(); }} />)}
        </section>
      )}
      <MethodNote>Only validated mappings count. A verified gap means completions show a lower level than required, or the linked mandatory training is overdue. Missing evidence means no completion maps to the competency yet.</MethodNote>
    </div>
  );
}

export function ManagerView({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const { data: d, error, reload } = useApi<any>("/api/regdna/team");
  const [diffOpen, setDiffOpen] = React.useState(false);
  const [reassess, setReassess] = React.useState<{ entity: string; id: string; label: string } | null>(null);
  React.useEffect(() => { if (refreshKey) reload(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!d) return <LoadingBlock rows={8} />;
  return (
    <div className="space-y-4">
      {d.pending_actions.length > 0 && (
        <Notice tone="warn" title={`${d.pending_actions.length} pathway(s) to review`}>
          Training published regulatory pathways relevant to your team. Approving assigns them to team members with an open gap only.
        </Notice>
      )}
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Competency readiness" action={<Button size="sm" variant="secondary" onClick={() => setDiffOpen(true)} disabled={!d.versions.length}><GitCompare /> What changed for my team?</Button>}>
          {d.competencies.length ? (
            <ul className="space-y-3">
              {d.competencies.map((c: any) => {
                const total = c.counts.verified_gap + c.counts.missing_evidence + c.counts.satisfied;
                return (
                  <li key={c.id} className="text-xs">
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate font-medium text-ink">{c.name} <span className="font-normal text-ink-2">· level {c.required} {LEVELS[c.required]}</span></span>
                      <span className="tnum shrink-0 text-ink-2">{c.coverage}% ready</span>
                    </div>
                    <StackBar g={c.counts.verified_gap} m={c.counts.missing_evidence} s={c.counts.satisfied} max={total} />
                    <button className="mt-1 text-2xs font-medium text-teal-700 hover:underline" onClick={() => setReassess({ entity: "competency", id: c.id, label: c.name })}>Request reassessment</button>
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState title="No validated regulatory requirement applies to your team" className="py-6" />}
          <Legend />
        </Panel>
        <Panel title="Regulations affecting your team">
          <ul className="space-y-2 text-xs">
            {d.regulations.map((r: any) => (
              <li key={r.id}><span className="font-medium text-ink">{r.code}</span><span className="block text-2xs text-ink-2">{r.title}</span>
                <button className="text-2xs font-medium text-teal-700 hover:underline" onClick={() => setReassess({ entity: "regulation", id: r.id, label: r.code })}>Request reassessment</button></li>
            ))}
            {!d.regulations.length && <li className="text-ink-2">None.</li>}
          </ul>
          {d.roles.length > 0 && <p className="mt-3 text-2xs text-ink-2"><span className="font-medium text-ink">Roles in scope:</span> {d.roles.join(", ")}</p>}
        </Panel>
      </div>
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-ink">Regulatory pathways for your team</h3>
        {d.pathways.length ? d.pathways.map((p: Pathway) => <PathwayCard key={p.id} p={p} role="Manager" onChanged={() => { reload(); onChanged(); }} />)
          : <p className="text-xs text-ink-2">No published pathway applies to your team yet.</p>}
      </section>
      <DiffDialog open={diffOpen} onOpenChange={setDiffOpen} versions={d.versions} />
      <ReassessDialog target={reassess} onClose={() => setReassess(null)} />
    </div>
  );
}

function DiffDialog({ open, onOpenChange, versions }: { open: boolean; onOpenChange: (o: boolean) => void; versions: { number: number; published_at: string; notes: string | null }[] }) {
  const [a, setA] = React.useState<string>("");
  const from = a || String(versions[0]?.number ?? "");
  const { data: d, error, loading } = useApi<any>(open && from ? `/api/regdna/versions/diff?a=${from}&b=current` : null);
  const empty = d && !d.new_obligations.length && !d.removed_obligations.length && !d.changed_obligations.length && !d.newly_affected_roles.length && !d.new_competency_requirements.length && !d.training_adjustments.length;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>What changed for my team?</DialogTitle>
          <DialogDescription>
            Since version{" "}
            <select aria-label="Compare from version" value={from} onChange={(e) => setA(e.target.value)} className="rounded border border-line-strong bg-surface px-1 text-xs">
              {versions.map((v) => <option key={v.number} value={v.number}>{v.number} ({new Date(v.published_at).toLocaleDateString("en-GB")})</option>)}
            </select>{" "}to the current validated mapping
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4 text-xs">
          {loading && !d ? <LoadingBlock rows={5} /> : error ? <ErrorState error={error} /> : d && (empty ? <p className="text-ink-2">Nothing changed for your team.</p> : (
            <>
              <DiffList title="New obligations" rows={d.new_obligations} tone="crit" />
              <DiffList title="Changed obligations" rows={d.changed_obligations} tone="warn" />
              <DiffList title="Removed obligations" rows={d.removed_obligations} tone="ok" />
              {d.newly_affected_roles.length > 0 && <div><p className="mb-1 font-semibold text-ink">Newly affected roles</p><p className="text-ink-2">{d.newly_affected_roles.join(", ")}</p></div>}
              {d.new_competency_requirements.length > 0 && (
                <div><p className="mb-1 font-semibold text-ink">New competency requirements</p>
                  <ul className="space-y-0.5">{d.new_competency_requirements.map((c: any) => <li key={c.id}>{c.name}: level {c.required}{c.previous ? ` (was ${c.previous})` : " (new)"}</li>)}</ul></div>
              )}
              {d.training_adjustments.length > 0 && (
                <div><p className="mb-1 font-semibold text-ink">Required training adjustments</p>
                  <ul className="space-y-1">{d.training_adjustments.map((t: any) => (
                    <li key={t.competency_id}><span className="font-medium">{t.name}</span>: {t.newly_in_gap} newly in gap, {t.gaps_closed} closed
                      {t.courses.length > 0 && <span className="block text-2xs text-ink-2">Courses: {t.courses.map((c: any) => c.title).join("; ")}</span>}</li>
                  ))}</ul></div>
              )}
            </>
          ))}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function DiffList({ title, rows, tone }: { title: string; rows: any[]; tone: "crit" | "warn" | "ok" }) {
  if (!rows.length) return null;
  return (
    <div>
      <p className="mb-1 flex items-center gap-2 font-semibold text-ink">{title} <Badge tone={tone}>{rows.length}</Badge></p>
      <ul className="space-y-1">{rows.map((o) => <li key={o.id}><span className="font-medium">{o.regulation} {o.reference}</span> <span className="text-ink-2">— {o.description}</span></li>)}</ul>
    </div>
  );
}

function ReassessDialog({ target, onClose }: { target: { entity: string; id: string; label: string } | null; onClose: () => void }) {
  const [note, setNote] = React.useState("");
  const act = useAction();
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Request reassessment</DialogTitle><DialogDescription>{target?.label}. Training administrators are notified.</DialogDescription></DialogHeader>
        <DialogBody><Label htmlFor="rnote">What should be reassessed?</Label><Textarea id="rnote" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: this obligation does not apply to our desk because…" /></DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={note.trim().length < 5} loading={act.busy}
            onClick={() => act.run(() => api("/api/regdna/reassessment", { body: { entity: target!.entity, id: target!.id, note: note.trim() } }), () => "Request sent to Training.")
              .then((r) => { if (r) { setNote(""); onClose(); } })}><Send /> Send request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
