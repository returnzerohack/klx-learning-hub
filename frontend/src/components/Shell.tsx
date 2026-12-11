"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { createContext, useContext, useEffect, useState } from "react";
import { api, getSession, Role, SessionUser, setSession } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { cx } from "./ui";

export interface Meta {
  reference_date: string;
  interval_start: string;
  interval_end: string;
  active_employees: number;
  llm: { enabled: boolean; provider: string; model: string | null };
}

interface ShellCtx {
  user: SessionUser;
  meta: Meta | null;
  refreshMeta: () => void;
  refreshBadge: () => void;
}

const Ctx = createContext<ShellCtx | null>(null);
export const useShell = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useShell outside Shell");
  return c;
};

const NAV: Record<Role, { href: string; label: string }[]> = {
  Employee: [
    { href: "/overview", label: "My learning" },
    { href: "/catalogue", label: "Catalogue" },
    { href: "/requests", label: "My requests" },
    { href: "/certifications", label: "Certifications" },
    { href: "/paths", label: "Learning paths" },
    { href: "/assistant", label: "Assistant" },
    { href: "/notifications", label: "Notifications" },
    { href: "/audit", label: "My history" },
  ],
  Manager: [
    { href: "/overview", label: "My team" },
    { href: "/assignments", label: "Assign and recommend" },
    { href: "/requests", label: "Approvals" },
    { href: "/insights", label: "Team indicators" },
    { href: "/certifications", label: "Team certifications" },
    { href: "/paths", label: "Learning paths" },
    { href: "/assistant", label: "Assistant" },
    { href: "/notifications", label: "Notifications" },
    { href: "/audit", label: "History and exports" },
  ],
  Training: [
    { href: "/overview", label: "Company compliance" },
    { href: "/insights", label: "Executive indicators" },
    { href: "/people", label: "Employees" },
    { href: "/assignments", label: "Assignments" },
    { href: "/catalogue", label: "Catalogue" },
    { href: "/requests", label: "Approvals" },
    { href: "/certifications", label: "Certification validation" },
    { href: "/ifcam", label: "IFCAM directory" },
    { href: "/imports", label: "Imports and diagnostics" },
    { href: "/paths", label: "Learning paths" },
    { href: "/settings", label: "Rules and parameters" },
    { href: "/audit", label: "Audit trail and exports" },
    { href: "/assistant", label: "Assistant" },
    { href: "/notifications", label: "Notifications" },
  ],
  Finance: [
    { href: "/requests", label: "Paid approvals" },
    { href: "/assistant", label: "Assistant" },
    { href: "/notifications", label: "Notifications" },
  ],
};

export function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [unread, setUnread] = useState(0);
  const [tick, setTick] = useState(0);
  const [badgeTick, setBadgeTick] = useState(0);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const s = getSession();
    if (!s) router.replace("/login");
    else setUser(s.user);
  }, [router]);
  useEffect(() => {
    api<Meta>("/api/meta").then(setMeta).catch(() => null);
  }, [tick]);
  useEffect(() => {
    if (!user) return;
    api<{ unread: number }>("/api/notifications?unread=true&limit=1").then((r) => setUnread(r.unread)).catch(() => null);
  }, [user, path, badgeTick]);
  useEffect(() => {
    setMenu(false);
  }, [path]);

  if (!user) return null;
  const nav = NAV[user.role];
  const signOut = () => {
    setSession(null);
    router.replace("/login");
  };

  return (
    <Ctx.Provider value={{ user, meta, refreshMeta: () => setTick((t) => t + 1), refreshBadge: () => setBadgeTick((t) => t + 1) }}>
      <div className="min-h-screen lg:grid lg:grid-cols-[15rem_1fr] lg:bg-[linear-gradient(to_right,var(--color-ink)_15rem,transparent_15rem)]">
        <aside className={cx("bg-ink text-white lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-y-auto", menu ? "block" : "hidden")}>
          <div className="px-5 pb-4 pt-5">
            <div className="text-lg font-semibold leading-tight">KLX Learning Hub</div>
            <div className="text-xs text-white/60">{user.role} session</div>
          </div>
          <nav aria-label="Main" className="flex flex-col gap-0.5 px-3 pb-6">
            {nav.map((n) => {
              const active = path === n.href || (n.href !== "/overview" && path.startsWith(n.href));
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={cx(
                    "flex items-center justify-between rounded-[6px] px-3 py-2 text-sm",
                    active ? "bg-white/12 font-semibold text-white" : "text-white/75 hover:bg-white/8 hover:text-white",
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  {n.label}
                  {n.href === "/notifications" && unread > 0 && (
                    <span className="tnum rounded-full bg-warn px-1.5 text-xs font-semibold text-ink">{unread}</span>
                  )}
                </Link>
              );
            })}
          </nav>
        </aside>
        <div className="min-w-0">
          <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-paper/95 px-6 py-3 backdrop-blur">
            <div className="flex items-center gap-3">
              <button className="rounded-[6px] border border-rule-strong px-2 py-1 text-sm lg:hidden" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
                Menu
              </button>
              {meta && (
                <div className="flex items-baseline gap-2" title="Every status, rate and AI answer is calculated as of this reference date">
                  <span className="text-xs text-muted">As of</span>
                  <span className="tnum rounded-[4px] border-2 border-ink px-2 py-0.5 text-sm font-semibold">{fmtDate(meta.reference_date)}</span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 text-sm">
              <span className="hidden sm:inline">
                <span className="font-semibold">{user.name}</span> <span className="text-muted">({user.role})</span>
              </span>
              <button onClick={signOut} className="rounded-[6px] border border-rule-strong px-2.5 py-1 text-xs hover:bg-teal-soft">
                Switch session
              </button>
            </div>
          </header>
          <main className="mx-auto max-w-7xl px-6 py-6">{children}</main>
        </div>
      </div>
    </Ctx.Provider>
  );
}
