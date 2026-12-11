"use client";

import { useMemo, useState } from "react";
import { fmtDate, fmtNum, RateBlock } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { BarList } from "@/components/charts";
import { Markdown } from "@/components/Markdown";
import { useShell } from "@/components/Shell";
import { Empty, ErrorText, Input, Loading, PageHeader, Panel, RateFigure, Select, Stat } from "@/components/ui";

interface Kpis {
  interval: { start: string; end: string; reference_date: string };
  population: { active_employees: number };
  training_requests: number; implemented_trainings: number; approved_requests: number; implementation_rate: RateBlock;
  training_status: Record<string, number>;
  total_training_hours: { display: string; records_with_hours: number; records_missing_hours: number; note: string };
  average_training_hours: { display: string; denominator_employees: number; note: string };
  distinct_courses: number; individual_participations: number; activity_records_in_interval: number;
  unresolved_identity_records_excluded: number;
  by_provider: Record<string, { records: number; observed_hours: number; missing_hours_records: number; completed: number }>;
  compliance: { obligation_rate: RateBlock; training_obligation_rate: RateBlock; employee_rate: RateBlock };
  compliance_by_bu: { bu: string; active_employees: number; obligation_rate: RateBlock; employee_rate: RateBlock }[];
  coverage: { provider: string; records: number; first_activity: string | null; last_activity: string | null; note: string }[];
  trend_note: string;
  scope: { role: string; employees: number };
}

export default function Insights() {
  const { user } = useShell();
  const [bu, setBu] = useState("");
  const [category, setCategory] = useState("");
  const [person, setPerson] = useState("");
  const lookups = useApi<{ bus: string[] }>(user.role === "Training" ? "/api/lookups" : null);
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (bu) p.set("bu", bu);
    if (category) p.set("category", category);
    if (person) p.set("person_id", person);
    return p.toString();
  }, [bu, category, person]);
  const { data, error, loading } = useApi<Kpis>(`/api/kpis?${qs}`);
  const ai = useApi<{ insights: string; mode: string }>(`/api/ai/insights?${new URLSearchParams({ ...(bu ? { bu } : {}), ...(category ? { category } : {}) })}`);
  const unitTable = data ? [
    { k: "obligation", label: "Obligation rate", rate: data.compliance.obligation_rate },
    { k: "training", label: "Training obligation rate", rate: data.compliance.training_obligation_rate },
    { k: "employee", label: "Employee rate", rate: data.compliance.employee_rate },
  ] : [];
  return (
    <>
      <PageHeader
        title={user.role === "Training" ? "Executive indicators" : "Team indicators"}
        intro="Indicators use the same population, interval and rules as the dashboards. Hours are observed hours only; estimated course durations are excluded. Provider extracts cover different partial periods, so no trend is inferred."
        actions={user.role === "Training" && (
          <>
            <Select value={bu} onChange={(e) => setBu(e.target.value)} aria-label="Business unit"><option value="">All business units</option>{lookups.data?.bus.map((b) => <option key={b}>{b}</option>)}</Select>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Internal or external"><option value="">Internal and external</option><option value="KLx_Int">Internal</option><option value="KLx_Ext">External</option></Select>
            <Input placeholder="Employee ID, e.g. HR00280" value={person} onChange={(e) => setPerson(e.target.value.trim())} className="w-48" />
          </>
        )}
      />
      <ErrorText error={error} />
      {loading && !data ? <Loading what="indicators" /> : data && (
        <>
          <p className="mb-3 text-sm text-muted">
            Interval {fmtDate(data.interval.start)} to {fmtDate(data.interval.end)}, {data.population.active_employees.toLocaleString("en-GB")} active employees in scope ({data.scope.role} view).
          </p>
          <div className="mb-5 grid grid-cols-2 gap-6 rounded-[10px] border border-rule bg-surface p-5 md:grid-cols-4">
            <Stat label="Training requests" value={data.training_requests} sub="created in the interval, all states" />
            <Stat label="Implemented trainings" value={data.implemented_trainings} sub={`of ${data.approved_requests} approved, with linked activity`} />
            <RateFigure label="Implementation rate" rate={data.implementation_rate} />
            <Stat label="Observed training hours" value={data.total_training_hours.display} sub={`${data.total_training_hours.records_missing_hours} records without hours`} />
            <Stat label="Average hours per employee" value={data.average_training_hours.display} sub="includes employees with no activity" />
            <Stat label="Distinct courses" value={data.distinct_courses} sub="provider and content identity" />
            <Stat label="Individual participations" value={data.individual_participations.toLocaleString("en-GB")} sub="employee and course, counted once" />
            <Stat label="Activity records" value={data.activity_records_in_interval.toLocaleString("en-GB")} sub={`${data.unresolved_identity_records_excluded} unmatched rows excluded`} />
          </div>
          <div className="mb-5 grid gap-5 lg:grid-cols-[1fr_1fr]">
            <Panel title="Compliance rate, by unit of measure">
              <table className="ledger">
                <thead><tr><th>Unit</th><th className="num">Compliant</th><th className="num">Of</th><th className="num">Rate</th></tr></thead>
                <tbody>{unitTable.map((u) => <tr key={u.k}><td>{u.label}</td><td className="num">{u.rate.numerator.toLocaleString("en-GB")}</td><td className="num">{u.rate.denominator.toLocaleString("en-GB")}</td><td className="num font-semibold">{u.rate.display}</td></tr>)}</tbody>
              </table>
              <p className="mt-2 text-xs text-muted">At Risk counts as compliant. The employee rate excludes Unresolved and Not Applicable employees.</p>
            </Panel>
            <Panel title="Activity status in the interval">
              <BarList rows={Object.entries(data.training_status).map(([k, v]) => ({ key: k, label: k, rate: { numerator: v, denominator: data.activity_records_in_interval, rate: data.activity_records_in_interval ? (v / data.activity_records_in_interval) * 100 : null, display: v.toLocaleString("en-GB") } }))} />
              <p className="mt-2 text-xs text-muted">Counts of provider and supplementary records. Obligation statuses are shown on the compliance pages.</p>
            </Panel>
          </div>
          <div className="mb-5 grid gap-5 lg:grid-cols-[1.1fr_1fr]">
            <Panel title="Obligation rate by business unit">
              {data.compliance_by_bu.length ? (
                <BarList rows={data.compliance_by_bu.map((b) => ({ key: b.bu, label: b.bu, rate: b.obligation_rate, extra: `${b.active_employees} employees` }))
                  .sort((a, b) => (a.key === "Unknown" ? 1 : b.key === "Unknown" ? -1 : (a.rate.rate ?? -1) - (b.rate.rate ?? -1)))} />
              ) : <Empty>No business unit in scope.</Empty>}
            </Panel>
            <Panel title="Provider coverage">
              <table className="ledger">
                <thead><tr><th>Provider</th><th className="num">In interval</th><th className="num">Hours</th><th>Supplied coverage</th></tr></thead>
                <tbody>
                  {data.coverage.map((c) => (
                    <tr key={c.provider}>
                      <td>{c.provider}</td>
                      <td className="num">{(data.by_provider[c.provider]?.records ?? 0).toLocaleString("en-GB")}</td>
                      <td className="num">{fmtNum(data.by_provider[c.provider]?.observed_hours ?? 0, 1)}</td>
                      <td className="text-xs">{fmtDate(c.first_activity)} to {fmtDate(c.last_activity)}<div className="text-muted">{c.note}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted">{data.trend_note}</p>
            </Panel>
          </div>
        </>
      )}
      <Panel title="AI insights" aside={ai.data && <span className="text-xs text-muted">{ai.data.mode === "llm" ? "Written by the language model, numbers verified" : "Generated from the data"}</span>}>
        {ai.loading && !ai.data ? <Loading what="insights" /> : ai.data ? <Markdown text={ai.data.insights} /> : <ErrorText error={ai.error} />}
      </Panel>
    </>
  );
}
