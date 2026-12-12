"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, Search, Wrench, Sparkles } from "lucide-react";
import { useAction, useApi, useDebounced } from "@/hooks/use-api";
import { download } from "@/services/http";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Segmented, Tooltip } from "@/components/ui/misc";
import { SimpleSelect } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { RiskBadge, StatusBadge, RISK_META } from "@/components/data/status";
import { ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { DeadlineHorizon } from "@/components/charts/deadline-horizon";
import { TrendChart, type TrendPoint } from "@/components/charts/trend-chart";
import { ChartCard } from "@/features/dashboard/shared";
import { fmtDate, relDays } from "@/lib/format";
import { cn, qs } from "@/lib/utils";
import type { Forecast, Page, Plan, RiskRow, Trend } from "@/types/api";
import { CourseLink } from "@/features/catalogue/CourseDrawer";
import { PlanDialog } from "./PlanDialog";
import { SplitRow } from "@/components/ui/split-row";

type View = "upcoming" | "overdue" | "all";
interface RiskPage extends Page<RiskRow> {
  facets: { risk: Record<string, number>; compliance: Record<string, number>; kind: Record<string, number>; bu: Record<string, number> };
  managers: { id: string; name: string }[];
  employees_in_view: number;
}

export function ComplianceCenter() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useShell();
  const [view, setView] = React.useState<View>((params.get("view") as View) || "upcoming");
  const [horizon, setHorizon] = React.useState(30);
  const [planOpen, setPlanOpen] = React.useState(!!params.get("plan"));
  const [planH, setPlanH] = React.useState(Number(params.get("plan")) || 30);
  const [bu, setBu] = React.useState("");
  const [manager, setManager] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [risk, setRisk] = React.useState("");
  const [kind, setKind] = React.useState("");
  const [windowDays, setWindowDays] = React.useState("");
  const [q, setQ] = React.useState("");
  const dq = useDebounced(q, 300);
  const [offset, setOffset] = React.useState(0);
  const filters = { view, bu, manager, status, risk, kind, window: windowDays, q: dq };
  React.useEffect(() => setOffset(0), [view, bu, manager, status, risk, kind, windowDays, dq]);

  const fc = useApi<Forecast>("/api/compliance/forecast");
  const trend = useApi<Trend>("/api/compliance/trend?back=6&forward=0");
  const plan = useApi<Plan>(`/api/compliance/plan?horizon=${horizon}`);
  const risks = useApi<RiskPage>(`/api/compliance/risks${qs({ ...filters, limit: 25, offset })}`);
  const act = useAction();
  const f = fc.data;
  const proj = f?.projections.find((p) => p.horizon_days === horizon);

  const outline: TrendPoint[] = trend.data && f
    ? [
        ...trend.data.points.map((p) => ({ date: p.date, projection: false, rate: p.obligation_rate })),
        ...f.projections.map((p) => ({ date: p.date, projection: true, rate: p.deterministic.obligation_rate, estimate: p.estimate.obligation_rate })),
      ]
    : [];

  const canSeePeople = user.role !== "Employee";
  const columns: ColumnDef<RiskRow, unknown>[] = [
    { header: "Employee", accessorKey: "name", enableSorting: false, cell: ({ row: { original: r } }) => (
      <div className="min-w-36"><p className="font-medium text-ink">{r.name}</p><p className="text-2xs text-ink-2">{r.job_title || "–"}{r.manager && user.role === "Training" ? `, manager ${r.manager}` : ""}</p></div>
    ) },
    { header: "Department", accessorKey: "bu", enableSorting: false },
    { header: "Mandatory training", accessorKey: "title", enableSorting: false, cell: ({ row: { original: r } }) => (
      <div className="min-w-48 max-w-xs"><p className="line-clamp-2 text-ink"><CourseLink id={r.kind === "training" ? r.course_id : null}>{r.title}</CourseLink></p><p className="text-2xs text-ink-2">{r.kind === "certification" ? "Certification" : "Training"}, {r.source_type}</p></div>
    ) },
    { header: "Deadline", accessorKey: "target_date", enableSorting: false, cell: ({ row: { original: r } }) => (
      <div className="whitespace-nowrap"><p className="tnum">{fmtDate(r.target_date)}</p><p className={cn("text-2xs", r.days_to_deadline < 0 ? "text-crit-700" : "text-ink-2")}>{relDays(r.days_to_deadline)}</p></div>
    ) },
    { header: "Status", accessorKey: "compliance", enableSorting: false, cell: ({ getValue }) => <StatusBadge status={getValue() as string} /> },
    { header: "Risk", accessorKey: "risk", enableSorting: false, cell: ({ row: { original: r } }) => <RiskBadge risk={r.risk} /> },
    { header: "On-time estimate", id: "est", enableSorting: false, cell: ({ row: { original: r } }) => {
      const e = r.on_time_estimate;
      if (!e || e.probability === null) return <span className="text-2xs text-ink-3">{r.risk === "Critical" ? "Deadline passed" : "No history"}</span>;
      return (
        <Tooltip content={`Statistical estimate: ${e.completed_on_time} of ${e.sample.toLocaleString("en-GB")} past obligations still open ${e.days_left} days before their deadline were completed on time.`}>
          <span tabIndex={0} className="tnum inline-flex items-center gap-1 rounded-[var(--radius-badge)] border border-dashed border-navy/40 px-1.5 py-0.5 text-2xs font-medium text-navy">
            est. {(e.probability * 100).toFixed(1)}%
          </span>
        </Tooltip>
      );
    } },
    { header: "Recommended action", accessorKey: "action", enableSorting: false, cell: ({ getValue }) => <span className="block min-w-40 max-w-56 text-xs text-ink">{getValue() as string}</span> },
  ];

  return (
    <>
      <PageHeader
        title="Predictive compliance center"
        meta={f && <><Badge tone="outline">As of {fmtDate(f.reference_date)}</Badge><Badge tone="neutral">{f.scope.company ? "Whole company" : user.role === "Manager" ? `${f.scope.employees} direct reports` : "Your obligations"}</Badge></>}
        actions={
          <>
            <Button variant="secondary" loading={act.busy} onClick={() => act.run(() => download(`/api/compliance/risks.csv${qs(filters)}`, "klx_risk_register.csv"), "Report exported and recorded in the audit trail.")}>
              <Download /> Export report
            </Button>
            <Button variant="primary" onClick={() => { setPlanH(horizon); setPlanOpen(true); }}><Wrench /> Review plan</Button>
          </>
        }
      />
      <ErrorState error={fc.error} onRetry={fc.reload} className="mb-4" />

      <Card className="grid overflow-hidden sm:grid-cols-2 xl:grid-cols-4">
        {!f ? <div className="p-5 sm:col-span-4"><LoadingBlock rows={3} /></div> : (
          <>
            <Tile label="Current compliance" value={f.current.obligation_rate.display}
              sub={`${f.current.obligation_rate.numerator.toLocaleString("en-GB")} of ${f.current.obligation_rate.denominator.toLocaleString("en-GB")} obligations; employee rate ${f.current.employee_rate.display}`} />
            <Tile label="Upcoming certification expirations" value={f.certifications.expiring_within["60"]} className="sm:border-l"
              sub={`${f.certifications.expiring_within["30"]} within 30 days, ${f.certifications.expiring_within["90"]} within 90; ${f.certifications.expired} expired`} />
            <div className="border-t border-line p-5 sm:border-t xl:border-l xl:border-t-0">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-medium text-ink-2">Projected compliance</p>
                <Segmented size="sm" label="Projection horizon" value={String(horizon)} onChange={(v) => setHorizon(Number(v))}
                  options={[{ value: "30", label: "30d" }, { value: "60", label: "60d" }, { value: "90", label: "90d" }]} />
              </div>
              {proj && (
                <>
                  <p className="tnum mt-1 text-3xl font-semibold tracking-tight">{proj.deterministic.obligation_rate.display}</p>
                  <p className="text-2xs text-ink-2">On {fmtDate(proj.date)} if nothing more is completed</p>
                  <p className="mt-2 inline-flex items-center gap-1 rounded-[var(--radius-badge)] border border-dashed border-navy/40 px-1.5 py-0.5 text-2xs font-medium text-navy">
                    est. {proj.estimate.display} at the historical on-time pace
                  </p>
                </>
              )}
            </div>
            <Tile label="High-priority risks" value={f.risk_tiers.High} className="sm:border-l"
              sub={`${f.employees_with_high_priority} employees with items due within 15 days; ${f.risk_tiers.Critical.toLocaleString("en-GB")} obligations already overdue`} tone="warn" />
          </>
        )}
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        <SplitRow id="compliance.plan" label="Remediation plan" main={<ChartCard title="Compliance outlook" description="Obligation compliance: last 6 months recomputed, next 90 days projected"
          footer={f && <MethodNote>{f.method.history} {f.method.projection} {f.method.estimate}</MethodNote>}>
          {outline.length && f ? <TrendChart points={outline} referenceDate={f.reference_date} label="Obligation compliance outlook" showEstimate height={240} /> : <LoadingBlock rows={8} />}
        </ChartCard>} aside={

        <Card className="flex flex-col overflow-hidden border-teal-100">
          <div className="flex items-center gap-2 border-b border-teal-100 bg-teal-50/70 px-5 py-3">
            <span className="grid size-7 place-items-center rounded-md bg-navy text-cyan"><Sparkles className="size-4" aria-hidden /></span>
            <h2 className="text-[0.9375rem] font-semibold">AI recommended actions</h2>
          </div>
          <div className="flex-1 space-y-3 px-5 py-4">
            {!plan.data ? <LoadingBlock rows={5} /> : (
              <>
                <ul className="space-y-2">
                  {plan.data.findings.map((x, i) => (
                    <li key={i} className={cn("border-l-2 pl-3 text-sm", x.tone === "critical" ? "border-crit" : "border-warn")}>{x.text}</li>
                  ))}
                  {!plan.data.findings.length && <li className="text-sm text-ink-2">Nothing falls due within {horizon} days.</li>}
                </ul>
                {plan.data.actions.length > 0 && (
                  <div>
                    <p className="mb-1 text-2xs font-medium text-ink-2">Recommendations</p>
                    <ul className="list-disc space-y-1 pl-4 text-xs text-ink">{plan.data.actions.map((a) => <li key={a.id}>{a.label}</li>)}</ul>
                  </div>
                )}
                <p className="text-2xs text-ink-2">{plan.data.approval_note}</p>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2 border-t border-line px-5 py-3">
            <Button size="sm" variant="secondary" onClick={() => { setPlanH(horizon); setPlanOpen(true); }}>Review plan</Button>
            <Button size="sm" variant="primary" disabled={!plan.data?.actions.length} onClick={() => { setPlanH(horizon); setPlanOpen(true); }}>Approve actions</Button>
            <Button size="sm" variant="ghost" onClick={() => act.run(() => download(`/api/compliance/risks.csv${qs({ view: "all", window: horizon })}`, "klx_risk_register.csv"), "Report exported.")}>
              <Download /> Export
            </Button>
          </div>
        </Card>} />

        <SplitRow id="compliance.method" label="How risk is assessed" main={<ChartCard title="Deadline horizon" description="Open obligations by deadline week. Select a week to filter the register."
          footer={<MethodNote>Above the line: due and not completed yet. Below: deadlines missed in recent weeks, now overdue. Counts use one scale.</MethodNote>}>
          {f ? <DeadlineHorizon buckets={f.horizon} referenceDate={f.reference_date} onSelectWeek={(b) => { setView(b.week < 0 ? "overdue" : "upcoming"); setWindowDays(b.week >= 0 ? String((b.week + 1) * 7) : ""); }} /> : <LoadingBlock rows={8} />}
        </ChartCard>} aside={<ChartCard title="How risk is assessed" description="Two separate layers, never merged">
          {f ? (
            <div className="space-y-4 text-xs">
              <div>
                <p className="mb-1.5 font-medium text-ink">Deadline alerts (deterministic)</p>
                <ul className="space-y-1.5">
                  {(["Critical", "High", "Medium", "Low"] as const).map((k) => (
                    <li key={k} className="flex gap-2"><RiskBadge risk={k} className="w-20 shrink-0" /><span className="text-ink-2">{f.definitions[k]}</span><span className="tnum ml-auto font-medium" style={{ color: RISK_META[k].text }}>{f.risk_tiers[k].toLocaleString("en-GB")}</span></li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="mb-1.5 font-medium text-ink">On-time estimate (statistical)</p>
                <table className="w-full text-2xs">
                  <thead><tr className="text-left text-ink-2"><th className="py-1 font-medium">Still open</th><th className="py-1 text-right font-medium">On time</th><th className="py-1 text-right font-medium">Sample</th></tr></thead>
                  <tbody>
                    {f.base_rates.map((b) => (
                      <tr key={b.days_left} className="border-t border-line"><td className="py-1">{b.days_left} days before</td><td className="tnum py-1 text-right font-medium text-navy">{b.probability === null ? "N/A" : `${(b.probability * 100).toFixed(1)}%`}</td><td className="tnum py-1 text-right text-ink-2">{b.sample.toLocaleString("en-GB")}</td></tr>
                    ))}
                  </tbody>
                </table>
                <MethodNote className="mt-1.5">From past-due training obligations. Estimates appear with a dashed outline and never change a status.</MethodNote>
              </div>
            </div>
          ) : <LoadingBlock rows={8} />}
        </ChartCard>} />
      </div>

      <Card className="mt-6 overflow-hidden">
        <div className="space-y-3 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[0.9375rem] font-semibold">Employee risk register</h2>
              <p className="text-xs text-ink-2">{risks.data ? `${risks.data.total.toLocaleString("en-GB")} obligations for ${risks.data.employees_in_view.toLocaleString("en-GB")} employees` : "Loading"}</p>
            </div>
            <Segmented label="Register view" value={view} onChange={setView} options={[
              { value: "upcoming", label: "Upcoming" }, { value: "overdue", label: "Overdue" }, { value: "all", label: "All" },
            ]} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Employee or training" className="w-56 pl-8" aria-label="Search the register" />
            </div>
            {user.role === "Training" && <SimpleSelect label="Department" value={bu} onChange={setBu} allLabel="All departments" options={Object.keys(risks.data?.facets.bu || {}).sort()} className="w-40" />}
            {user.role === "Training" && <SimpleSelect label="Manager" value={manager} onChange={setManager} allLabel="All managers" options={(risks.data?.managers || []).map((m) => ({ value: m.id, label: m.name }))} className="w-44" />}
            <SimpleSelect label="Compliance status" value={status} onChange={setStatus} allLabel="All statuses" options={["Non-Compliant", "At Risk", "Compliant"]} className="w-40" />
            <SimpleSelect label="Risk level" value={risk} onChange={setRisk} allLabel="All risk levels" options={["Critical", "High", "Medium", "Low"]} className="w-36" />
            <SimpleSelect label="Deadline" value={windowDays} onChange={setWindowDays} allLabel="Any deadline" options={[{ value: "7", label: "Within 7 days" }, { value: "15", label: "Within 15 days" }, { value: "30", label: "Within 30 days" }, { value: "60", label: "Within 60 days" }, { value: "90", label: "Within 90 days" }]} className="w-40" />
            <SimpleSelect label="Training type" value={kind} onChange={setKind} allLabel="All types" options={[{ value: "training", label: "Training" }, { value: "certification", label: "Certification" }]} className="w-36" />
          </div>
        </div>
        <ErrorState error={risks.error} onRetry={risks.reload} className="mx-5 mb-3" />
        <DataTable columns={columns} data={risks.data?.items || []} loading={risks.loading} rowKey={(r) => r.key}
          paging={risks.data ? { total: risks.data.total, limit: 25, offset, onOffset: setOffset } : undefined}
          onRowClick={canSeePeople ? (r) => router.push(`/people/${r.person_id}`) : undefined}
          empty="No obligation matches these filters." caption="Employee risk register" />
      </Card>

      <PlanDialog open={planOpen} onOpenChange={setPlanOpen} horizon={planH} setHorizon={setPlanH} onDone={() => { plan.reload(); risks.reload(); }} />
    </>
  );
}

function Tile({ label, value, sub, className, tone }: { label: string; value: React.ReactNode; sub?: string; className?: string; tone?: "warn" }) {
  return (
    <div className={cn("border-t border-line p-5 first:border-t-0 sm:[&:nth-child(2)]:border-t-0 xl:border-t-0", className)}>
      <p className="text-xs font-medium text-ink-2">{label}</p>
      <p className={cn("tnum mt-1 text-3xl font-semibold tracking-tight", tone === "warn" ? "text-warn-700" : "text-ink")}>{typeof value === "number" ? value.toLocaleString("en-GB") : value}</p>
      {sub && <p className="mt-1 text-2xs leading-relaxed text-ink-2">{sub}</p>}
    </div>
  );
}
