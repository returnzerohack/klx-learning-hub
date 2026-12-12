"use client";

import * as React from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { useApi, useAction } from "@/hooks/use-api";
import { download } from "@/services/http";
import { PageHeader } from "@/layouts/PageHeader";
import { useShell } from "@/layouts/AppShell";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/misc";
import { SimpleSelect } from "@/components/ui/select";
import { DeltaChip } from "@/components/data/metric";
import { ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { TrendChart } from "@/components/charts/trend-chart";
import { BarListChart, MonthlyBars, SegmentedBar } from "@/components/charts/bars";
import { fmtDate } from "@/lib/format";
import { qs } from "@/lib/utils";
import type { Forecast, Highlight, Rates, Trend } from "@/types/api";
import { CourseLink } from "@/features/catalogue/CourseDrawer";
import { ChartCard, InsightPanel, KpiStrip, trendStatus } from "./shared";
import { SplitRow } from "@/components/ui/split-row";

interface Company {
  rates: Rates;
  by_bu: (Rates & { bu: string })[];
  training_level: { course_id: string; title: string; provider: string; display: string; numerator: number; denominator: number; at_risk: number; non_compliant: number }[];
}

export function TrainingDashboard() {
  const { meta } = useShell();
  const [bu, setBu] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [measure, setMeasure] = React.useState<"obligation" | "employee">("obligation");
  const f = qs({ bu, category });
  const lookups = useApi<{ bus: string[] }>("/api/lookups");
  const trend = useApi<Trend>(`/api/compliance/trend${f}`);
  const company = useApi<Company>(`/api/dashboard/company${f}`);
  const allBu = useApi<Company>("/api/dashboard/company");
  const forecast = useApi<Forecast>(`/api/compliance/forecast${f}`);
  const ai = useApi<{ highlights: Highlight[]; mode: string; reference_date: string; sources: { key: string; file: string | null }[] }>(`/api/ai/insights${f}`);
  const act = useAction();

  const t = trend.data;
  const ref = t?.reference_date || meta?.reference_date || "";
  const past = t ? t.points.filter((p) => !p.projection) : [];
  const refIdx = t ? t.points.findIndex((p) => p.date === t.reference_date) : -1;
  const d = (a?: number | null, b?: number | null) => (a === null || a === undefined || b === null || b === undefined ? null : a - b);
  const oblDelta = t ? d(t.current.obligation_rate.rate, t.previous.obligation_rate.rate) : null;
  const trainDelta = t ? d(t.current.training_completion.rate, t.previous.training_completion.rate) : null;
  const atRisk = t?.current.employee_status["At Risk"] ?? 0;
  const atRiskDelta = t ? atRisk - (t.previous.employee_status["At Risk"] ?? 0) : null;
  const certs = forecast.data?.certifications;
  const comparedTo = t ? `vs ${fmtDate(t.previous.date, { short: true })}` : "";

  const buRows = (allBu.data?.by_bu || [])
    .map((b) => ({ key: b.bu, label: b.bu, rate: b.obligation_rate, sub: `${b.active_employees.toLocaleString("en-GB")} people` }))
    .sort((a, b) => (a.key === "Unknown" ? 1 : b.key === "Unknown" ? -1 : (a.rate.rate ?? -1) - (b.rate.rate ?? -1)));

  return (
    <>
      <PageHeader
        title="Learning intelligence overview"
        description={ref ? `Data as of ${fmtDate(ref)}` : undefined}
        actions={
          <>
            <SimpleSelect label="Business unit" value={bu} onChange={setBu} allLabel="All business units" options={lookups.data?.bus || []} />
            <SimpleSelect label="Internal or external" value={category} onChange={setCategory} allLabel="Internal and external" className="w-48"
              options={[{ value: "KLx_Int", label: "Internal" }, { value: "KLx_Ext", label: "External" }]} />
            <Button variant="secondary" loading={act.busy} onClick={() => act.run(() => download("/api/exports/employees.csv", "klx_employees.csv"), "Export downloaded and recorded in the audit trail.")}>
              <Download /> Export
            </Button>
          </>
        }
      />
      <ErrorState error={trend.error || company.error} onRetry={() => { trend.reload(); company.reload(); }} className="mb-4" />

      <KpiStrip
        loading={!t || !forecast.data}
        cells={[
          {
            label: "Overall compliance rate",
            value: t?.current.obligation_rate.display ?? "–",
            delta: <DeltaChip value={oblDelta} label={`Change ${comparedTo}`} />,
            sub: t ? `${t.current.obligation_rate.numerator.toLocaleString("en-GB")} of ${t.current.obligation_rate.denominator.toLocaleString("en-GB")} obligations compliant (At Risk included), ${comparedTo} recomputed` : null,
            spark: t ? { values: t.points.map((p) => p.obligation_rate.rate), projectedFrom: refIdx, label: "Obligation compliance, last 12 months and projection" } : undefined,
            status: trendStatus(oblDelta),
            href: "/compliance",
          },
          {
            label: "Employees at risk",
            value: atRisk.toLocaleString("en-GB"),
            delta: <DeltaChip value={atRiskDelta} unit="" digits={0} good="down" label={`Change ${comparedTo}`} />,
            sub: t ? `${(t.current.employee_status["Non-Compliant"] ?? 0).toLocaleString("en-GB")} already non-compliant; ${t.current.employee_rate.display} of employees have no overdue item` : null,
            spark: t ? { values: t.points.map((p) => p.employee_status["At Risk"] ?? 0), projectedFrom: refIdx, label: "Employees at risk over time" } : undefined,
            status: atRiskDelta === null ? undefined : atRiskDelta > 0 ? { tone: "warn", text: `${atRiskDelta} more than ${comparedTo.replace("vs ", "")}` } : { tone: "neutral", text: atRiskDelta === 0 ? "Same as 30 days ago" : `${-atRiskDelta} fewer than 30 days ago` },
            href: "/compliance?view=upcoming",
          },
          {
            label: "Mandatory training completion",
            value: t?.current.training_completion.display ?? "–",
            delta: <DeltaChip value={trainDelta} label={`Change ${comparedTo}`} />,
            sub: t ? `${t.current.training_completion.numerator.toLocaleString("en-GB")} of ${t.current.training_completion.denominator.toLocaleString("en-GB")} mandatory training obligations completed` : null,
            spark: t ? { values: t.points.map((p) => p.training_completion.rate), projectedFrom: refIdx, label: "Mandatory training completion over time" } : undefined,
            status: trendStatus(trainDelta),
          },
          {
            label: "Upcoming certification expirations",
            value: certs ? certs.expiring_within["60"].toLocaleString("en-GB") : "–",
            sub: certs ? `Within 60 days of the reference date; ${certs.expired} already expired` : null,
            viz: certs ? (
              <div className="flex items-end gap-1" role="img" aria-label={`Certification expiries: ${certs.expiring_within["30"]} within 30 days, ${certs.expiring_within["60"]} within 60, ${certs.expiring_within["90"]} within 90`}>
                {(["30", "60", "90"] as const).map((k) => (
                  <div key={k} className="flex flex-col items-center gap-0.5">
                    <span className="w-5 rounded-t-[3px] bg-warn" style={{ height: `${Math.max(3, (certs.expiring_within[k] / Math.max(1, certs.expiring_within["90"])) * 28)}px` }} />
                    <span className="text-[0.625rem] text-ink-3">{k}d</span>
                  </div>
                ))}
              </div>
            ) : null,
            status: certs ? (certs.expiring_within["30"] ? { tone: "warn", text: `${certs.expiring_within["30"]} within 30 days` } : { tone: "ok", text: "None within 30 days" }) : undefined,
            href: "/certifications",
          },
        ]}
      />

      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        <SplitRow id="dashboard.training.insights" label="AI insights" main={<ChartCard
          title="Compliance evolution"
          description={measure === "obligation" ? "Share of obligations compliant, At Risk included" : "Share of employees with no overdue obligation"}
          actions={<Segmented size="sm" label="Measure" value={measure} onChange={setMeasure} options={[{ value: "obligation", label: "Obligations" }, { value: "employee", label: "Employees" }]} />}
          footer={<MethodNote>{t?.method.history} {t?.method.projection}</MethodNote>}
        >
          {t ? (
            <TrendChart referenceDate={t.reference_date} label={measure === "obligation" ? "Obligation compliance" : "Employee compliance"}
              points={t.points.map((p) => ({ date: p.date, projection: p.projection, rate: measure === "obligation" ? p.obligation_rate : p.employee_rate }))} />
          ) : <LoadingBlock rows={8} />}
        </ChartCard>} aside={<InsightPanel highlights={ai.data?.highlights} mode={ai.data?.mode} loading={ai.loading} error={ai.error}
          referenceDate={ai.data?.reference_date} sources={ai.data?.sources} />} />

        <ChartCard className="xl:col-span-6" title="Compliance by business unit" description="Obligations compliant, lowest first. Select a unit to filter the page.">
          {allBu.data ? <BarListChart rows={buRows} selected={bu || null} onSelect={(k) => setBu(bu === k ? "" : k)} /> : <LoadingBlock rows={8} />}
        </ChartCard>
        <ChartCard className="xl:col-span-6" title="Risk distribution" description={company.data ? `${company.data.rates.active_employees.toLocaleString("en-GB")} active employees in scope` : undefined}>
          {company.data ? (
            <div className="space-y-6">
              <div>
                <p className="mb-2 text-xs font-medium text-ink">Employees by status</p>
                <SegmentedBar label="Employees by status" counts={company.data.rates.employee_status} order={["Compliant", "At Risk", "Non-Compliant", "Unresolved", "Not Applicable"]} />
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-ink">Obligations by status</p>
                <SegmentedBar label="Obligations by status" counts={company.data.rates.obligation_status} order={["Compliant", "At Risk", "Non-Compliant"]} />
              </div>
              <MethodNote>An employee is Non-Compliant when any obligation is overdue. Unresolved means PIFOR eligibility cannot be established (missing or unsupported BU); it is not an exemption.</MethodNote>
            </div>
          ) : <LoadingBlock rows={6} />}
        </ChartCard>

        <SplitRow id="dashboard.training.overdue" label="Most overdue trainings" main={<ChartCard
          title="Training completion trends"
          description="Completions of mandatory training obligations per month"
          footer={t && (
            <MethodNote>
              Coverage differs by provider, so months outside a provider&apos;s period are missing data, not zero activity:{" "}
              {t.completions.coverage.filter((c) => c.records).map((c) => `${c.provider} ${fmtDate(c.first_activity, { short: true })}–${fmtDate(c.last_activity)}`).join("; ")}.
            </MethodNote>
          )}
        >
          {t ? <MonthlyBars months={t.completions.months} label="Mandatory training completions per month" /> : <LoadingBlock rows={6} />}
        </ChartCard>} aside={<ChartCard title="Most overdue mandatory trainings" description="Obligations past their deadline, by course">
          {company.data ? (
            <ol className="space-y-2.5">
              {[...company.data.training_level].sort((a, b) => b.non_compliant - a.non_compliant).slice(0, 7).map((c) => (
                <li key={c.course_id} className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <CourseLink id={c.course_id} title={c.title} className="block w-full truncate text-xs font-medium text-ink">{c.title}</CourseLink>
                    <p className="text-2xs text-ink-2">{c.provider}, compliant {c.display}</p>
                  </div>
                  <span className="tnum text-sm font-semibold text-crit-700">{c.non_compliant.toLocaleString("en-GB")}</span>
                </li>
              ))}
            </ol>
          ) : <LoadingBlock rows={7} />}
          <Link href="/compliance?view=overdue" className="mt-4 inline-block text-xs font-medium text-teal-700 hover:underline">Open the overdue register</Link>
        </ChartCard>} />
      </div>
    </>
  );
}
