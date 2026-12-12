"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, Monitor, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/services/http";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/layouts/PageHeader";
import { useShell } from "@/layouts/AppShell";
import { ROLE_INFO } from "@/layouts/nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/input";
import { ErrorState, LoadingBlock, Notice } from "@/components/data/states";
import { PasswordField } from "@/features/auth/PasswordField";
import { PasswordRules } from "@/features/auth/PasswordRules";
import { clearLocalUserData, describeDevice, passwordChecks } from "@/features/auth/lib";
import { fmtDateTime } from "@/lib/format";
import type { AuthSessionInfo } from "@/types/api";

export default function AccountPage() {
  const { user } = useShell();
  const router = useRouter();
  const sessions = useApi<AuthSessionInfo[]>("/api/auth/sessions");
  const [busy, setBusy] = React.useState<string | null>(null);

  async function end(s: AuthSessionInfo) {
    setBusy(s.id);
    try {
      await api(`/api/auth/sessions/${s.id}`, { method: "DELETE" });
      if (s.current) {
        clearLocalUserData();
        router.replace("/login?reason=signed-out");
        return;
      }
      toast.success("Session ended.");
      sessions.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function endOthers() {
    setBusy("others");
    try {
      const r = await api<{ revoked: number }>("/api/auth/logout-others", { method: "POST" });
      toast.success(r.revoked ? `Signed out of ${r.revoked} other session${r.revoked > 1 ? "s" : ""}.` : "No other sessions were open.");
      sessions.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const others = (sessions.data ?? []).filter((s) => !s.current).length;

  return (
    <>
      <PageHeader title="Account and security" description="Your sign-in, password and the devices where you're signed in." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-teal-700" aria-hidden /> This session</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
                <dt className="text-ink-2">Name</dt><dd className="font-medium text-ink">{user.name}</dd>
                <dt className="text-ink-2">Email</dt><dd className="truncate text-ink">{user.email}</dd>
                <dt className="text-ink-2">Role</dt><dd><Badge tone={ROLE_INFO[user.role].tone}>{ROLE_INFO[user.role].label}</Badge> <span className="text-xs text-ink-2">{ROLE_INFO[user.role].scope}</span></dd>
                {user.roles && user.roles.length > 1 && (<><dt className="text-ink-2">Other roles</dt><dd className="text-xs text-ink-2">{user.roles.filter((r) => r !== user.role).join(", ")} (switch from the account menu)</dd></>)}
                {user.expires_at && (<><dt className="text-ink-2">Expires</dt><dd className="text-xs text-ink-2">{fmtDateTime(user.expires_at)}, or sooner after inactivity</dd></>)}
              </dl>
              {user.demo && <Notice tone="warn" className="mt-4">This is a demo session without a password. It is only available in development.</Notice>}
            </CardContent>
          </Card>
          <ChangePassword />
        </div>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2"><Monitor className="size-4 text-teal-700" aria-hidden /> Where you&apos;re signed in</CardTitle>
            <Button size="sm" variant="secondary" onClick={endOthers} loading={busy === "others"} disabled={!others}>
              <LogOut /> Sign out other sessions
            </Button>
          </CardHeader>
          <CardContent>
            {sessions.error && <ErrorState error={sessions.error} onRetry={sessions.reload} />}
            {sessions.loading && !sessions.data && <LoadingBlock rows={3} />}
            <ul className="divide-y divide-line">
              {(sessions.data ?? []).map((s) => (
                <li key={s.id} className="flex items-center gap-3 py-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-control)] bg-subtle text-ink-2"><Monitor className="size-4" aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                      {describeDevice(s.user_agent, s.client)}
                      <Badge tone={ROLE_INFO[s.role].tone}>{s.role}</Badge>
                      {s.current && <Badge tone="teal">This device</Badge>}
                    </p>
                    <p className="mt-0.5 text-2xs text-ink-2">
                      Last active {fmtDateTime(s.last_seen_at)} · signed in {fmtDateTime(s.created_at)}{s.ip ? ` · ${s.ip}` : ""}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => end(s)} loading={busy === s.id}>{s.current ? "Sign out" : "End"}</Button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-2xs text-ink-3">Don&apos;t recognise a session? End it, then change your password.</p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function ChangePassword() {
  const { user } = useShell();
  const [current, setCurrent] = React.useState("");
  const [pw, setPw] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  if (!user.has_password) {
    return (
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-4 text-teal-700" aria-hidden /> Password</CardTitle></CardHeader>
        <CardContent><p className="text-sm text-ink-2">This account has no password yet. A Training administrator can send you a setup link.</p></CardContent>
      </Card>
    );
  }

  const ok = current && passwordChecks(pw, user.email).every((c) => c.ok) && pw === again;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ sessions_revoked: number }>("/api/auth/password", { body: { current_password: current, new_password: pw } });
      toast.success(r.sessions_revoked ? `Password changed. ${r.sessions_revoked} other session(s) were signed out.` : "Password changed.");
      setCurrent(""); setPw(""); setAgain("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-4 text-teal-700" aria-hidden /> Change password</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-3">
          <input type="email" autoComplete="username" value={user.email} readOnly hidden />
          {error && <div role="alert"><Notice tone="crit">{error}</Notice></div>}
          <div className="space-y-1.5">
            <Label htmlFor="cur">Current password</Label>
            <PasswordField id="cur" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np">New password</Label>
            <PasswordField id="np" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} aria-describedby="np-rules" />
          </div>
          {pw && <PasswordRules id="np-rules" password={pw} email={user.email} />}
          <div className="space-y-1.5">
            <Label htmlFor="np2">Repeat the new password</Label>
            <PasswordField id="np2" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} aria-invalid={!!again && again !== pw} />
          </div>
          <p className="text-2xs text-ink-2">Your other sessions are signed out when the password changes.</p>
          <Button type="submit" variant="primary" loading={busy} disabled={!ok}>Change password</Button>
        </form>
      </CardContent>
    </Card>
  );
}
