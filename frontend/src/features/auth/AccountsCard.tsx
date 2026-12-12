"use client";

import * as React from "react";
import { Copy, KeyRound, Lock } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label } from "@/components/ui/input";
import { ErrorState } from "@/components/data/states";
import { fmtDateTime } from "@/lib/format";

interface Account { email: string; created_at: string; last_login_at: string | null; locked: boolean; disabled: boolean }
interface Link { email: string; name: string; roles: string[]; expires_at: string; url: string }

/** Training administrators create one-time password links and can disable or unlock accounts. */
export function AccountsCard() {
  const list = useApi<Account[]>("/api/auth/accounts");
  const act = useAction();
  const [email, setEmail] = React.useState("");
  const [link, setLink] = React.useState<Link | null>(null);

  const create = (target = email) => act.run(async () => {
    const r = await api<Link>("/api/auth/setup-links", { body: { email: target.trim() } });
    setLink(r);
    setEmail("");
    return r;
  }, (r) => `Link created for ${r.name}.`);
  const toggle = (a: Account) => act.run(async () => {
    await api(`/api/auth/accounts/${encodeURIComponent(a.email)}/${a.disabled || a.locked ? "enable" : "disable"}`, { method: "POST" });
    list.reload();
  }, a.disabled || a.locked ? "Account enabled." : "Account disabled and its sessions ended.");

  return (
    <Card className="mt-4">
      <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-4 text-teal-700" aria-hidden /> Sign-in accounts</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-ink-2">
          Create a one-time link so a person can set or reset their password (valid 48 hours). Roles still come from the HR and approver data.
          Send the link through a channel you trust; anyone holding it can set the password.
        </p>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (email.trim()) create(); }}>
          <div className="min-w-64 flex-1 space-y-1">
            <Label htmlFor="setup-email">Work email</Label>
            <Input id="setup-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
          </div>
          <Button type="submit" variant="primary" loading={act.busy} disabled={!email.trim()}>Create setup link</Button>
        </form>
        {link && (
          <div className="rounded-[var(--radius-control)] border border-teal-700/25 bg-teal-50 p-3 text-xs">
            <p className="text-ink">For <strong>{link.name}</strong> ({link.roles.join(", ")}), valid until {fmtDateTime(link.expires_at)}. It is shown only now.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-surface px-2 py-1">{link.url}</code>
              <Button size="sm" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(link.url); toast.success("Link copied"); }}><Copy /> Copy</Button>
            </div>
          </div>
        )}
        <ErrorState error={list.error} onRetry={list.reload} />
        {!!list.data?.length && (
          <ul className="divide-y divide-line rounded-[var(--radius-control)] border border-line">
            {list.data.map((a) => (
              <li key={a.email} className="flex flex-wrap items-center gap-3 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{a.email}</span>
                {a.disabled && <Badge tone="neutral">Disabled</Badge>}
                {a.locked && <Badge tone="info"><Lock className="size-3" aria-hidden /> Locked</Badge>}
                <span className="text-ink-2">{a.last_login_at ? `last sign-in ${fmtDateTime(a.last_login_at)}` : "never signed in"}</span>
                <Button size="sm" variant="ghost" onClick={() => create(a.email)} disabled={act.busy}>Reset link</Button>
                <Button size="sm" variant="ghost" onClick={() => toggle(a)} disabled={act.busy}>{a.disabled || a.locked ? "Enable" : "Disable"}</Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
