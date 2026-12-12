"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ExternalLink } from "lucide-react";
import { StatusBadge } from "@/components/data/status";
import { Badge } from "@/components/ui/badge";
import { Sparkline } from "@/components/charts/trend-chart";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ChatResponse, RateBlock } from "@/types/api";
import { CourseLink } from "@/features/catalogue/CourseDrawer";

/* The facts returned by the scope-bound tools are rendered as typed blocks. Every value shown here
   is copied from a tool result; nothing is computed in the browser beyond parsing display strings. */

type F = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN);

function Block({ title, tool, children, className }: { title: string; tool: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-[var(--radius-control)] border border-line bg-surface", className)}>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h4 className="text-xs font-semibold text-ink">{title}</h4>
        <span className="text-2xs text-ink-3">tool: {tool}</span>
      </div>
      <div className="p-3">{children}</div>
    </section>
  );
}

function Tiles({ items }: { items: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "crit" | "warn" | "ok" }[] }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
      {items.map((t) => (
        <div key={t.label} className="bg-surface px-3 py-2">
          <p className="text-2xs text-ink-2">{t.label}</p>
          <p className={cn("tnum text-lg font-semibold", t.tone === "crit" ? "text-crit-700" : t.tone === "warn" ? "text-warn-700" : t.tone === "ok" ? "text-ok-700" : "text-ink")}>{t.value}</p>
          {t.sub && <p className="text-2xs text-ink-2">{t.sub}</p>}
        </div>
      ))}
    </div>
  );
}

function MiniTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-line text-left text-2xs text-ink-2">{head.map((h) => <th key={h} className="whitespace-nowrap px-2 py-1.5 font-medium first:pl-0">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line last:border-0">{r.map((c, j) => <td key={j} className="px-2 py-1.5 align-top first:pl-0">{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ rows }: { rows: { label: string; value: number; display: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => (Number.isFinite(r.value) ? r.value : 0)));
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={r.label} className="flex items-center gap-2 text-xs">
          <span className="w-28 shrink-0 truncate" title={r.label}>{r.label}</span>
          <span className="h-3.5 flex-1 overflow-hidden rounded-[3px] bg-subtle"><span className="block h-full rounded-r-[3px] bg-teal" style={{ width: `${Number.isFinite(r.value) ? (r.value / max) * 100 : 0}%` }} /></span>
          <span className="tnum w-14 text-right font-medium">{r.display}</span>
        </li>
      ))}
    </ul>
  );
}

function Courses({ items }: { items: { course_id: string; title: string | null; provider: string | null; url: string | null; reason?: string; extra?: string }[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {items.map((c) => (
        <li key={c.course_id} className="flex gap-2.5 rounded-md border border-line p-2.5">
          <BookOpen className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-xs font-medium text-ink"><CourseLink id={c.course_id}>{c.title || c.course_id}</CourseLink></p>
            <p className="mt-0.5 text-2xs text-ink-2">{c.provider}{c.extra ? `, ${c.extra}` : ""}</p>
            {c.reason && <p className="mt-1 text-2xs text-teal-800">{c.reason}</p>}
          </div>
          {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="shrink-0 text-ink-3 hover:text-ink" aria-label={`Open ${c.title}`}><ExternalLink className="size-3.5" /></a>}
        </li>
      ))}
    </ul>
  );
}

export function ResponseBlocks({ res }: { res: ChatResponse }) {
  const out: React.ReactNode[] = [];
  const c = (res.facts.compliance || {}) as Record<string, F>;
  const e = (res.facts.executive || {}) as Record<string, F>;
  const r = (res.facts.recommendation || {}) as Record<string, F>;
  const i = (res.facts.ifcam || {}) as Record<string, F>;

  const my = c.my_compliance;
  if (my?.status === "ok") {
    const counts = (my.obligation_counts || {}) as Record<string, number>;
    const rate = (my.rates as { obligation_rate: RateBlock }).obligation_rate;
    const pending = (my.pending_mandatory_training as F[]) || [];
    out.push(
      <Block key="my" title="Your compliance" tool="my_compliance">
        <Tiles items={[
          { label: "Status", value: <StatusBadge status={my.employee_status as string} /> },
          { label: "Obligation rate", value: rate.display, sub: `${rate.numerator} of ${rate.denominator}` },
          { label: "At risk", value: counts["At Risk"] ?? 0, tone: "warn" },
          { label: "Non-compliant", value: counts["Non-Compliant"] ?? 0, tone: "crit" },
        ]} />
        {pending.length > 0 && (
          <div className="mt-3">
            <MiniTable head={["Pending mandatory training", "Deadline", "Status"]}
              rows={pending.slice(0, 6).map((o) => [<CourseLink key="t" id={o.course_id as string | null} className="line-clamp-1">{o.title as string}</CourseLink>, <span key="d" className="tnum whitespace-nowrap">{fmtDate(o.target_date as string)}</span>, <StatusBadge key="s" status={o.compliance as string} />])} />
          </div>
        )}
      </Block>,
    );
  }

  const team = c.team_compliance;
  if (team?.status === "ok") {
    const rt = team.rates as { employee_rate: RateBlock; obligation_rate: RateBlock; employee_status: Record<string, number> };
    const ar = (team.at_risk_reports as F[]) || [];
    const nc = (team.non_compliant_reports as F[]) || [];
    out.push(
      <Block key="team" title="Team compliance" tool="team_compliance">
        <Tiles items={[
          { label: "Direct reports", value: team.team_size as number },
          { label: "Employee rate", value: rt.employee_rate.display, sub: `${rt.employee_rate.numerator} of ${rt.employee_rate.denominator}` },
          { label: "At risk", value: rt.employee_status["At Risk"] ?? 0, tone: "warn" },
          { label: "Non-compliant", value: rt.employee_status["Non-Compliant"] ?? 0, tone: "crit" },
        ]} />
        {(ar.length > 0 || nc.length > 0) && (
          <div className="mt-3">
            <MiniTable head={["Direct report", "Status", "Overdue", "Next deadline"]}
              rows={[...ar, ...nc].slice(0, 8).map((p) => [p.name as string, <StatusBadge key="s" status={p.status as string} />, <span key="o" className="tnum">{(p.non_compliant_obligations as number) ?? 0}</span>, <span key="n" className="tnum">{fmtDate(p.next_deadline as string)}</span>])} />
          </div>
        )}
      </Block>,
    );
  }

  const emp = c.employee_compliance;
  if (emp?.status === "ok") {
    const p = emp.employee as F;
    const obls = (emp.obligations as F[]) || [];
    out.push(
      <Block key="emp" title={`${p.name as string}`} tool="employee_compliance">
        <Tiles items={[
          { label: "Status", value: <StatusBadge status={p.status as string} /> },
          { label: "Business unit", value: <span className="text-sm">{p.bu as string}</span> },
          { label: "Non-compliant", value: (p.non_compliant_obligations as number) ?? 0, tone: "crit" },
          { label: "Next deadline", value: <span className="text-sm">{fmtDate(p.next_deadline as string)}</span> },
        ]} />
        {obls.length > 0 && (
          <div className="mt-3">
            <MiniTable head={["Obligation", "Deadline", "Status"]} rows={obls.slice(0, 6).map((o) => [<CourseLink key="t" id={o.course_id as string | null} className="line-clamp-1">{o.title as string}</CourseLink>, <span key="d" className="tnum">{fmtDate(o.target_date as string)}</span>, <StatusBadge key="s" status={o.compliance as string} />])} />
          </div>
        )}
      </Block>,
    );
  }

  const fc = c.risk_forecast;
  if (fc?.status === "ok") {
    const emps = (fc.employees as F[]) || [];
    const causes = (fc.causes || {}) as Record<string, number>;
    out.push(
      <Block key="fc" title={`Becoming non-compliant by ${fmtDate(fc.horizon_end as string)}`} tool="risk_forecast">
        <Tiles items={[
          { label: "Employees affected", value: fc.employees_at_risk_of_non_compliance as number, tone: "warn" },
          { label: "Already non-compliant", value: fc.already_non_compliant_employees as number, tone: "crit" },
          { label: "Priority", value: <span className="text-sm">{fc.priority as string}</span> },
          { label: "Horizon", value: <span className="text-sm">{fmtDate(fc.horizon_end as string, { short: true })}</span>, sub: "if nothing is completed" },
        ]} />
        {Object.keys(causes).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">{Object.entries(causes).map(([k, v]) => <Badge key={k} tone="warn">{v} {k}</Badge>)}</div>
        )}
        {emps.length > 0 && (
          <div className="mt-3">
            <MiniTable head={["Employee", "BU", "First item due", "Deadline"]}
              rows={emps.slice(0, 8).map((x) => {
                const it = ((x.items as F[]) || [])[0] || {};
                return [x.name as string, x.bu as string, <CourseLink key="t" id={it.course_id as string | null} className="line-clamp-1">{it.title as string}</CourseLink>, <span key="d" className="tnum whitespace-nowrap">{fmtDate(it.target_date as string)}</span>];
              })} />
            {emps.length > 8 && <p className="mt-1.5 text-2xs text-ink-2">{emps.length - 8} more in the Compliance center.</p>}
          </div>
        )}
        <p className="mt-2 text-2xs text-ink-2">{fc.method as string}</p>
      </Block>,
    );
  }

  const tr = c.compliance_trend;
  if (tr?.status === "ok") {
    const series = (tr.series as { date: string; obligation_rate: string }[]) || [];
    const pv = tr.previous as { obligation_rate: RateBlock; employee_status: Record<string, number> };
    const cu = tr.current as { obligation_rate: RateBlock; employee_status: Record<string, number> };
    const delta = tr.delta_points as number | null;
    const drivers = (tr.newly_overdue_by_course as [string, number][]) || [];
    out.push(
      <Block key="tr" title={`Compliance over the last ${tr.days as number} days`} tool="compliance_trend">
        <div className="flex flex-wrap items-center gap-4">
          <Tiles items={[
            { label: `On ${fmtDate(tr.compare_date as string, { short: true })}`, value: pv.obligation_rate.display },
            { label: `On ${fmtDate(tr.reference_date as string, { short: true })}`, value: cu.obligation_rate.display },
            { label: "Change", value: delta === null ? "N/A" : `${delta > 0 ? "+" : ""}${delta.toFixed(2)} pts`, tone: delta !== null && delta < 0 ? "crit" : "ok" },
            { label: "Newly overdue", value: tr.newly_overdue_obligations as number, sub: `${tr.completed_in_period as number} completed`, tone: "crit" },
          ]} />
          {series.length > 2 && <Sparkline values={series.map((s) => num(s.obligation_rate))} label="Obligation compliance, last 6 months" width={160} height={40} />}
        </div>
        {drivers.length > 0 && (
          <div className="mt-3"><Bars rows={drivers.map(([t, n]) => ({ label: t, value: n, display: String(n) }))} /></div>
        )}
        <p className="mt-2 text-2xs text-ink-2">{tr.method as string}</p>
      </Block>,
    );
  }

  const od = c.overdue_training;
  if (od?.status === "ok") {
    const byCourse = (od.by_course as [string, number][]) || [];
    out.push(
      <Block key="od" title={`${(od.overdue_training_obligations as number).toLocaleString("en-GB")} overdue training obligations`} tool="overdue_training">
        <Bars rows={byCourse.slice(0, 6).map(([t, n]) => ({ label: t, value: n, display: n.toLocaleString("en-GB") }))} />
      </Block>,
    );
  }

  const cc = e.company_compliance;
  if (cc?.status === "ok") {
    const rt = cc.rates as { obligation_rate: RateBlock; employee_rate: RateBlock; employee_status: Record<string, number> };
    const bus = ((cc.by_bu as F[]) || []).filter((b) => b.bu !== "Unknown");
    out.push(
      <Block key="cc" title="Company compliance by business unit" tool="company_compliance">
        <Tiles items={[
          { label: "Obligation rate", value: rt.obligation_rate.display, sub: `${rt.obligation_rate.numerator.toLocaleString("en-GB")} of ${rt.obligation_rate.denominator.toLocaleString("en-GB")}` },
          { label: "Employee rate", value: rt.employee_rate.display },
          { label: "At risk", value: rt.employee_status["At Risk"] ?? 0, tone: "warn" },
          { label: "Non-compliant", value: (rt.employee_status["Non-Compliant"] ?? 0).toLocaleString("en-GB"), tone: "crit" },
        ]} />
        <div className="mt-3"><Bars rows={bus.sort((a, b) => num(a.obligation_rate) - num(b.obligation_rate)).slice(0, 10).map((b) => ({ label: b.bu as string, value: num(b.obligation_rate), display: b.obligation_rate as string }))} /></div>
      </Block>,
    );
  }

  const k = e.kpis;
  if (k?.status === "ok") {
    const tth = k.total_training_hours as { display: string };
    const ir = k.implementation_rate as RateBlock;
    out.push(
      <Block key="k" title="KPI dictionary" tool="kpis">
        <Tiles items={[
          { label: "Training requests", value: k.training_requests as number },
          { label: "Implementation rate", value: ir.display, sub: `${k.implemented_trainings as number} of ${k.approved_requests as number}` },
          { label: "Observed hours", value: tth.display },
          { label: "Participations", value: (k.individual_participations as number).toLocaleString("en-GB"), sub: `${k.distinct_courses as number} distinct courses` },
        ]} />
      </Block>,
    );
  }

  const courses: { course_id: string; title: string | null; provider: string | null; url: string | null; reason?: string; extra?: string }[] = [];
  const mr = r.my_recommendations;
  if (mr?.status === "ok") {
    for (const x of (mr.manager_recommendations as F[]) || []) courses.push({ course_id: x.course_id as string, title: x.title as string, provider: x.provider as string, url: x.url as string, reason: "Recommended by your manager" });
    for (const x of (mr.grounded_suggestions as F[]) || []) courses.push({ course_id: x.course_id as string, title: x.title as string, provider: x.provider as string, url: x.url as string, reason: `Because of ${x.reason as string}` });
  }
  const gc = r.gap_courses;
  if (gc?.status === "ok") {
    for (const x of (gc.courses as F[]) || []) courses.push({ course_id: x.course_id as string, title: x.title as string, provider: x.provider as string, url: x.url as string, reason: `Closes ${x.open as number} open obligations (${x.overdue as number} overdue, ${x.at_risk as number} at risk)` });
  }
  const cs = r.catalogue_search;
  if (cs?.status === "ok") {
    for (const x of (cs.courses as F[]) || []) if (!courses.some((y) => y.course_id === x.course_id)) courses.push({ course_id: x.course_id as string, title: x.title as string, provider: x.provider as string, url: x.url as string, extra: x.duration_hours ? `${num(x.duration_hours).toFixed(1)} h` : undefined, reason: "Matches your topic in the catalogue" });
  }
  if (courses.length) {
    out.push(
      <Block key="courses" title="Recommended courses" tool={[mr && "my_recommendations", gc && "gap_courses", cs && "catalogue_search"].filter(Boolean).join(", ")}>
        <Courses items={courses.slice(0, 8)} />
        <p className="mt-2 text-2xs text-ink-2">Only catalogue entries are suggested; links are the catalogue&apos;s fictional navigation fixtures.</p>
      </Block>,
    );
  }

  const ic = i.ifcam_changes;
  if (ic?.status === "ok") {
    const s = ic.stats as Record<string, number | string>;
    const exc = (ic.exceptions_by_code || {}) as Record<string, number>;
    out.push(
      <Block key="ifcam" title="IFCAM directory reconciliation" tool="ifcam_changes">
        <Tiles items={[
          { label: "Rows exported", value: (s.exported_rows as number).toLocaleString("en-GB") },
          { label: "Added", value: s.added as number, tone: "ok" },
          { label: "Removed", value: s.removed as number, tone: "crit" },
          { label: "Modified", value: (s.modified_rows as number).toLocaleString("en-GB"), tone: "warn" },
        ]} />
        <div className="mt-2 flex flex-wrap gap-1.5">{Object.entries(exc).map(([code, n]) => <Badge key={code} tone="neutral">{code} {n}</Badge>)}</div>
        <Link href="/ifcam" className="mt-2 inline-flex items-center gap-1 text-2xs font-medium text-teal-700 hover:underline">Open the IFCAM center to download the change report <ArrowRight className="size-3" /></Link>
      </Block>,
    );
  }

  if (!out.length) return null;
  return <div className="mt-3 space-y-3">{out}</div>;
}

/** Next actions derived from what the answer covered. They navigate; nothing is executed from the chat. */
export function nextActions(res: ChatResponse): { label: string; href: string }[] {
  const c = res.facts.compliance || {};
  const out: { label: string; href: string }[] = [];
  if (c.risk_forecast) out.push({ label: "Review the remediation plan", href: "/compliance?plan=30" });
  if (c.compliance_trend) out.push({ label: "Open compliance evolution", href: "/dashboard" });
  if (c.team_compliance || c.employee_compliance) out.push({ label: "Open the team overview", href: "/people" });
  if (c.overdue_training) out.push({ label: "Open the overdue register", href: "/compliance?view=overdue" });
  if (c.my_compliance) out.push({ label: "Open my learning", href: "/my-learning" });
  if (res.facts.recommendation) out.push({ label: "Browse the catalogue", href: "/catalogue" });
  if (res.facts.ifcam) out.push({ label: "Open the IFCAM center", href: "/ifcam" });
  if (res.facts.executive?.kpis) out.push({ label: "Open executive insights", href: "/insights" });
  return out.slice(0, 3);
}

export function proposedActions(res: ChatResponse): string[] {
  const fc = (res.facts.compliance || {}).risk_forecast as F | undefined;
  return (fc?.proposed_actions as string[]) || [];
}
