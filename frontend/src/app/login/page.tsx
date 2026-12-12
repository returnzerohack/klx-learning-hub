"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Briefcase, ChevronDown, GraduationCap, Landmark, ShieldCheck, Users } from "lucide-react";
import { api, setSession } from "@/services/http";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ErrorState } from "@/components/data/states";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Role, SessionUser } from "@/types/api";

interface Demo {
  role: Role;
  email: string;
  name: string | null;
  note: string;
}

const ROLE_UI: Record<Role, { icon: typeof Users; title: string; sees: string }> = {
  Employee: { icon: GraduationCap, title: "Employee", sees: "Your obligations, deadlines, learning history, requests and certifications." },
  Manager: { icon: Users, title: "Manager", sees: "Your direct reports only: risks, deadlines, reminders and approvals at the Manager stage." },
  Training: { icon: Briefcase, title: "Training", sees: "The whole company: compliance, KPIs, IFCAM reconciliation, catalogue and configuration." },
  Finance: { icon: Landmark, title: "Finance", sees: "Paid training requests waiting for the Finance stage. No learning history." },
};

export default function LoginPage() {
  const router = useRouter();
  const [demos, setDemos] = useState<Demo[]>([]);
  const [meta, setMeta] = useState<{ reference_date: string; active_employees: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Role | null>(null);
  const [custom, setCustom] = useState<Partial<Record<Role, string>>>({});
  const [open, setOpen] = useState<Role | null>(null);

  useEffect(() => {
    api<Demo[]>("/api/auth/demo-sessions").then(setDemos).catch((e) => setError(e.message));
    api<{ reference_date: string; active_employees: number }>("/api/meta").then(setMeta).catch(() => null);
  }, []);

  async function start(role: Role) {
    setBusy(role);
    setError(null);
    try {
      const r = await api<{ token: string; user: SessionUser }>("/api/auth/login", { body: { role, email: custom[role] || undefined } });
      setSession(r);
      router.push(role === "Finance" ? "/requests" : "/dashboard");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <section className="relative flex flex-col justify-between overflow-hidden bg-navy px-8 py-10 text-white sm:px-12 lg:py-14">
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
            <rect width="32" height="32" rx="8" fill="#008A98" />
            <path d="M9 22V10m0 6 7-6m-4.2 3.6L19 22" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <circle cx="23" cy="10.5" r="2.6" fill="#16B8C5" stroke="#fff" strokeWidth="1.4" />
          </svg>
          <span className="text-sm font-semibold">KLX Learning Hub</span>
        </div>
        <div className="my-12 max-w-md">
          <h1 className="text-3xl font-semibold leading-tight sm:text-4xl">See who must complete what, by when, before a deadline is missed.</h1>
          <p className="mt-4 text-sm leading-relaxed text-white/75">
            IFCAM, LinkedIn Learning, Pluralsight and HR data in one place. Compliance is worked out from fixed rules, the IFCAM
            directory stays reconciled, and the assistant answers only from data your role may see.
          </p>
        </div>
        <dl className="grid max-w-md grid-cols-2 gap-6 border-t border-white/15 pt-6">
          <div>
            <dt className="text-2xs text-white/60">Reference date</dt>
            <dd className="tnum mt-1 text-lg font-semibold">{meta ? fmtDate(meta.reference_date) : "Loading"}</dd>
          </div>
          <div>
            <dt className="text-2xs text-white/60">Active employees</dt>
            <dd className="tnum mt-1 text-lg font-semibold">{meta ? meta.active_employees.toLocaleString("en-GB") : "Loading"}</dd>
          </div>
        </dl>
        <svg className="pointer-events-none absolute -right-24 -top-24 size-96 opacity-[0.07]" viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r="98" stroke="#16B8C5" strokeWidth="1" fill="none" />
          <circle cx="100" cy="100" r="70" stroke="#16B8C5" strokeWidth="1" fill="none" />
          <circle cx="100" cy="100" r="42" stroke="#16B8C5" strokeWidth="1" fill="none" />
        </svg>
      </section>

      <section className="flex items-center px-5 py-10 sm:px-10 lg:px-16">
        <div className="mx-auto w-full max-w-2xl">
          <h2 className="text-xl font-semibold text-ink">Sign in with a demo role</h2>
          <p className="mt-1 text-sm text-ink-2">
            Each session holds exactly one role. Permissions are never combined, and the API enforces them on every request, including the assistant.
          </p>
          <ErrorState error={error} className="mt-5" />
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {(demos.length ? demos : (["Employee", "Manager", "Training", "Finance"] as Role[]).map((r) => ({ role: r, email: "", name: null, note: "" }))).map((d) => {
              const ui = ROLE_UI[d.role];
              const Icon = ui.icon;
              return (
                <li key={d.role} className="flex flex-col rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:border-line-strong">
                  <div className="flex items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-control)] bg-teal-50 text-teal-800">
                      <Icon className="size-[18px]" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">{ui.title}</p>
                      <p className="truncate text-xs text-ink-2">{d.name ? `as ${d.name}` : "Loading identity"}</p>
                    </div>
                  </div>
                  <p className="mt-3 flex-1 text-xs leading-relaxed text-ink-2">{ui.sees}</p>
                  <button type="button" onClick={() => setOpen(open === d.role ? null : d.role)}
                    className="mt-3 inline-flex w-fit items-center gap-1 text-2xs font-medium text-ink-2 hover:text-ink" aria-expanded={open === d.role}>
                    Use another identity <ChevronDown className={cn("size-3 transition-transform", open === d.role && "rotate-180")} aria-hidden />
                  </button>
                  {open === d.role && (
                    <div className="mt-2 space-y-1">
                      <Label htmlFor={`email-${d.role}`} className="sr-only">Email for the {d.role} session</Label>
                      <Input id={`email-${d.role}`} placeholder={d.email} value={custom[d.role] || ""} onChange={(e) => setCustom({ ...custom, [d.role]: e.target.value })} className="h-8 text-xs" />
                    </div>
                  )}
                  <Button variant={d.role === "Training" ? "primary" : "secondary"} className="mt-3 w-full justify-between" onClick={() => start(d.role)} loading={busy === d.role} disabled={!!busy && busy !== d.role}>
                    Continue as {ui.title} <ArrowRight aria-hidden />
                  </Button>
                </li>
              );
            })}
          </ul>
          <p className="mt-6 flex items-start gap-2 text-2xs leading-relaxed text-ink-2">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-teal-700" aria-hidden />
            The data set is pseudonymized hackathon data. Emails end in example.invalid and course links are fictional navigation fixtures.
          </p>
        </div>
      </section>
    </main>
  );
}
