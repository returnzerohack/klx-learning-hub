"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { fmtDate, fmtNum, RateBlock } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { DeadlineRail } from "./charts";
import { useShell } from "./Shell";
import { Button, Empty, ErrorText, Loading, Notice, Panel, RateFigure, StatusPill, Tabs, TrainingStatus } from "./ui";

interface Obligation {
  key: string;
  kind: string;
  title: string;
  course_id: string | null;
  cert_id: string | null;
  sources: string[];
  target_date: string | null;
  target_basis: string;
  window_days: number;
  compliance: string;
  training_status: string | null;
  completion_date: string | null;
  evidence: { provider: string; source_file: string; source_row: number }[];
  late: boolean;
}

export interface Profile {
  person: {
    person_id: string; name: string; email: string; code: string; category: string; bu: string; role: string; job_title: string;
    team: string | null; status: string; next_deadline: string | null; eligibility_diagnostic: string | null; manager_email: string;
  };
  obligations: Obligation[];
  rates: { obligation_rate: RateBlock; training_obligation_rate: RateBlock; employee_status: Record<string, number> };
  assignments: { assignment_id: string; title: string; type: string; status: string; target_date: string | null; assigned_by_role: string | null; url: string | null; course_active: boolean | null }[];
  recommendations: { assignment_id: string; title: string; provider: string | null; status: string; url: string | null; assigned_by: string | null }[];
  certifications: { cert_id: string; name: string; issuer: string; expiry: string | null; validation_state: string; role_relevant: boolean; affects_compliance: boolean; renews_cert_id: string | null; obligation: { compliance: string } | null }[];
  requests: { request_id: string; title: string | null; cost_eur: number; state: string; current_stage: string | null }[];
  platform: { provider: string; association: string; activity_records: number; last_activity: string | null; entitlement: string; entitlement_source: string; renewal_date: string | null }[];
  paths: { path_assignment_id: string; path_name: string; progress_display: string; status: string; completed_mandatory: number; total_mandatory: number }[];
  activity: { provider: string; title?: string; content_id: string; course_id: string | null; activity_date: string | null; status: string; progress: number | null; hours: number | null; source_file: string; source_row: number }[];
  activity_total: number;
}

type Tab = "obligations" | "recommendations" | "certifications" | "access" | "history";

export function PersonProfile({ personId, self }: { personId: string; self?: boolean }) {
  const { meta, refreshBadge } = useShell();
  const { data, error, loading, reload } = useApi<Profile>(`/api/people/${personId}`);
  const [tab, setTab] = useState<Tab>("obligations");
  const act = useAction();

  if (loading && !data) return <Loading what="profile" />;
  if (error) return <ErrorText error={error} />;
  if (!data) return null;
  const p = data.person;
  const open = data.obligations.filter((o) => o.training_status !== "Completed");
  const pendingRecs = data.recommendations.filter((r) => r.status === "Active");

  const accept = (ids?: string[]) =>
    act.run(async () => {
      const r = await api<{ accepted: string[] }>("/api/recommendations/accept", { body: { assignment_ids: ids ?? null } });
      reload();
      refreshBadge();
      return r;
    }, (r) => `${r.accepted.length} recommendation(s) accepted. They stay visible and do not change your compliance.`);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 rounded-[10px] border border-rule bg-surface p-5 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
        <div>
          <div className="text-xl font-semibold">{p.name}</div>
          <div className="text-sm text-muted">
            {p.job_title || p.role} in {p.bu}, {p.category === "KLx_Int" ? "internal" : "external"} ({p.code})
          </div>
          <div className="mt-3"><StatusPill status={p.status} /></div>
          {p.eligibility_diagnostic && <p className="mt-2 text-xs text-muted">{p.eligibility_diagnostic}</p>}
        </div>
        <RateFigure label="Obligations compliant" rate={data.rates.obligation_rate} note="(At Risk counts as compliant)" />
        <div>
          <div className="text-xs text-muted">Open obligations</div>
          <div className="tnum text-2xl font-semibold">{open.length}</div>
          <div className="text-xs text-muted">{data.obligations.length - open.length} completed</div>
        </div>
        <div>
          <div className="text-xs text-muted">Next deadline</div>
          <div className="tnum text-2xl font-semibold">{p.next_deadline ? fmtDate(p.next_deadline) : "None upcoming"}</div>
          <div className="text-xs text-muted">{data.obligations.filter((o) => o.compliance === "Non-Compliant").length} overdue</div>
        </div>
      </div>

      {meta && (
        <Panel title="Deadlines around the reference date">
          <DeadlineRail
            refDate={meta.reference_date}
            items={data.obligations.filter((o) => o.training_status !== "Completed").map((o) => ({ id: o.key, title: o.title, date: o.target_date, status: o.compliance }))}
          />
        </Panel>
      )}

      {act.message && <Notice kind={act.message.kind}>{act.message.text}</Notice>}

      <div>
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          items={[
            { value: "obligations", label: "Obligations", count: data.obligations.length },
            { value: "recommendations", label: "Recommendations and enrolments", count: data.recommendations.length + data.assignments.filter((a) => a.type !== "Mandatory").length },
            { value: "certifications", label: "Certifications", count: data.certifications.length },
            { value: "access", label: "Platform access" },
            { value: "history", label: "Learning history", count: data.activity_total },
          ]}
        />
        {tab === "obligations" && (
          <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
            <table className="ledger">
              <thead>
                <tr><th>Obligation</th><th>Source</th><th>Target date</th><th>Compliance</th><th>Training status</th><th>Evidence</th></tr>
              </thead>
              <tbody>
                {data.obligations.map((o) => (
                  <tr key={o.key}>
                    <td className="max-w-sm">
                      <div className="font-medium">{o.title}</div>
                      <div className="text-xs text-muted">{o.kind === "certification" ? "Certification" : `Course ${o.course_id}`}, warning window {o.window_days} days</div>
                    </td>
                    <td className="text-xs">{o.sources.join(", ")}</td>
                    <td className="tnum whitespace-nowrap">
                      {fmtDate(o.target_date)}
                      <div className="text-xs text-muted">{o.target_basis}</div>
                    </td>
                    <td><StatusPill status={o.compliance} /></td>
                    <td>
                      <TrainingStatus value={o.training_status} />
                      {o.late && <div className="text-xs text-muted">completed after deadline</div>}
                    </td>
                    <td className="text-xs">
                      {o.evidence.length ? o.evidence.map((e) => `${e.provider}, ${e.source_file} row ${e.source_row}`).join("; ") : o.completion_date ? fmtDate(o.completion_date) : "None"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.obligations.length && <Empty>No obligations. {p.eligibility_diagnostic || ""}</Empty>}
          </div>
        )}
        {tab === "recommendations" && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel
              title="Recommended by a manager"
              aside={self && pendingRecs.length > 1 ? <Button size="sm" onClick={() => accept()} disabled={act.busy}>Accept all</Button> : null}
            >
              {data.recommendations.length ? (
                <ul className="divide-y divide-rule">
                  {data.recommendations.map((r) => (
                    <li key={r.assignment_id} className="flex items-center justify-between gap-3 py-2">
                      <div>
                        <div className="text-sm font-medium">{r.title}</div>
                        <div className="text-xs text-muted">{r.provider}, {r.status === "Accepted" ? "accepted" : "awaiting your answer"}</div>
                      </div>
                      {self && r.status === "Active" && <Button size="sm" onClick={() => accept([r.assignment_id])} disabled={act.busy}>Accept</Button>}
                    </li>
                  ))}
                </ul>
              ) : <Empty>No recommendations.</Empty>}
              <p className="mt-2 text-xs text-muted">Recommendations never create a compliance obligation.</p>
            </Panel>
            <Panel title="Voluntary and approved enrolments">
              {data.assignments.filter((a) => a.type !== "Mandatory").length ? (
                <ul className="divide-y divide-rule">
                  {data.assignments.filter((a) => a.type !== "Mandatory").map((a) => (
                    <li key={a.assignment_id} className="py-2 text-sm">
                      <div className="font-medium">{a.title}</div>
                      <div className="text-xs text-muted">{a.type}{a.course_active === false ? ", course deactivated" : ""}</div>
                    </li>
                  ))}
                </ul>
              ) : <Empty>No voluntary enrolments yet.</Empty>}
            </Panel>
          </div>
        )}
        {tab === "certifications" && (
          <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
            <table className="ledger">
              <thead><tr><th>Certification</th><th>Expiry</th><th>Validation</th><th>Role relevant</th><th>Compliance effect</th></tr></thead>
              <tbody>
                {data.certifications.map((c) => (
                  <tr key={c.cert_id}>
                    <td><div className="font-medium">{c.name}</div><div className="text-xs text-muted">{c.issuer}, {c.cert_id}{c.renews_cert_id ? `, renews ${c.renews_cert_id}` : ""}</div></td>
                    <td className="tnum">{fmtDate(c.expiry)}</td>
                    <td>{c.validation_state}</td>
                    <td>{c.role_relevant ? "Yes" : "No"}</td>
                    <td>{c.affects_compliance && c.obligation ? <StatusPill status={c.obligation.compliance} /> : <span className="text-xs text-muted">Not counted</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.certifications.length && <Empty>No certifications registered.</Empty>}
          </div>
        )}
        {tab === "access" && (
          <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
            <table className="ledger">
              <thead><tr><th>Platform</th><th>Association (from activity)</th><th>Entitlement (licence)</th><th>Renewal</th></tr></thead>
              <tbody>
                {data.platform.map((x) => (
                  <tr key={x.provider}>
                    <td className="font-medium">{x.provider}</td>
                    <td>{x.association}{x.activity_records ? <span className="text-xs text-muted"> ({x.activity_records} records, last {fmtDate(x.last_activity)})</span> : null}</td>
                    <td>{x.entitlement}<div className="text-xs text-muted">{x.entitlement_source}</div></td>
                    <td className="tnum">{x.renewal_date ? fmtDate(x.renewal_date) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-2 text-xs text-muted">Activity shows an association only; it never grants access. Without a supplied entitlement the state is Unknown.</p>
          </div>
        )}
        {tab === "history" && (
          <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
            <table className="ledger">
              <thead><tr><th>Activity</th><th>Provider</th><th>Date</th><th>Status</th><th className="num">Progress</th><th className="num">Observed hours</th><th>Source</th></tr></thead>
              <tbody>
                {data.activity.map((a, i) => (
                  <tr key={i}>
                    <td className="max-w-xs">{a.title || a.content_id}<div className="text-xs text-muted">{a.course_id || "not catalogued"}</div></td>
                    <td>{a.provider}</td>
                    <td className="tnum whitespace-nowrap">{fmtDate(a.activity_date)}</td>
                    <td><TrainingStatus value={a.status} /></td>
                    <td className="num">{a.progress === null ? "–" : `${fmtNum(a.progress, 0)}%`}</td>
                    <td className="num">{a.hours === null ? "missing" : fmtNum(a.hours, 2)}</td>
                    <td className="text-xs text-muted">{a.source_file} row {a.source_row}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.activity.length && <Empty>No learning activity recorded.</Empty>}
          </div>
        )}
      </div>

      {data.paths.length > 0 && (
        <Panel title="Learning paths">
          <ul className="divide-y divide-rule">
            {data.paths.map((x) => (
              <li key={x.path_assignment_id} className="flex justify-between py-2 text-sm">
                <span>{x.path_name}</span>
                <span className="tnum">{x.completed_mandatory} of {x.total_mandatory} mandatory modules, {x.progress_display} ({x.status})</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
