"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, Role, setSession, SessionUser } from "@/lib/api";
import { Button, Input, Notice } from "@/components/ui";
import { fmtDate } from "@/lib/format";

interface Demo {
  role: Role;
  email: string;
  name: string | null;
  note: string;
}

export default function LoginPage() {
  const router = useRouter();
  const [demos, setDemos] = useState<Demo[]>([]);
  const [meta, setMeta] = useState<{ reference_date: string; active_employees: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [custom, setCustom] = useState<Record<string, string>>({});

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
      router.push("/overview");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-14 lg:grid-cols-[1fr_1.15fr]">
        <div className="flex flex-col justify-between gap-10">
          <div>
            <p className="text-sm font-semibold text-teal-dark">KLX Learning Hub</p>
            <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight">
              Who must complete what, by when, and what to do about it.
            </h1>
            <p className="mt-4 max-w-md text-muted">
              Training obligations from IFCAM, LinkedIn Learning and Pluralsight in one place, with compliance worked out from fixed
              rules, the IFCAM directory kept up to date, and an assistant that only answers from data you are allowed to see.
            </p>
          </div>
          {meta && (
            <div className="border-l-4 border-ink pl-4">
              <div className="text-sm text-muted">Results are calculated as of</div>
              <div className="tnum text-2xl font-semibold">{fmtDate(meta.reference_date)}</div>
              <div className="tnum text-sm text-muted">{meta.active_employees.toLocaleString("en-GB")} active employees in scope</div>
            </div>
          )}
        </div>

        <div>
          <h2 className="text-lg font-semibold">Choose a demo session</h2>
          <p className="mb-4 text-sm text-muted">Each session holds exactly one role. Permissions are never combined.</p>
          {error && <div className="mb-4"><Notice kind="error">{error === "Failed to fetch" ? "The API is not reachable. Start the backend on port 8000." : error}</Notice></div>}
          <ul className="divide-y divide-rule overflow-hidden rounded-[10px] border border-rule bg-surface">
            {demos.map((d) => (
              <li key={d.role} className="grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <div className="font-semibold">{d.role}</div>
                  <div className="text-sm">{d.name}</div>
                  <div className="text-xs text-muted">{d.note}</div>
                  {(d.role === "Employee" || d.role === "Manager") && (
                    <Input
                      className="mt-2 w-full max-w-sm text-xs"
                      placeholder={`Other ${d.role.toLowerCase()} email (optional)`}
                      value={custom[d.role] || ""}
                      onChange={(e) => setCustom({ ...custom, [d.role]: e.target.value })}
                    />
                  )}
                </div>
                <Button variant="primary" disabled={!!busy} onClick={() => start(d.role)}>
                  {busy === d.role ? "Opening…" : `Open as ${d.role}`}
                </Button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">Demo sessions use fictional, pseudonymized people from the hackathon dataset. They are not credentials.</p>
        </div>
      </div>
    </main>
  );
}
