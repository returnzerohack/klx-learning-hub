"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { fmtDate, RateBlock } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { BarList, DeadlineRail, StatusBar } from "@/components/charts";
import { PersonProfile } from "@/components/PersonProfile";
import { useShell } from "@/components/Shell";
import { Button, ErrorText, LinkText, Loading, Notice, PageHeader, Panel, RateFigure, Select, StatusPill } from "@/components/ui";

export default function Overview() {
  const { user } = useShell();
  const router = useRouter();
  useEffect(() => {
    if (user.role === "Finance") router.replace("/requests");
  }, [user, router]);
  if (user.role === "Employee")
    return (
      <>
        <PageHeader title="My learning" intro="Your obligations, deadlines, recommendations, certifications and platform access." />
        <PersonProfile personId={user.person_id} self />
      </>
    );
  if (user.role === "Manager") return <TeamView />;
  if (user.role === "Training") return <CompanyView />;
  return null;
}

interface Rates {
  active_employees: number;
  obligation_rate: RateBlock;
  training_obligation_rate: RateBlock;
  certification_obligation_rate: RateBlock;
  employee_rate: RateBlock;
  employee_status: Record<string, number>;
  obligation_status: Record<string, number>;
  obligation_training_status: Record<string, number>;
}

interface Member {
  person_id: string; name: string; email: string; bu: string; job_title: string; status: string;
  next_deadline: string | null; overdue: number; at_risk: number; eligibility_diagnostic: string | null;
}

function TeamView() {
  const { meta, refreshBadge } = useShell();
  const { data, error, loading } = useApi<{ team_size: number; rates: Rates; members: Member[]; upcoming_deadlines: { person_id: string; name: string; title: string; target_date: string; compliance: string }[] }>("/api/dashboard/team");
  const [filter, setFilter] = useState("all");
  const act = useAction();
  if (loading) return <Loading what="team" />;
  if (error || !data) return <ErrorText error={error} />;
  const members = data.members.filter((m) => filter === "all" || m.status === filter);
  const remind = (m: Member) =>
    act.run(() => api("/api/reminders", { body: { person_id: m.person_id } }).then((r) => { refreshBadge(); return r; }), `Reminder sent to ${m.name}. It is visible in their notifications and recorded in the audit trail.`);
  return (
    <>
      <PageHeader title="My team" intro={`${data.team_size} direct reports in the current HR hierarchy. Only your direct reports are visible here.`} />
      <div className="mb-5 grid gap-5 rounded-[10px] border border-rule bg-surface p-5 md:grid-cols-[1fr_1fr_2fr]">
        <RateFigure label="Employees with no overdue obligation" rate={data.rates.employee_rate} big />
        <RateFigure label="Obligations compliant" rate={data.rates.obligation_rate} note="(At Risk included)" />
        <div>
          <div className="mb-2 text-xs text-muted">Employee status</div>
          <StatusBar counts={data.rates.employee_status} label="Team employee status" />
        </div>
      </div>
      {meta && (
        <Panel title="Team deadlines in the next 30 days" className="mb-5">
          <DeadlineRail refDate={meta.reference_date} before={10} after={45}
            items={data.upcoming_deadlines.map((d, i) => ({ id: `${d.person_id}-${i}`, title: d.title, date: d.target_date, status: d.compliance, who: d.name }))} />
        </Panel>
      )}
      {act.message && <div className="mb-4"><Notice kind={act.message.kind}>{act.message.text}</Notice></div>}
      <Panel
        title="Direct reports"
        aside={
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by status">
            <option value="all">All statuses</option>
            {["Non-Compliant", "At Risk", "Compliant", "Unresolved", "Not Applicable"].map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        }
      >
        <div className="-m-4 overflow-x-auto">
          <table className="ledger">
            <thead><tr><th>Employee</th><th>Status</th><th className="num">Overdue</th><th className="num">At risk</th><th>Next deadline</th><th></th></tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.person_id}>
                  <td><LinkText href={`/people/${m.person_id}`}>{m.name}</LinkText><div className="text-xs text-muted">{m.job_title || "–"}, {m.bu}</div></td>
                  <td><StatusPill status={m.status} />{m.eligibility_diagnostic && <div className="text-xs text-muted">eligibility unresolved</div>}</td>
                  <td className="num">{m.overdue}</td>
                  <td className="num">{m.at_risk}</td>
                  <td className="tnum whitespace-nowrap">{m.next_deadline ? fmtDate(m.next_deadline) : "None upcoming"}</td>
                  <td className="text-right"><Button size="sm" onClick={() => remind(m)} disabled={act.busy}>Send reminder</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

interface Company {
  rates: Rates;
  by_bu: (Rates & { bu: string })[];
  by_category: (Rates & { category: string })[];
  training_level: { course_id: string; title: string; provider: string; display: string; numerator: number; denominator: number; at_risk: number; non_compliant: number }[];
}

function CompanyView() {
  const [bu, setBu] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const q = useMemo(() => {
    const p = new URLSearchParams();
    if (bu) p.set("bu", bu);
    if (category) p.set("category", category);
    return `/api/dashboard/company?${p.toString()}`;
  }, [bu, category]);
  const all = useApi<Company>("/api/dashboard/company");
  const { data, error, loading } = useApi<Company>(q);
  if (error) return <ErrorText error={error} />;
  const buRows = (all.data?.by_bu || [])
    .map((b) => ({ key: b.bu, label: b.bu, rate: b.obligation_rate, extra: `${b.active_employees} employees` }))
    .sort((a, b) => (a.key === "Unknown" ? 1 : b.key === "Unknown" ? -1 : (a.rate.rate ?? -1) - (b.rate.rate ?? -1)));
  return (
    <>
      <PageHeader
        title="Company compliance"
        intro="Calculated from fixed rules for every active employee, including people without enrolments. Rates add up numerators and denominators across BUs; they are never averaged."
        actions={
          <>
            <Select value={bu} onChange={(e) => setBu(e.target.value)} aria-label="Business unit">
              <option value="">All business units</option>
              {(all.data?.by_bu || []).map((b) => <option key={b.bu} value={b.bu}>{b.bu}</option>)}
            </Select>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Internal or external">
              <option value="">Internal and external</option>
              <option value="KLx_Int">Internal</option>
              <option value="KLx_Ext">External</option>
            </Select>
          </>
        }
      />
      {loading || !data ? <Loading what="compliance" /> : (
        <>
          <div className="mb-5 grid gap-6 rounded-[10px] border border-rule bg-surface p-5 lg:grid-cols-[1.1fr_1fr_1fr_1fr]">
            <RateFigure label="Obligations compliant (training and certifications)" rate={data.rates.obligation_rate} big />
            <RateFigure label="Employees with no overdue obligation" rate={data.rates.employee_rate} note="(Unresolved excluded)" />
            <RateFigure label="Training obligations compliant" rate={data.rates.training_obligation_rate} />
            <RateFigure label="Certification obligations compliant" rate={data.rates.certification_obligation_rate} />
          </div>
          <div className="mb-5 grid gap-5 lg:grid-cols-2">
            <Panel title={`Employee status (${data.rates.active_employees.toLocaleString("en-GB")} active)`}>
              <StatusBar counts={data.rates.employee_status} label="Employee status" />
            </Panel>
            <Panel title="Obligation status">
              <StatusBar counts={data.rates.obligation_status} label="Obligation status" />
              <p className="mt-3 text-xs text-muted">
                Training status: {Object.entries(data.rates.obligation_training_status).map(([k, v]) => `${k} ${v.toLocaleString("en-GB")}`).join(", ")}
              </p>
            </Panel>
          </div>
        </>
      )}
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Panel title="Obligations compliant by business unit" aside={<span className="text-xs text-muted">Lowest first. Select a BU to filter.</span>}>
          {all.data ? <BarList rows={buRows} selected={bu || null} onSelect={(k) => setBu(bu === k ? "" : k)} /> : <Loading />}
        </Panel>
        <Panel title="Mandatory trainings with the most overdue obligations">
          {data ? (
            <div className="-m-4 overflow-x-auto">
              <table className="ledger">
                <thead><tr><th>Training</th><th className="num">Overdue</th><th className="num">Rate</th></tr></thead>
                <tbody>
                  {[...data.training_level].sort((a, b) => b.non_compliant - a.non_compliant).slice(0, 12).map((t) => (
                    <tr key={t.course_id}>
                      <td className="max-w-xs"><div className="truncate">{t.title}</div><div className="text-xs text-muted">{t.provider}, {t.course_id}</div></td>
                      <td className="num">{t.non_compliant.toLocaleString("en-GB")}</td>
                      <td className="num" title={`${t.numerator} of ${t.denominator}`}>{t.display}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Loading />}
        </Panel>
      </div>
      <p className="mt-4 text-sm"><LinkText href="/people">Browse every employee and drill down</LinkText></p>
    </>
  );
}
