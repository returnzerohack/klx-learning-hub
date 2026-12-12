"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CircleCheck, LinkIcon } from "lucide-react";
import { api } from "@/services/http";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { LoadingBlock, Notice } from "@/components/data/states";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { PasswordField } from "@/features/auth/PasswordField";
import { PasswordRules } from "@/features/auth/PasswordRules";
import { passwordChecks } from "@/features/auth/lib";
import { fmtDateTime } from "@/lib/format";

interface Info { email: string; name: string; expires_at: string; existing: boolean; password_min: number }

export default function SetupPasswordPage() {
  return (
    <Suspense>
      <Setup />
    </Suspense>
  );
}

function Setup() {
  const token = useSearchParams().get("token") ?? "";
  const [info, setInfo] = useState<Info | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) {
      setInvalid("This page needs the link your Training administrator sent you.");
      return;
    }
    api<Info>(`/api/auth/setup/${encodeURIComponent(token)}`).then(setInfo).catch((e) => setInvalid((e as Error).message));
  }, [token]);

  const ok = info && passwordChecks(pw, info.email, info.password_min).every((c) => c.ok) && pw === again;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!info) return;
    if (pw !== again) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/setup", { body: { token, password: pw } });
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      {invalid ? (
        <div>
          <span className="grid size-10 place-items-center rounded-full bg-warn-50 text-warn-700"><LinkIcon className="size-5" aria-hidden /></span>
          <h2 className="mt-4 text-2xl font-semibold text-ink">This link can&apos;t be used</h2>
          <p className="mt-2 text-sm text-ink-2">{invalid}</p>
          <p className="mt-2 text-sm text-ink-2">Setup links work once and expire after 48 hours. Ask a Training administrator to send a new one.</p>
          <Button asChild variant="secondary" className="mt-6"><Link href="/login">Back to sign in</Link></Button>
        </div>
      ) : done && info ? (
        <div>
          <span className="grid size-10 place-items-center rounded-full bg-ok-50 text-ok-700"><CircleCheck className="size-5" aria-hidden /></span>
          <h2 className="mt-4 text-2xl font-semibold text-ink">Password saved</h2>
          <p className="mt-2 text-sm text-ink-2">
            You can now sign in as {info.email}.{info.existing ? " Any other sessions for this account were signed out." : ""}
          </p>
          <Button asChild variant="primary" size="lg" className="mt-6 w-full">
            <Link href={`/login?email=${encodeURIComponent(info.email)}`}>Continue to sign in <ArrowRight aria-hidden /></Link>
          </Button>
        </div>
      ) : !info ? (
        <LoadingBlock rows={4} label="Checking your link" />
      ) : (
        <div>
          <h2 className="text-2xl font-semibold text-ink">{info.existing ? "Reset your password" : "Create your password"}</h2>
          <p className="mt-1.5 text-sm text-ink-2">
            Hi {info.name.split(" ")[0]}, choose a password for <span className="font-medium text-ink">{info.email}</span>. This link is valid until {fmtDateTime(info.expires_at)}.
          </p>
          {error && <div role="alert"><Notice tone="crit" className="mt-5">{error}</Notice></div>}
          <form onSubmit={submit} className="mt-6 space-y-4">
            <input type="email" autoComplete="username" value={info.email} readOnly hidden />
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New password</Label>
              <PasswordField id="new-password" autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} aria-describedby="pw-rules" />
            </div>
            <PasswordRules id="pw-rules" password={pw} email={info.email} min={info.password_min} />
            <div className="space-y-1.5">
              <Label htmlFor="again">Repeat the password</Label>
              <PasswordField id="again" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} aria-invalid={!!again && again !== pw} />
              {again && again !== pw && <p className="text-2xs font-medium text-crit-700">Doesn&apos;t match yet.</p>}
            </div>
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={!ok}>Save password</Button>
          </form>
        </div>
      )}
    </AuthLayout>
  );
}
