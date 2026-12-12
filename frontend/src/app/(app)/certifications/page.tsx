"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Check, Plus, X } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, FieldError } from "@/components/ui/input";
import { Segmented, Switch } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { StatusBadge } from "@/components/data/status";
import { ErrorState } from "@/components/data/states";
import { fmtDate } from "@/lib/format";

interface Cert {
  cert_id: string; name: string; issuer: string; obtained: string | null; expiry: string | null; role_relevant: boolean; validation_state: string;
  evidence_ref: string; cost_eur: number; renews_cert_id: string | null; validated_at: string | null; request_id: string | null;
  name_person: string; affects_compliance: boolean; obligation: { compliance: string; counted_cert: string } | null;
}

export default function CertificationsPage() {
  const { user, refreshNotifications } = useShell();
  const [tab, setTab] = React.useState<"pending" | "all">(user.role === "Training" ? "pending" : "all");
  const list = useApi<Cert[]>(tab === "pending" ? "/api/certifications?state=Pending" : "/api/certifications");
  const act = useAction();
  const [form, setForm] = React.useState<{ renews?: Cert } | null>(null);
  const validate = (c: Cert, decision: string) => act.run(async () => { const r = await api<Cert>(`/api/certifications/${c.cert_id}/validate`, { body: { decision } }); list.reload(); return r; }, `${c.cert_id} ${decision.toLowerCase()}.`);

  const columns: ColumnDef<Cert, unknown>[] = [
    { header: "Certification", accessorKey: "name", cell: ({ row: { original: c } }) => <div className="max-w-xs"><p className="font-medium">{c.name}</p><p className="text-2xs text-ink-2">{c.issuer}, {c.cert_id}{c.renews_cert_id ? `, renews ${c.renews_cert_id}` : ""}</p></div> },
    ...(user.role !== "Employee" ? [{ header: "Employee", accessorKey: "name_person" } as ColumnDef<Cert, unknown>] : []),
    { header: "Obtained", accessorKey: "obtained", cell: ({ getValue }) => <span className="tnum whitespace-nowrap">{fmtDate(getValue() as string)}</span> },
    { header: "Expiry", accessorKey: "expiry", cell: ({ getValue }) => <span className="tnum whitespace-nowrap">{fmtDate(getValue() as string)}</span> },
    { header: "Relevant", accessorKey: "role_relevant", cell: ({ getValue }) => (getValue() ? "Yes" : "No") },
    { header: "Validation", accessorKey: "validation_state", cell: ({ getValue }) => <Badge tone={getValue() === "Validated" ? "ok" : getValue() === "Rejected" ? "crit" : "warn"}>{getValue() as string}</Badge> },
    { header: "Compliance", id: "c", cell: ({ row: { original: c } }) => c.affects_compliance && c.obligation ? <StatusBadge status={c.obligation.compliance} /> : <span className="text-2xs text-ink-2">{c.obligation ? `Replaced by ${c.obligation.counted_cert}` : "Not counted"}</span> },
    { header: "", id: "a", enableSorting: false, meta: { align: "right" }, cell: ({ row: { original: c } }) => (
      <span className="flex justify-end gap-1">
        {user.role === "Training" && c.validation_state === "Pending" && <><Button size="sm" variant="primary" onClick={() => validate(c, "Validated")} disabled={act.busy}><Check /> Validate</Button><Button size="sm" variant="danger" onClick={() => validate(c, "Rejected")} disabled={act.busy}><X /> Reject</Button></>}
        {user.role === "Employee" && <Button size="sm" variant="secondary" onClick={() => setForm({ renews: c })}>Register renewal</Button>}
      </span>
    ) },
  ];

  return (
    <>
      <PageHeader title={user.role === "Training" ? "Certification validation" : user.role === "Manager" ? "Team certifications" : "Certifications"}
        description="Only certifications validated by Training and relevant to the role create an obligation: At Risk in the 60 days before expiry (expiry day included), Non-Compliant after it. A renewal counts once Training validates it."
        actions={user.role === "Employee" && <Button variant="primary" onClick={() => setForm({})}><Plus /> Register a certification</Button>} />
      <Card className="overflow-hidden">
        {user.role === "Training" && <div className="px-5 py-4"><Segmented label="Certification filter" value={tab} onChange={setTab} options={[{ value: "pending", label: "Waiting for validation" }, { value: "all", label: "All" }]} /></div>}
        <ErrorState error={list.error} className="mx-5 my-3" />
        <DataTable columns={columns} data={list.data || []} loading={list.loading} rowKey={(c) => c.cert_id} caption="Certifications"
          empty={tab === "pending" ? "No certification is waiting for validation." : "No certifications yet."} />
      </Card>
      {form && <RegisterDialog renews={form.renews} onClose={() => setForm(null)} onDone={() => { list.reload(); refreshNotifications(); }} />}
    </>
  );
}

const schema = z.object({
  name: z.string().trim().min(2, "Name is required"),
  issuer: z.string().trim().min(2, "Issuer is required"),
  obtained: z.string().min(1, "Date obtained is required"),
  expiry: z.string().min(1, "Expiry date is required"),
  role_relevant: z.boolean(),
  evidence_ref: z.string().trim().min(2, "Give a reference: file name, link or ID"),
  cost_eur: z.coerce.number().min(0),
}).refine((v) => v.expiry > v.obtained, { message: "Expiry must be after the date obtained", path: ["expiry"] });
type Form = z.input<typeof schema>;

function RegisterDialog({ renews, onClose, onDone }: { renews?: Cert; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const f = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { name: renews?.name || "", issuer: renews?.issuer || "", obtained: "", expiry: "", role_relevant: true, evidence_ref: "", cost_eur: 0 } });
  const e = f.formState.errors;
  const submit = f.handleSubmit((v) => act.run(async () => {
    const r = await api<Cert>("/api/certifications", { body: { ...schema.parse(v), renews_cert_id: renews?.cert_id || null } });
    onDone(); onClose();
    return r;
  }, (r) => `${r.cert_id} registered and waiting for Training validation.${r.request_id ? ` Paid: request ${r.request_id} entered the approval workflow.` : ""}`));
  const field = (n: keyof Form, label: string, type = "text") => (
    <div className="space-y-1"><Label htmlFor={`f-${n}`}>{label}</Label><Input id={`f-${n}`} type={type} {...f.register(n)} aria-invalid={!!e[n]} /><FieldError>{e[n]?.message as string}</FieldError></div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader><DialogTitle>{renews ? `Register a renewal of ${renews.cert_id}` : "Register a certification"}</DialogTitle><DialogDescription>Training validates it before it counts for compliance. A paid certification also needs approval.</DialogDescription></DialogHeader>
          <DialogBody className="grid gap-3 sm:grid-cols-2">
            {field("name", "Name")}{field("issuer", "Issuer")}{field("obtained", "Obtained on", "date")}{field("expiry", "Expires on", "date")}
            {field("evidence_ref", "Evidence reference")}{field("cost_eur", "Cost (EUR)", "number")}
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><Switch checked={f.watch("role_relevant")} onCheckedChange={(v) => f.setValue("role_relevant", v)} aria-label="Relevant to my role" /> Relevant to my role</label>
          </DialogBody>
          <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={act.busy}>Register</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
