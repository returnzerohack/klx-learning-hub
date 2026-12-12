"use client";

import * as React from "react";
import { Pencil } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { PageHeader } from "@/layouts/PageHeader";
import { ROLE_INFO } from "@/layouts/nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label } from "@/components/ui/input";
import { ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import type { Role } from "@/types/api";
import { AccountsCard } from "@/features/auth/AccountsCard";

const CAN: Record<Role, string[]> = {
  Employee: ["Own profile, obligations and history", "Catalogue, voluntary enrolment and requests", "Register certifications", "Assistant questions about own data"],
  Manager: ["Direct reports only (non-reports are denied)", "Assignments, recommendations and reminders", "Manager-stage approvals", "Team dashboards and the assistant"],
  Training: ["Whole company, all business units", "Catalogue, validation, configuration and IFCAM", "Training-stage approvals and approver identities", "Imports, audit and exports"],
  Finance: ["Paid requests at the Finance stage", "No learning history or compliance data", "Own audit events"],
};

export default function AccessPage() {
  const ap = useApi<{ Training: string[]; Finance: string[]; Manager: string }>("/api/approvers");
  const [edit, setEdit] = React.useState<{ role: "Training" | "Finance"; emails: string } | null>(null);
  const act = useAction();
  const save = () => edit && act.run(async () => { const r = await api("/api/approvers", { method: "PUT", body: { role: edit.role, emails: edit.emails.split(/[\s,;]+/).filter(Boolean) } }); setEdit(null); ap.reload(); return r; }, "Approver identities saved and audited.");
  return (
    <>
      <PageHeader title="Access and approvers" description="The four FD roles and what each can see, plus the identities that decide at the Training and Finance stages. A session holds one role; permissions never combine." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {(Object.keys(CAN) as Role[]).map((r) => (
          <Card key={r} className="p-4">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{r}</h2><Badge tone={ROLE_INFO[r].tone}>{ROLE_INFO[r].scope}</Badge></div>
            <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-ink-2">{CAN[r].map((c) => <li key={c}>{c}</li>)}</ul>
          </Card>
        ))}
      </div>
      <MethodNote className="mt-3">Enforced by the API on every request, including the assistant's tools; hiding a link is never the control.</MethodNote>
      <Card className="mt-6">
        <CardHeader><CardTitle>Approver identities</CardTitle><span className="text-2xs text-ink-2">Only Training can change these</span></CardHeader>
        <CardContent>
          <ErrorState error={ap.error} />
          {!ap.data ? <LoadingBlock rows={3} /> : (
            <div className="grid gap-4 md:grid-cols-3">
              <div><p className="text-xs font-medium">Manager stage</p><p className="mt-1 text-xs text-ink-2">{ap.data.Manager}</p></div>
              {(["Training", "Finance"] as const).map((role) => (
                <div key={role}>
                  <p className="text-xs font-medium">{role} stage</p>
                  {edit?.role === role ? (
                    <div className="mt-1 space-y-2">
                      <Label htmlFor={`ap-${role}`} className="sr-only">{role} approver emails</Label>
                      <Input id={`ap-${role}`} value={edit.emails} onChange={(e) => setEdit({ role, emails: e.target.value })} />
                      <div className="flex gap-2"><Button size="sm" variant="primary" onClick={save} loading={act.busy}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></div>
                    </div>
                  ) : (
                    <div className="mt-1 flex items-start gap-2">
                      <p className="min-w-0 flex-1 break-all text-xs text-ink-2">{ap.data![role].join(", ")}</p>
                      <Button size="sm" variant="ghost" onClick={() => setEdit({ role, emails: ap.data![role].join(", ") })}><Pencil /> Change</Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <AccountsCard />
    </>
  );
}
