"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { fmtDate, fmtNum } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Button, Empty, ErrorText, Input, Loading, Notice, PageHeader, Panel, Tabs } from "@/components/ui";

interface Req {
  request_id: string; requester: string; item_type: string; title: string | null; cost_eur: number; duration_hours: number | null;
  justification: string; cost_centre: string | null; request_date: string | null; paid: boolean; state: string; current_stage: string | null;
  stages: string[]; decided: string[]; decisions: { sequence: number; role: string; decision: string; decision_date: string | null; actor: string; comment: string | null }[]; source: string;
}

function Stages({ r }: { r: Req }) {
  return (
    <ol className="flex flex-wrap items-center gap-1 text-xs" aria-label="Approval stages">
      {r.stages.map((s, i) => {
        const d = r.decisions.find((x) => x.role === s);
        const cur = r.current_stage === s && r.state === "Pending";
        return (
          <li key={s} className="flex items-center gap-1">
            {i > 0 && <span className="text-muted">then</span>}
            <span className={`rounded-[4px] border px-1.5 py-0.5 ${d?.decision === "Approved" ? "border-ok/50 bg-ok/10" : d?.decision === "Rejected" ? "border-crit/50 bg-crit/10" : cur ? "border-ink font-semibold" : "border-rule text-muted"}`}>
              {s}{d ? `: ${d.decision.toLowerCase()}` : cur ? ": waiting" : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default function Requests() {
  const { user, refreshBadge } = useShell();
  const approver = user.role !== "Employee";
  const [tab, setTab] = useState<"queue" | "all">(approver ? "queue" : "all");
  const { data, error, loading, reload } = useApi<Req[]>(tab === "queue" ? "/api/requests?actionable=true" : "/api/requests");
  const approvers = useApi<{ Training: string[]; Finance: string[]; Manager: string }>(user.role === "Training" ? "/api/approvers" : null);
  const act = useAction();
  const [comment, setComment] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<{ role: string; emails: string } | null>(null);

  const decide = (r: Req, decision: "Approved" | "Rejected") =>
    act.run(async () => {
      const res = await api<{ state: string; current_stage: string | null }>(`/api/requests/${r.request_id}/decision`, { body: { decision, comment: comment[r.request_id] || null } });
      reload(); refreshBadge();
      return res;
    }, (res) => `${r.request_id} ${decision.toLowerCase()}. ${res.state === "Pending" ? `Now waiting for ${res.current_stage}.` : `Final state: ${res.state}.`}`);

  const saveApprovers = () => edit && act.run(async () => {
    const r = await api("/api/approvers", { method: "PUT", body: { role: edit.role, emails: edit.emails.split(/[\s,;]+/).filter(Boolean) } });
    setEdit(null); approvers.reload();
    return r;
  }, "Approver identities saved and recorded in the audit trail.");

  const title = user.role === "Employee" ? "My requests" : user.role === "Finance" ? "Paid approvals" : "Approvals";
  const intro = user.role === "Employee"
    ? "Requests for courses or certifications. Every request goes to your manager, then Training, then Finance when it costs money. Free self-enrolment from the catalogue needs no request."
    : user.role === "Finance"
      ? "Paid requests that reached the Finance stage. Finance acts only after the manager and Training have approved."
      : "Decide requests waiting at your stage. Stages are fixed: Manager, then Training, then Finance for paid requests. A rejection ends the request.";

  return (
    <>
      <PageHeader title={title} intro={intro} />
      {act.message && <div className="mb-4"><Notice kind={act.message.kind}>{act.message.text}</Notice></div>}
      {user.role === "Training" && approvers.data && (
        <Panel title="Approver identities" className="mb-5" aside={<span className="text-xs text-muted">Only Training can change these</span>}>
          <div className="grid gap-3 text-sm md:grid-cols-3">
            <div><div className="font-medium">Manager stage</div><div className="text-muted">{approvers.data.Manager}</div></div>
            {(["Training", "Finance"] as const).map((role) => (
              <div key={role}>
                <div className="font-medium">{role} stage</div>
                {edit?.role === role ? (
                  <div className="mt-1 flex gap-2">
                    <Input className="flex-1" value={edit.emails} onChange={(e) => setEdit({ role, emails: e.target.value })} />
                    <Button size="sm" variant="primary" onClick={saveApprovers}>Save</Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-muted">{approvers.data![role].join(", ")}</span>
                    <Button size="sm" variant="ghost" onClick={() => setEdit({ role, emails: approvers.data![role].join(", ") })}>Change</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Panel>
      )}
      {approver && (
        <Tabs value={tab} onChange={setTab} items={[{ value: "queue", label: "Waiting for me" }, { value: "all", label: user.role === "Manager" ? "All team requests" : "All visible requests" }]} />
      )}
      <ErrorText error={error} />
      {loading && !data ? <Loading what="requests" /> : data && (
        <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
          <table className="ledger">
            <thead><tr><th>Request</th><th>Requester</th><th className="num">EUR</th><th>Stages</th><th>State</th>{tab === "queue" && <th>Decision</th>}</tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.request_id}>
                  <td className="max-w-xs">
                    <div className="font-medium">{r.title || r.request_id}</div>
                    <div className="text-xs text-muted">{r.request_id}, {fmtDate(r.request_date)}{r.duration_hours ? `, ${fmtNum(r.duration_hours, 1)} h` : ""}{r.cost_centre ? `, cost centre ${r.cost_centre}` : ""}</div>
                    <div className="text-xs">{r.justification}</div>
                  </td>
                  <td className="text-sm">{r.requester}</td>
                  <td className="num">{fmtNum(r.cost_eur, 2)}</td>
                  <td><Stages r={r} />{r.source === "seed" && <div className="mt-1 text-xs text-muted">Seeded history records roles, not individual approvers</div>}</td>
                  <td className="font-medium">{r.state}</td>
                  {tab === "queue" && (
                    <td className="min-w-56">
                      <Input placeholder="Comment (optional)" className="mb-1 w-full text-xs" value={comment[r.request_id] || ""} onChange={(e) => setComment({ ...comment, [r.request_id]: e.target.value })} />
                      <div className="flex gap-1">
                        <Button size="sm" variant="primary" onClick={() => decide(r, "Approved")} disabled={act.busy}>Approve</Button>
                        <Button size="sm" variant="danger" onClick={() => decide(r, "Rejected")} disabled={act.busy}>Reject</Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!data.length && <Empty>{tab === "queue" ? "Nothing is waiting for your decision." : "No requests yet. Request a course from the catalogue."}</Empty>}
        </div>
      )}
    </>
  );
}
