"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Briefcase, ChevronDown, GraduationCap, Landmark, Users } from "lucide-react";
import { api, ApiError, safeNext, setSession } from "@/services/http";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/misc";
import { Notice } from "@/components/data/states";
import { cn } from "@/lib/utils";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { PasswordField } from "@/features/auth/PasswordField";
import { homeFor, ROLE_COPY } from "@/features/auth/lib";
import { resetUiForLogin } from "@/features/ui-mode/UiModeProvider";
import type { AuthConfig, LoginResult, Role, RoleChoice } from "@/types/api";

const ICON: Record<Role, typeof Users> = { Employee: GraduationCap, Manager: Users, Training: Briefcase, Finance: Landmark };

interface Demo { role: Role; email: string; name: string | null }

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const reason = params.get("reason");
  const next = params.get("next");

  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [demos, setDemos] = useState<Demo[]>([]);
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<{ text: string; tone: "crit" | "warn" } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [choice, setChoice] = useState<{ name: string; roles: RoleChoice[] } | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [forgot, setForgot] = useState(false);
  const [demoEmail, setDemoEmail] = useState("");
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<AuthConfig>("/api/auth/config").then((c) => {
      setConfig(c);
      if (c.demo_login) api<Demo[]>("/api/auth/demo-sessions").then(setDemos).catch(() => undefined);
    }).catch(() => setError({ text: "The server can't be reached right now. Try again in a moment.", tone: "warn" }));
  }, []);

  useEffect(() => {
    if (params.get("email")) passwordRef.current?.focus();
  }, [params]);

  function done(r: Extract<LoginResult, { user: unknown }>) {
    setSession({ user: r.user });
    resetUiForLogin();
    router.replace(safeNext(next, homeFor(r.user)));
  }

  function fail(e: unknown) {
    const err = e as ApiError;
    setError({ text: err.message, tone: err.status === 423 || err.status === 429 ? "warn" : "crit" });
  }

  async function submit(e?: React.FormEvent, chosen?: Role) {
    e?.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError({ text: !email.trim() ? "Enter your work email." : "Enter your password.", tone: "crit" });
      return;
    }
    setBusy("password");
    try {
      const r = await api<LoginResult>("/api/auth/login", { body: { email: email.trim(), password, remember, ...(chosen ? { role: chosen } : {}) } });
      if (r.status === "choose_role") {
        setChoice({ name: r.name, roles: r.roles });
        setRole(r.roles.find((x) => x.role === "Training")?.role ?? r.roles[0].role);
      } else done(r);
    } catch (err) {
      fail(err);
      if (chosen) setChoice(null);
    } finally {
      setBusy(null);
    }
  }

  async function demo(r: Role) {
    setError(null);
    setBusy(`demo-${r}`);
    try {
      done(await api<Extract<LoginResult, { user: unknown }>>("/api/auth/login", { body: { role: r, ...(demoEmail.trim() ? { email: demoEmail.trim() } : {}) } }));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <AuthLayout>
      {choice ? (
        <div>
          <button type="button" onClick={() => { setChoice(null); setPassword(""); }} className="mb-6 inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink">
            <ArrowLeft className="size-3.5" aria-hidden /> Use a different account
          </button>
          <h2 className="text-2xl font-semibold text-ink">Welcome back, {choice.name.split(" ")[0]}</h2>
          <p className="mt-1.5 text-sm text-ink-2">You have more than one role. Choose how you want to work now; you can switch later from your account menu.</p>
          {error && <Notice tone={error.tone} className="mt-5">{error.text}</Notice>}
          <div role="radiogroup" aria-label="Role for this session" className="mt-6 space-y-2.5">
            {choice.roles.map((c) => {
              const Icon = ICON[c.role];
              const on = role === c.role;
              return (
                <button key={c.role} type="button" role="radio" aria-checked={on} onClick={() => setRole(c.role)}
                  onDoubleClick={() => submit(undefined, c.role)}
                  className={cn("flex w-full items-start gap-3 rounded-[var(--radius-card)] border bg-surface p-4 text-left transition-colors",
                    on ? "border-teal-700 ring-2 ring-teal-700/20" : "border-line hover:border-line-strong")}>
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-[var(--radius-control)]", on ? "bg-teal-700 text-white" : "bg-teal-50 text-teal-800")}>
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">{ROLE_COPY[c.role].title}</span>
                      <span className="text-2xs text-ink-2">{c.scope}</span>
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-ink-2">{ROLE_COPY[c.role].sees}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <Button variant="primary" size="lg" className="mt-6 w-full" onClick={() => role && submit(undefined, role)} loading={busy === "password"} disabled={!role}>
            Continue as {role ? ROLE_COPY[role].title : "…"} <ArrowRight aria-hidden />
          </Button>
        </div>
      ) : (
        <div>
          <h2 className="text-2xl font-semibold text-ink">Sign in</h2>
          <p className="mt-1.5 text-sm text-ink-2">Use your work email and password.</p>

          {reason === "expired" && !error && <Notice className="mt-5">Your session ended. Sign in again to pick up where you left off.</Notice>}
          {reason === "signed-out" && !error && <Notice tone="ok" className="mt-5">You&apos;re signed out. Data kept in this browser for your account was removed.</Notice>}
          {error && <div role="alert"><Notice tone={error.tone} className="mt-5">{error.text}</Notice></div>}

          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">Work email</Label>
              <Input id="email" type="email" inputMode="email" autoComplete="username" autoFocus={!params.get("email")} className="h-10"
                value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" aria-invalid={error?.tone === "crit" && !email.trim()} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <button type="button" onClick={() => setForgot((f) => !f)} aria-expanded={forgot} className="text-2xs font-medium text-teal-700 hover:underline">
                  Forgot password?
                </button>
              </div>
              <PasswordField id="password" ref={passwordRef} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              {forgot && (
                <p className="rounded-[var(--radius-control)] bg-subtle px-3 py-2 text-2xs leading-relaxed text-ink-2">
                  Ask a Training administrator for a reset link (Access and approvers → Sign-in accounts). The link works once, for 48 hours.
                  For safety, too many wrong attempts pause sign-in for 15 minutes.
                </p>
              )}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-2">
              <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} aria-label="Keep me signed in for 7 days" />
              Keep me signed in for 7 days <span className="text-ink-3">(only on your own device)</span>
            </label>
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy === "password"} disabled={!!busy && busy !== "password"}>
              Sign in
            </Button>
          </form>

          {config?.demo_login && (
            <div className="mt-8">
              <div className="flex items-center gap-3 text-2xs font-medium uppercase tracking-wide text-ink-3">
                <span className="h-px flex-1 bg-line" /> or explore with demo data <span className="h-px flex-1 bg-line" />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {(["Employee", "Manager", "Training", "Finance"] as Role[]).map((r) => {
                  const Icon = ICON[r];
                  const d = demos.find((x) => x.role === r);
                  return (
                    <Button key={r} variant="secondary" className="h-auto justify-start gap-2.5 px-3 py-2.5 text-left" onClick={() => demo(r)}
                      loading={busy === `demo-${r}`} disabled={!!busy && busy !== `demo-${r}`}>
                      <Icon className="size-4 text-teal-700" aria-hidden />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-ink">{r}</span>
                        <span className="block truncate text-2xs font-normal text-ink-2">{d?.name ?? "Demo identity"}</span>
                      </span>
                    </Button>
                  );
                })}
              </div>
              <details className="group mt-3">
                <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-2xs font-medium text-ink-2 hover:text-ink">
                  Demo as someone else <ChevronDown className="size-3 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <Label htmlFor="demo-email" className="sr-only">Email for the demo session</Label>
                <Input id="demo-email" className="mt-2 h-8 text-xs" placeholder="someone@example.invalid, then pick a role" value={demoEmail} onChange={(e) => setDemoEmail(e.target.value)} />
              </details>
              <p className="mt-3 text-2xs text-ink-3">Demo sign-in is for development only and is turned off in production.</p>
            </div>
          )}
        </div>
      )}
    </AuthLayout>
  );
}
