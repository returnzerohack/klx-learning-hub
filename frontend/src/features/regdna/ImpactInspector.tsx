"use client";

import * as React from "react";
import { motion } from "motion/react";
import { CheckCircle2, CircleHelp, Download, ExternalLink, GitBranch, ListChecks, Route, X } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorState, LoadingBlock, MethodNote, Notice } from "@/components/data/states";
import { cn } from "@/lib/utils";
import { LEVELS, STATE_META, type GapState, type Pathway, type Resource } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Detail = any;

const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-GB");

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const tone = status === "validated" ? "ok" : status === "draft" ? "warn" : status === "rejected" ? "crit" : "neutral";
  const label = status === "validated" ? "Validated" : status === "draft" ? "Draft — not validated" : status === "rejected" ? "Rejected" : status;
  return <Badge tone={tone as any} className={className}>{label}</Badge>;
}

function Source({ href, location }: { href?: string | null; location?: string | null }) {
  if (!href) return <span className="text-ink-3">No source</span>;
  const label = href.startsWith("http") ? new URL(href).hostname.replace(/^www\./, "") : href;
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      {href.startsWith("http")
        ? <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-teal-700 hover:underline"><span className="truncate">{label}</span><ExternalLink className="size-3 shrink-0" /></a>
        : <span className="truncate">{label}</span>}
      {location && <span className="truncate text-ink-3">· {location}</span>}
    </span>
  );
}

function Quote({ text, verified }: { text?: string | null; verified?: boolean }) {
  if (!text) return <p className="text-2xs text-warn-700">No source quote</p>;
  return (
    <blockquote className="mt-1.5 border-l-2 border-line-strong pl-2.5 text-2xs italic leading-relaxed text-ink-2">
      “{text.length > 320 ? text.slice(0, 320) + "…" : text}”
      <span className={cn("ml-1.5 not-italic font-medium", verified ? "text-ok-700" : "text-warn-700")}>
        {verified ? "· verified in source" : "· not verified"}
      </span>
    </blockquote>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line px-4 py-3.5 first:border-t-0">
      <h3 className="mb-2 text-2xs font-semibold uppercase tracking-wide text-ink-2">{title}</h3>
      {children}
    </section>
  );
}

function GapCounts({ counts }: { counts: Record<GapState, number> }) {
  const total = Math.max(1, counts.verified_gap + counts.missing_evidence + counts.satisfied);
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-subtle" aria-hidden>
        <span className="bg-crit" style={{ width: `${(100 * counts.verified_gap) / total}%` }} />
        <span className="bg-warn" style={{ width: `${(100 * counts.missing_evidence) / total}%` }} />
        <span className="bg-ok" style={{ width: `${(100 * counts.satisfied) / total}%` }} />
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-2xs">
        {(["verified_gap", "missing_evidence", "satisfied"] as GapState[]).map((s) => (
          <div key={s} title={STATE_META[s].text}>
            <dt className="text-ink-2">{STATE_META[s].label}</dt>
            <dd className={cn("tnum text-sm font-semibold", s === "verified_gap" ? "text-crit-700" : s === "missing_evidence" ? "text-warn-700" : "text-ok-700")}>{fmt(counts[s])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Courses({ rows }: { rows: Resource[] }) {
  if (!rows.length) return <p className="text-2xs text-warn-700">No catalogue course is mapped: learning coverage gap.</p>;
  return (
    <ul className="space-y-1.5">
      {rows.slice(0, 5).map((r) => (
        <li key={r.course_id} className="flex items-start justify-between gap-2 text-xs">
          <span className="min-w-0">
            <span className="block truncate text-ink">{r.title}</span>
            <span className="text-2xs text-ink-2">{r.provider} · up to level {r.level} ({LEVELS[r.level]}){r.mapping_status === "draft" ? " · draft link" : ""}</span>
          </span>
          {r.covers_requirement ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-ok-700" aria-label="Covers the requirement" /> : <span className="text-2xs text-ink-3">below level</span>}
        </li>
      ))}
    </ul>
  );
}

export function ImpactInspector({ nodeId, drafts, role, onClose, onReview, onGenerate, onExport, onWhy }: {
  nodeId: string;
  drafts: boolean;
  role: string;
  onClose: () => void;
  onReview: (regulationId?: string) => void;
  onGenerate: (regulationId: string) => void;
  onExport: () => void;
  onWhy: (personId: string, competencyId: string) => void;
}) {
  const { data: d, error, loading, reload } = useApi<Detail>(`/api/regdna/node/${encodeURIComponent(nodeId)}${drafts ? "?drafts=true" : ""}`);
  const training = role === "Training";
  return (
    <motion.aside
      key={nodeId}
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 24, opacity: 0 }}
      transition={{ type: "spring", stiffness: 420, damping: 38 }}
      className="absolute inset-y-0 right-0 z-20 flex w-[400px] max-w-full flex-col border-l border-line bg-surface shadow-[-8px_0_24px_-12px_rgb(23_52_71/0.18)]"
      aria-label="Impact inspector"
    >
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <GitBranch className="size-4 text-teal-700" aria-hidden />
        <p className="flex-1 text-sm font-semibold text-ink">Impact inspector</p>
        <button onClick={onClose} className="rounded p-1 text-ink-2 hover:bg-subtle hover:text-ink" aria-label="Close inspector"><X className="size-4" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading && !d ? <div className="p-4"><LoadingBlock rows={6} /></div> : error ? <div className="p-4"><ErrorState error={error} onRetry={reload} /></div> : d && (
          <>
            {d.kind === "regulation" && (
              <>
                <Section title="Regulation">
                  <h2 className="text-base font-semibold leading-snug text-ink">{d.regulation.title}</h2>
                  <div className="mt-2 flex flex-wrap gap-1.5"><StatusPill status={d.regulation.review_status} /><Badge tone="outline">{d.regulation.confidence}</Badge><Badge tone="neutral">{d.regulation.source_type}</Badge></div>
                  <dl className="mt-3 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-xs">
                    {[["Code", d.regulation.code], ["Authority", d.regulation.authority], ["Jurisdiction", d.regulation.jurisdiction],
                      ["Effective date", d.regulation.effective_date], ["Version", d.regulation.version]].map(([k, v]) => (
                      <React.Fragment key={k}><dt className="text-ink-2">{k}</dt><dd className="text-ink">{v || <span className="text-ink-3">Not stated</span>}</dd></React.Fragment>
                    ))}
                    <dt className="text-ink-2">Source</dt><dd className="min-w-0"><Source href={d.regulation.source} /></dd>
                  </dl>
                  <Notice tone={d.regulation.review_status === "validated" ? "info" : "warn"} className="mt-3 text-2xs">{d.uncertainty}</Notice>
                </Section>
                <Section title={`Obligations (${d.obligations.length})`}>
                  <ul className="space-y-3">
                    {d.obligations.map((o: any) => (
                      <li key={o.id} className="text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-ink">{o.reference || "Obligation"}</span>
                          <StatusPill status={o.review_status} />
                        </div>
                        <p className="mt-0.5 leading-relaxed text-ink">{o.description}</p>
                        <Quote text={o.quote} verified={o.quote_verified} />
                        {o.applicability && <p className="mt-1 text-2xs text-ink-2"><span className="font-medium">Applies when:</span> {o.applicability}</p>}
                        {o.controls?.length > 0 && <p className="mt-1 text-2xs text-ink-2"><span className="font-medium">Controls:</span> {o.controls.join("; ")}</p>}
                        <p className="mt-1 text-2xs text-ink-2"><Source href={o.source} location={o.location} /> · {o.confidence}</p>
                      </li>
                    ))}
                  </ul>
                </Section>
                <Section title="Organizational impact">
                  <p className="text-xs text-ink"><span className="tnum text-lg font-semibold">{fmt(d.impact.affected_employees)}</span> affected employee{d.impact.affected_employees === 1 ? "" : "s"} in your scope</p>
                  {d.impact.departments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">{d.impact.departments.slice(0, 10).map((b: any) => <Badge key={b.bu} tone="outline">{b.bu} <span className="tnum ml-1 text-ink-2">{b.people}</span></Badge>)}</div>
                  )}
                  <p className="mt-2 text-2xs text-ink-2"><span className="font-medium text-ink">Roles:</span> {d.impact.roles.join(", ") || "None"}</p>
                  <ul className="mt-2 space-y-1 text-2xs">
                    {d.impact.competencies.map((c: any) => <li key={c.id}><span className="font-medium text-ink">{c.name}</span> <span className="text-ink-2">· level {c.required} ({LEVELS[c.required]})</span></li>)}
                  </ul>
                </Section>
                <Section title="Learning impact">
                  <GapCounts counts={d.learning.counts} />
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div><dt className="text-2xs text-ink-2">Priority</dt><dd className={cn("font-semibold", d.learning.priority === "High" ? "text-crit-700" : d.learning.priority === "Medium" ? "text-warn-700" : "text-ok-700")}>{d.learning.priority}</dd></div>
                    <div><dt className="text-2xs text-ink-2">Estimated effort per person</dt><dd className="tnum font-semibold text-ink">{d.learning.estimated_hours_per_person} h</dd></div>
                  </dl>
                  {d.learning.coverage_gaps.length > 0 && <Notice tone="warn" className="mt-2 text-2xs">No course covers: {d.learning.coverage_gaps.join(", ")}</Notice>}
                  {d.learning.pathways.length > 0 && (
                    <ul className="mt-2 space-y-1 text-2xs">{d.learning.pathways.map((p: Pathway) => <li key={p.id} className="flex items-center gap-1.5"><Route className="size-3 text-teal-700" />{p.title} <Badge tone="outline">{p.status}</Badge></li>)}</ul>
                  )}
                  <MethodNote className="mt-2">Priority: High with any verified gap, Medium with missing evidence only. Effort: shortest covering course per competency.</MethodNote>
                </Section>
              </>
            )}

            {d.kind === "obligation" && (
              <>
                <Section title={`${d.obligation.regulation} · ${d.obligation.reference || "Obligation"}`}>
                  <div className="mb-2 flex gap-1.5"><StatusPill status={d.obligation.review_status} /><Badge tone="outline">{d.obligation.confidence}</Badge></div>
                  <p className="text-sm leading-relaxed text-ink">{d.obligation.description}</p>
                  <Quote text={d.obligation.quote} verified={d.obligation.quote_verified} />
                  <p className="mt-1.5 text-2xs text-ink-2"><Source href={d.obligation.source} location={d.obligation.location} /></p>
                </Section>
                <Section title="Why these roles">
                  {d.codes.length ? d.codes.map((c: any) => (
                    <div key={c.code} className="mb-2 text-xs">
                      <p><span className="font-medium">PIFOR {c.code}</span> <StatusPill status={c.status} /></p>
                      <p className="mt-0.5 text-2xs text-ink-2">{c.rationale}</p>
                      <p className="mt-0.5 text-2xs text-ink-2">Target groups: {c.roles.join(", ")}</p>
                    </div>
                  )) : <p className="text-2xs text-warn-700">Not mapped to any PIFOR code: no employee is linked yet.</p>}
                </Section>
                <Section title={`Affected employees (${fmt(d.people_total)})`}>
                  <PeopleList people={d.people} />
                </Section>
              </>
            )}

            {d.kind === "role" && (
              <>
                <Section title="Organizational role">
                  <h2 className="text-base font-semibold text-ink">{d.role}</h2>
                  <p className="mt-1 text-2xs text-ink-2">PIFOR target group. Membership comes from the deterministic PIFOR rules (category, business unit, role).</p>
                </Section>
                <Section title="Obligations that apply">
                  <ul className="space-y-1 text-xs">{d.obligations.map((o: any) => <li key={o.id}><span className="font-medium">{o.regulation}</span> · {o.reference}</li>)}</ul>
                </Section>
                <Section title={`Employees in scope (${fmt(d.people_total)})`}><PeopleList people={d.people} /></Section>
              </>
            )}

            {d.kind === "competency" && (
              <>
                <Section title="Competency">
                  <h2 className="text-base font-semibold text-ink">{d.competency.name}</h2>
                  <div className="mt-1.5 flex flex-wrap gap-1.5"><StatusPill status={d.competency.review_status} /><Badge tone="outline">{d.competency.confidence}</Badge>
                    {d.competency.required && <Badge tone="teal">Required level {d.competency.required} · {LEVELS[d.competency.required]}</Badge>}</div>
                  {d.competency.description && <p className="mt-2 text-xs text-ink-2">{d.competency.description}</p>}
                </Section>
                <Section title="Employee competency gaps"><GapCounts counts={d.counts} /></Section>
                <Section title="Learning resources"><Courses rows={d.resources} /></Section>
                <Section title="Employees">
                  <ul className="divide-y divide-line">
                    {d.people.map((p: any) => (
                      <li key={p.person_id} className="flex items-center gap-2 py-1.5 text-xs">
                        <span className="min-w-0 flex-1 truncate">{p.name} <span className="text-2xs text-ink-2">{p.bu}</span></span>
                        <Badge tone={STATE_META[p.state as GapState].tone}>{STATE_META[p.state as GapState].label}</Badge>
                        <button className="inline-flex items-center gap-0.5 text-2xs font-medium text-teal-700 hover:underline" onClick={() => onWhy(p.person_id, d.competency.id)}>
                          <CircleHelp className="size-3" /> Why?
                        </button>
                      </li>
                    ))}
                  </ul>
                  <MethodNote className="mt-2">Scale: {Object.entries(d.scale).map(([k, v]) => `${k} ${v}`).join(" · ")}.</MethodNote>
                </Section>
              </>
            )}

            {d.kind === "resource" && (
              <>
                <Section title="Learning resource">
                  <h2 className="text-base font-semibold text-ink">{d.course.title}</h2>
                  <p className="mt-1 text-xs text-ink-2">{d.course.provider} · {d.course.course_id}{d.course.duration_hours ? ` · ${d.course.duration_hours.toFixed(1)} h` : ""}{d.course.active ? "" : " · deactivated"}</p>
                  {d.course.url && <a href={d.course.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-2xs text-teal-700 hover:underline">Open in catalogue provider <ExternalLink className="size-3" /></a>}
                </Section>
                <Section title="Develops">
                  <ul className="space-y-2 text-xs">{d.competencies.map((c: any) => (
                    <li key={c.id}><span className="font-medium">{c.name}</span> up to level {c.level} ({LEVELS[c.level]}) <StatusPill status={c.status} /><p className="text-2xs text-ink-2">{c.rationale}</p></li>
                  ))}</ul>
                </Section>
              </>
            )}
          </>
        )}
      </div>
      {d?.kind === "regulation" && (
        <footer className="grid grid-cols-2 gap-2 border-t border-line p-3">
          <Button size="sm" variant="secondary" onClick={() => onReview(d.regulation.id)} disabled={!training}><ListChecks /> Review mapping</Button>
          <Button size="sm" variant="secondary" onClick={onExport}><Download /> Export report</Button>
          {training && <Button size="sm" variant="primary" className="col-span-2" onClick={() => onGenerate(d.regulation.id)} disabled={d.regulation.review_status !== "validated"}>
            <Route /> Generate learning path</Button>}
        </footer>
      )}
    </motion.aside>
  );
}

function PeopleList({ people }: { people: { person_id: string; name: string; bu: string; role: string | null }[] }) {
  if (!people.length) return <p className="text-2xs text-ink-2">Nobody in your scope.</p>;
  return (
    <ul className="divide-y divide-line text-xs">
      {people.map((p) => <li key={p.person_id} className="flex justify-between gap-2 py-1"><a href={`/people/${p.person_id}`} className="truncate hover:underline">{p.name}</a><span className="shrink-0 text-2xs text-ink-2">{p.bu}</span></li>)}
    </ul>
  );
}

/** "Why is this employee recommended this training?" — the full explanation chain. */
export function WhyDialog({ target, onClose }: { target: { personId: string; competencyId: string } | null; onClose: () => void }) {
  const { data: d, error, loading } = useApi<Detail>(target ? `/api/regdna/why/${target.personId}/${target.competencyId}` : null);
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Why this recommendation?</DialogTitle>
          <DialogDescription>{d ? `${d.person.name}, ${d.person.bu}` : "Explanation chain"}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {loading && !d ? <LoadingBlock rows={6} /> : error ? <ErrorState error={error} /> : d && (
            <div className="space-y-4">
              {d.chain.map((c: any, i: number) => (
                <ol key={i} className="relative space-y-3 border-l-2 border-teal-100 pl-5">
                  <ChainStep n={1} label="Regulatory obligation" status={c.obligation.status}>
                    <p className="font-medium">{c.regulation.code} · {c.obligation.reference}</p>
                    <p className="text-ink-2">{c.obligation.description}</p>
                    <Quote text={c.obligation.quote} verified={c.obligation.quote_verified} />
                    <p className="mt-1 text-2xs text-ink-2"><Source href={c.obligation.source} location={c.obligation.location} /> · {c.obligation.confidence}</p>
                  </ChainStep>
                  <ChainStep n={2} label="Applicable organizational role">
                    <p className="font-medium">{c.role.name}</p><p className="text-2xs text-ink-2">{c.role.explanation}</p>
                  </ChainStep>
                  <ChainStep n={3} label="Required competency" status={c.competency.status}>
                    <p className="font-medium">{c.competency.name} · level {c.competency.required} ({c.competency.required_label})</p>
                    {c.competency.rationale && <p className="text-2xs text-ink-2">{c.competency.rationale}</p>}
                    <p className="text-2xs text-ink-2">Mapping confidence: {c.competency.confidence}</p>
                  </ChainStep>
                </ol>
              ))}
              <ol className="space-y-3 border-l-2 border-teal-100 pl-5" start={4}>
                <ChainStep n={4} label="Observed competency gap">
                  <Badge tone={STATE_META[d.gap.state as GapState].tone}>{d.gap.label}</Badge>
                  <p className="mt-1 text-xs">Demonstrated level {d.gap.demonstrated} ({d.gap.demonstrated_label}) against required level {d.gap.required}.</p>
                  {d.gap.evidence.map((e: any) => <p key={e.course_id} className="text-2xs text-ink-2">Evidence: course {e.course_id} completed {e.completion_date} ({e.provider}, {e.source_file} row {e.source_row}) → level {e.level}</p>)}
                  {d.gap.linked_compliance.map((x: any) => <p key={x.key} className="text-2xs text-ink-2">Mandatory training {x.title} (PIFOR {x.pifor}): {x.compliance}, {x.training_status}</p>)}
                  {!d.gap.evidence.length && <p className="text-2xs text-ink-2">No completion maps to this competency. Absence of evidence is not treated as absence of competency unless the linked training is overdue.</p>}
                </ChainStep>
                <ChainStep n={5} label="Recommended learning resource">
                  {d.coverage_gap ? <p className="text-xs text-warn-700">No catalogue course covers the required level: learning coverage gap.</p>
                    : <Courses rows={d.resources.filter((r: Resource) => r.covers_requirement)} />}
                </ChainStep>
              </ol>
              <MethodNote>Every value above is calculated from the HR, PIFOR and completion data and the validated mappings. No numeric confidence score is shown: mappings are labelled stated in source, inferred or unsupported.</MethodNote>
            </div>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function ChainStep({ n, label, status, children }: { n: number; label: string; status?: string; children: React.ReactNode }) {
  return (
    <li className="relative text-xs">
      <span className="absolute -left-[1.95rem] top-0 grid size-5 place-items-center rounded-full bg-teal-700 text-[10px] font-semibold text-white">{n}</span>
      <p className="mb-1 flex items-center gap-2 text-2xs font-semibold uppercase tracking-wide text-ink-2">{label}{status && <StatusPill status={status} />}</p>
      {children}
    </li>
  );
}

