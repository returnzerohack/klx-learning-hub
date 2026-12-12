"use client";

import * as React from "react";
import { useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/select";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { BarListChart } from "@/components/charts/bars";
import { ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { Markdown } from "@/components/Markdown";
import { InsightPanel } from "@/features/dashboard/shared";
import { fmtDate, fmtNum } from "@/lib/format";
import { qs } from "@/lib/utils";
import type { Highlight, RateBlock } from "@/types/api";
import { SplitRow } from "@/components/ui/split-row";

interface Kpis {
  interval: { start: string; end: string; reference_date: string };
  population: { active_employees: number };
  training_requests: number; implemented_trainings: number; approved_requests: number; implementation_rate: RateBlock;
  training_status: Record<string, number>;
  total_training_hours: { display: string; records_missing_hours: number };
  average_training_hours: { display: string; denominator_employees: number };
  distinct_courses: number; individual_participations: number; activity_records_in_interval: number; unresolved_identity_records_excluded: number;
  by_provider: Record<string, { records: number; observed_hours: number }>;
  compliance: { obligation_rate: RateBlock; training_obligation_rate: RateBlock; employee_rate: RateBlock };
  compliance_by_bu: { bu: string; active_employees: number; obligation_rate: RateBlock }[];
  coverage: { provider: string; first_activity: string | null; last_activity: string | null; note: string }[];
  trend_note: string;
  scope: { role: string; employees: number };
}

export default function InsightsPage() {
  const { user } = useShell();
  const [bu, setBu] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [person, setPerson] = React.useState("");
  const lookups = useApi<{ bus: string[] }>(user.role === "Training" ? "/api/lookups" : null);
  const k = useApi<Kpis>(`/api/kpis${qs({ bu, category, person_id: person })}`);
  const ai = useApi<{ insights: string; mode: string; highlights: Highlight[]; reference_date: string; sources: { key: string; file: string | null }[] }>(`/api/ai/insights${qs({ bu, category })}`);
  const d = k.data;
  const tiles: [string, React.ReactNode, string][] = d ? [
    ["Training requests", d.training_requests, "created in the interval, all states"],
    ["Implemented trainings", d.implemented_trainings, `of ${d.approved_requests} approved, with linked activity`],
    ["Implementation rate", d.implementation_rate.display, `${d.implementation_rate.numerator} of ${d.implementation_rate.denominator}`],
    ["Observed training hours", d.total_training_hours.display, `${d.total_training_hours.records_missing_hours} records without hours`],
    ["Average hours per employee", d.average_training_hours.display, "includes employees with no activity"],
    ["Distinct courses", d.distinct_courses, "provider and content identity"],
    ["Individual participations", d.individual_participations.toLocaleString("en-GB"), "employee and course, counted once"],
    ["Activity records", d.activity_records_in_interval.toLocaleString("en-GB"), `${d.unresolved_identity_records_excluded} unmatched rows excluded`],
  ] : [];
  return (
    <>
      <PageHeader title={user.role === "Training" ? "Executive insights" : "Team insights"}
        description="The FD indicator dictionary with the same population, interval and rules as the dashboards. Hours are observed hours only. Provider extracts cover different partial periods, so no trend is inferred from them."
        actions={user.role === "Training" && <>
          <SimpleSelect label="Business unit" value={bu} onChange={setBu} allLabel="All business units" options={lookups.data?.bus || []} />
          <SimpleSelect label="Internal or external" value={category} onChange={setCategory} allLabel="Internal and external" options={[{ value: "KLx_Int", label: "Internal" }, { value: "KLx_Ext", label: "External" }]} />
          <Input placeholder="Employee ID, e.g. HR00280" value={person} onChange={(e) => setPerson(e.target.value.trim())} className="w-48" aria-label="Employee ID" />
        </>} />
      <ErrorState error={k.error} onRetry={k.reload} className="mb-4" />
      {!d ? <LoadingBlock rows={8} /> : (
        <>
          <p className="mb-3 text-xs text-ink-2">Interval {fmtDate(d.interval.start)} to {fmtDate(d.interval.end)}, {d.population.active_employees.toLocaleString("en-GB")} active employees in scope ({d.scope.role} view).</p>
          <Card className="grid grid-cols-2 overflow-hidden md:grid-cols-4">
            {tiles.map(([l, v, s], i) => (
              <div key={l} className={`border-line p-5 ${i % 4 ? "md:border-l" : ""} ${i % 2 ? "border-l md:border-l" : ""} ${i >= 2 ? "border-t" : ""} ${i >= 4 ? "md:border-t" : "md:border-t-0"}`}>
                <p className="text-xs text-ink-2">{l}</p><p className="tnum mt-1 text-2xl font-semibold">{v}</p><p className="mt-1 text-2xs text-ink-2">{s}</p>
              </div>
            ))}
          </Card>
          <div className="mt-6 grid gap-6 xl:grid-cols-12">
            <SplitRow id="insights.ai" label="AI insights" mainSpan={7} main={<Card>
              <CardHeader><CardTitle>Obligation rate by business unit</CardTitle></CardHeader>
              <CardContent>
                <BarListChart rows={d.compliance_by_bu.map((b) => ({ key: b.bu, label: b.bu, rate: b.obligation_rate, sub: `${b.active_employees} people` }))
                  .sort((a, b) => (a.key === "Unknown" ? 1 : b.key === "Unknown" ? -1 : (a.rate.rate ?? -1) - (b.rate.rate ?? -1)))} />
              </CardContent>
            </Card>} aside={<InsightPanel highlights={ai.data?.highlights} mode={ai.data?.mode} loading={ai.loading} error={ai.error} referenceDate={ai.data?.reference_date} sources={ai.data?.sources} />} />
            <Card className="overflow-hidden xl:col-span-5">
              <CardHeader><CardTitle>Compliance rate by unit of measure</CardTitle></CardHeader>
              <TableWrap className="mt-3"><Table><THead><TR><TH>Unit</TH><TH className="num">Compliant</TH><TH className="num">Of</TH><TH className="num">Rate</TH></TR></THead>
                <TBody>{[["Obligations", d.compliance.obligation_rate], ["Training obligations", d.compliance.training_obligation_rate], ["Employees", d.compliance.employee_rate]].map(([l, r]) => {
                  const rb = r as RateBlock;
                  return <TR key={l as string}><TD>{l as string}</TD><TD className="num">{rb.numerator.toLocaleString("en-GB")}</TD><TD className="num">{rb.denominator.toLocaleString("en-GB")}</TD><TD className="num font-semibold">{rb.display}</TD></TR>;
                })}</TBody></Table></TableWrap>
              <MethodNote className="px-5 py-3">At Risk counts as compliant. The employee rate excludes Unresolved and Not Applicable employees.</MethodNote>
            </Card>
            <Card className="overflow-hidden xl:col-span-7">
              <CardHeader><CardTitle>Provider coverage</CardTitle></CardHeader>
              <TableWrap className="mt-3"><Table><THead><TR><TH>Provider</TH><TH className="num">Records in interval</TH><TH className="num">Observed hours</TH><TH>Supplied coverage</TH></TR></THead>
                <TBody>{d.coverage.map((c) => (
                  <TR key={c.provider}><TD>{c.provider}</TD><TD className="num">{(d.by_provider[c.provider]?.records ?? 0).toLocaleString("en-GB")}</TD><TD className="num">{fmtNum(d.by_provider[c.provider]?.observed_hours ?? 0, 1)}</TD>
                    <TD className="text-xs">{fmtDate(c.first_activity)} to {fmtDate(c.last_activity)}<p className="text-2xs text-ink-2">{c.note}</p></TD></TR>
                ))}</TBody></Table></TableWrap>
              <MethodNote className="px-5 py-3">{d.trend_note}</MethodNote>
            </Card>
          </div>
          {ai.data?.insights && (
            <Card className="mt-6"><CardHeader><CardTitle>Narrative</CardTitle><span className="text-2xs text-ink-2">{ai.data.mode === "llm" ? "Language model, numbers verified" : "Generated from the data"}</span></CardHeader><CardContent><Markdown text={ai.data.insights} /></CardContent></Card>
          )}
        </>
      )}
    </>
  );
}
