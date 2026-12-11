"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Button, Empty, ErrorText, Field, Input, Loading, Notice, PageHeader, Panel, Select, StatusPill, Tabs } from "@/components/ui";

interface Cert {
  cert_id: string; name: string; issuer: string; obtained: string | null; expiry: string | null; role_relevant: boolean; validation_state: string;
  evidence_ref: string; cost_eur: number; renews_cert_id: string | null; validated_at: string | null; validated_by: string | null; request_id: string | null;
  name_person: string; affects_compliance: boolean; obligation: { compliance: string; counted_cert: string } | null;
}
const BLANK = { name: "", issuer: "", obtained: "", expiry: "", role_relevant: "true", evidence_ref: "", cost_eur: "0", renews_cert_id: "" };

export default function Certifications() {
  const { user, refreshBadge } = useShell();
  const [tab, setTab] = useState<"pending" | "all">(user.role === "Training" ? "pending" : "all");
  const { data, error, loading, reload } = useApi<Cert[]>(tab === "pending" ? "/api/certifications?state=Pending" : "/api/certifications");
  const act = useAction();
  const [form, setForm] = useState<typeof BLANK | null>(null);

  const register = () => form && act.run(async () => {
    const r = await api<Cert>("/api/certifications", { body: { ...form, role_relevant: form.role_relevant === "true", cost_eur: Number(form.cost_eur), renews_cert_id: form.renews_cert_id || null } });
    setForm(null); reload(); refreshBadge();
    return r;
  }, (r) => `${r.cert_id} registered and waiting for Training validation.${r.request_id ? ` Paid certification: request ${r.request_id} entered the approval workflow.` : ""}`);

  const validate = (c: Cert, decision: string) => act.run(async () => {
    const r = await api<Cert>(`/api/certifications/${c.cert_id}/validate`, { body: { decision } });
    reload();
    return r;
  }, `${c.cert_id} ${decision.toLowerCase()}.`);

  return (
    <>
      <PageHeader
        title={user.role === "Training" ? "Certification validation" : user.role === "Manager" ? "Team certifications" : "Certifications"}
        intro="Only certifications validated by Training and relevant to the role create an obligation. They are at risk inside the 60-day window before expiry, including the expiry day, and non-compliant after it. A renewal replaces the earlier certification only once Training validates it."
        actions={user.role === "Employee" && <Button variant="primary" onClick={() => setForm(BLANK)}>Register a certification</Button>}
      />
      {act.message && <div className="mb-4"><Notice kind={act.message.kind}>{act.message.text}</Notice></div>}
      {form && (
        <Panel title={form.renews_cert_id ? `Register a renewal of ${form.renews_cert_id}` : "Register a certification"} className="mb-5">
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Issuer"><Input value={form.issuer} onChange={(e) => setForm({ ...form, issuer: e.target.value })} /></Field>
            <Field label="Obtained on"><Input type="date" value={form.obtained} onChange={(e) => setForm({ ...form, obtained: e.target.value })} /></Field>
            <Field label="Expires on"><Input type="date" value={form.expiry} onChange={(e) => setForm({ ...form, expiry: e.target.value })} /></Field>
            <Field label="Relevant to my role"><Select value={form.role_relevant} onChange={(e) => setForm({ ...form, role_relevant: e.target.value })}><option value="true">Yes</option><option value="false">No</option></Select></Field>
            <Field label="Evidence reference" hint="Any reference: file name, link or ID"><Input value={form.evidence_ref} onChange={(e) => setForm({ ...form, evidence_ref: e.target.value })} /></Field>
            <Field label="Cost (EUR)" hint="A paid certification needs approval"><Input type="number" value={form.cost_eur} onChange={(e) => setForm({ ...form, cost_eur: e.target.value })} /></Field>
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={register} disabled={act.busy}>Register</Button>
            <Button onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </Panel>
      )}
      {user.role === "Training" && <Tabs value={tab} onChange={setTab} items={[{ value: "pending", label: "Waiting for validation" }, { value: "all", label: "All certifications" }]} />}
      <ErrorText error={error} />
      {loading && !data ? <Loading what="certifications" /> : data && (
        <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
          <table className="ledger">
            <thead><tr><th>Certification</th>{user.role !== "Employee" && <th>Employee</th>}<th>Obtained</th><th>Expiry</th><th>Relevant</th><th>Validation</th><th>Compliance</th><th></th></tr></thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.cert_id}>
                  <td className="max-w-xs"><div className="font-medium">{c.name}</div><div className="text-xs text-muted">{c.issuer}, {c.cert_id}{c.renews_cert_id ? `, renews ${c.renews_cert_id}` : ""}, {c.evidence_ref}</div></td>
                  {user.role !== "Employee" && <td>{c.name_person}</td>}
                  <td className="tnum whitespace-nowrap">{fmtDate(c.obtained)}</td>
                  <td className="tnum whitespace-nowrap">{fmtDate(c.expiry)}</td>
                  <td>{c.role_relevant ? "Yes" : "No"}</td>
                  <td>{c.validation_state}{c.validated_at && <div className="text-xs text-muted">{fmtDate(c.validated_at)}</div>}</td>
                  <td>{c.affects_compliance && c.obligation ? <StatusPill status={c.obligation.compliance} /> : <span className="text-xs text-muted">{c.obligation ? `replaced by ${c.obligation.counted_cert}` : "Not counted"}</span>}</td>
                  <td className="whitespace-nowrap text-right">
                    {user.role === "Training" && c.validation_state === "Pending" && (
                      <span className="flex justify-end gap-1">
                        <Button size="sm" variant="primary" onClick={() => validate(c, "Validated")} disabled={act.busy}>Validate</Button>
                        <Button size="sm" variant="danger" onClick={() => validate(c, "Rejected")} disabled={act.busy}>Reject</Button>
                      </span>
                    )}
                    {user.role === "Employee" && (
                      <Button size="sm" onClick={() => setForm({ ...BLANK, name: c.name, issuer: c.issuer, renews_cert_id: c.cert_id })}>Register renewal</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.length && <Empty>{tab === "pending" ? "No certification is waiting for validation." : "No certifications yet."}</Empty>}
        </div>
      )}
    </>
  );
}
