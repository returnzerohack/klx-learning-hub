"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/misc";
import { DeltaChip } from "@/components/data/metric";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { StatusBadge } from "@/components/data/status";
import { ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { DeadlineHorizon } from "@/components/charts/deadline-horizon";
import { TrendChart } from "@/components/charts/trend-chart";
import { daysBetween, fmtDate } from "@/lib/format";
import type { Forecast, Highlight, Rates, Trend } from "@/types/api";
import { ChartCard, InsightPanel, KpiStrip, trendStatus } from "./shared";
import { SplitRow } from "@/components/ui/split-row";

interface Member {
  person_id: string; name: string; bu: string; job_title: string | null; status: string; next_deadline: string | null;
  overdue: number; at_risk: number; eligibility_diagnostic: string | null;
}
interface Team {
  team_size: number;
  rates: Rates;
  members: Member[];
  upcoming_deadlines: { person_id: string; name: string; title: string; target_date: string; compliance: string; kind: string }[];
}

export function ManagerDashboard() {
  const router = useRouter();
  const { meta, refreshNotifications } = useShell();
  const team = useApi<Team>("/api/dashboard/team");
  const trend = useApi<Trend>("/api/compliance/trend");
  const forecast = useApi<Forecast>("/api/compliance/forecast");
  const ai = useApi<{ highlights: Highlight[]; mode: string; reference_date: string; sources: { key: string; file: string | null }[] }>("/api/ai/insights");
  const [filter, setFilter] = React.useState("all");
  const act = useAction();
  const t = trend.data;
  const ref = meta?.reference_date || t?.reference_date || "";
  const refIdx = t ? t.points.findIndex((p) => p.date === t.reference_date) : -1;
  const oblDelta = t && t.current.obligation_rate.rate !== null && t.previous.obligation_rate.rate !== null ? t.current.obligation_rate.rate - t.previous.obligation_rate.rate : null;
  const members = (team.data?.members || []).filter((m) => filter === "all" || m.status === filter);
  const overdueTotal = (team.data?.members || []).reduce((s, m) => s + m.overdue, 0);

  const remind = (m: Member) =>
    act.run(() => api("/api/reminders", { body: { person_id: m.person_id } }).then((r) => { refreshNotifications(); return r; }),
      `Reminder sent to ${m.name}. It appears in their notifications and in the audit trail.`);

  const columns: ColumnDef<Member, unknown>[] = [
    { header: "Employee", accessorKey: "name", cell: ({ row: { original: m } }) => (
      <div><Link href={`/people/${m.person_id}`} className="font-medium text-ink hover:text-teal-700 hover:underline">{m.name}</Link><p className="text-2xs text-ink-2">{m.job_title || "–"}, {m.bu}</p></div>
    ) },
    { header: "Status", accessorKey: "status", cell: ({ row: { original: m } }) => <div><StatusBadge status={m.status} />{m.eligibility_diagnostic && <p className="text-2xs text-ink-2">Eligibility unresolved</p>}</div> },
    { header: "Overdue", accessorKey: "overdue", meta: { align: "right" } },
    { header: "At risk", accessorKey: "at_risk", meta: { align: "right" } },
    { header: "Next deadline", accessorKey: "next_deadline", cell: ({ getValue }) => {
      const v = getValue() as string | null;
      return v ? <span className="tnum whitespace-nowrap">{fmtDate(v)}<span className="ml-1 text-2xs text-ink-2">({ref ? daysBetween(ref, v) : "?"}d)</span></span> : <span className="text-ink-2">None upcoming</span>;
    } },
    { header: "", id: "actions", enableSorting: false, meta: { align: "right" }, cell: ({ row: { original: m } }) => (
      <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); remind(m); }} disabled={act.busy}><BellRing /> Remind</Button>
    ) },
  ];

  return (
    <>
      <PageHeader title="Team overview" description={`Your ${team.data ? `${team.data.team_size} ` : ""}direct reports in the current HR hierarchy. Data as of ${ref ? fmtDate(ref) : "the reference date"}.`}
        actions={<Button variant="primary" onClick={() => router.push("/compliance?plan=30")}><BellRing /> Review remediation plan</Button>} />
      <ErrorState error={team.error} onRetry={team.reload} className="mb-4" />
      <KpiStrip
        loading={!team.data || !t || !forecast.data}
        cells={[
          {
            label: "Team compliance rate",
            value: team.data?.rates.obligation_rate.display ?? "–",
            delta: <DeltaChip value={oblDelta} label="Change over 30 days" />,
            sub: team.data ? `${team.data.rates.obligation_rate.numerator} of ${team.data.rates.obligation_rate.denominator} obligations compliant, At Risk included` : null,
            spark: t ? { values: t.points.map((p) => p.obligation_rate.rate), projectedFrom: refIdx, label: "Team obligation compliance over time" } : undefined,
            status: trendStatus(oblDelta),
          },
          {
            label: "Direct reports at risk",
            value: (team.data?.rates.employee_status["At Risk"] ?? 0).toLocaleString("en-GB"),
            sub: team.data ? `${team.data.rates.employee_status["Non-Compliant"] ?? 0} non-compliant, ${team.data.rates.employee_status["Compliant"] ?? 0} compliant` : null,
            status: { tone: (team.data?.rates.employee_status["At Risk"] ?? 0) > 0 ? "warn" : "ok", text: "Inside a warning window" },
          },
          {
            label: "Overdue obligations",
            value: overdueTotal.toLocaleString("en-GB"),
            sub: "Deadlines or expiries already passed",
            status: { tone: overdueTotal ? "crit" : "ok", text: overdueTotal ? "Needs follow-up" : "Nothing overdue" },
            href: "/compliance?view=overdue",
          },
          {
            label: "Deadlines in the next 30 days",
            value: (team.data?.upcoming_deadlines.length ?? 0).toLocaleString("en-GB"),
            sub: forecast.data ? `${forecast.data.due_within["15"]} within 15 days` : null,
            status: { tone: "neutral", text: "Deterministic, from target dates" },
            href: "/compliance",
          },
        ]}
      />

      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        <SplitRow id="dashboard.manager.insights" label="Team insights" main={<ChartCard title="Team deadline horizon" description="Open obligations by deadline week. Above the line: due soon. Below: recently missed."
          footer={<MethodNote>Risk tiers are deterministic: Critical is overdue, High is due within 15 days, Medium is inside the warning window, Low is due later within 90 days.</MethodNote>}>
          {forecast.data ? <DeadlineHorizon buckets={forecast.data.horizon} referenceDate={forecast.data.reference_date} onSelectWeek={() => router.push("/compliance")} /> : <LoadingBlock rows={8} />}
        </ChartCard>} aside={<InsightPanel title="Team insights" highlights={ai.data?.highlights} mode={ai.data?.mode} loading={ai.loading} error={ai.error}
          referenceDate={ai.data?.reference_date} sources={ai.data?.sources} />} />
      </div>

      <Card className="mt-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <h2 className="text-[0.9375rem] font-semibold">Direct reports</h2>
            <p className="text-xs text-ink-2">Only your direct reports are visible. Reminders are audited.</p>
          </div>
          <Segmented size="sm" label="Filter by status" value={filter} onChange={setFilter}
            options={[{ value: "all", label: "All" }, { value: "Non-Compliant", label: "Non-compliant" }, { value: "At Risk", label: "At risk" }, { value: "Compliant", label: "Compliant" }]} />
        </div>
        <DataTable columns={columns} data={members} loading={team.loading} rowKey={(m) => m.person_id} onRowClick={(m) => router.push(`/people/${m.person_id}`)}
          initialSort={[{ id: "overdue", desc: true }]} caption="Direct reports" />
      </Card>

      {t && (
        <ChartCard className="mt-6" title="Team compliance evolution" description="Share of obligations compliant, At Risk included"
          footer={<MethodNote>{t.method.history} {t.method.projection}</MethodNote>}>
          <TrendChart referenceDate={t.reference_date} label="Team obligation compliance" height={220}
            points={t.points.map((p) => ({ date: p.date, projection: p.projection, rate: p.obligation_rate }))} />
        </ChartCard>
      )}
    </>
  );
}
