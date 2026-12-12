"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { Tooltip } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { fmtDate } from "@/lib/format";
import { navFor } from "./nav";
import { useShell } from "./AppShell";

function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#008A98" />
      <path d="M9 22V10m0 6 7-6m-4.2 3.6L19 22" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <circle cx="23" cy="10.5" r="2.6" fill="#16B8C5" stroke="#fff" strokeWidth="1.4" />
    </svg>
  );
}

export function Sidebar({ collapsed, onToggle, mobile }: { collapsed: boolean; onToggle: () => void; mobile?: boolean }) {
  const pathname = usePathname();
  const { user, meta } = useShell();
  const groups = navFor(user.role);

  return (
    <div className="flex h-full flex-col bg-navy text-white">
      <div className={cn("flex h-14 shrink-0 items-center gap-2.5 border-b border-white/10", collapsed ? "justify-center px-2" : "px-4")}>
        <Mark className="size-7 shrink-0" />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-semibold">KLX Learning Hub</div>
            <div className="truncate text-2xs text-white/60">Learning & compliance intelligence</div>
          </div>
        )}
        {mobile && (
          <button onClick={onToggle} className="ml-auto rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Close navigation">
            <X className="size-4" />
          </button>
        )}
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-3" aria-label="Sections">
        {groups.map((g) => (
          <div key={g.label} className="mb-3">
            {!collapsed ? (
              <div className="px-2.5 pb-1 pt-1 text-2xs font-medium text-white/50">{g.label}</div>
            ) : (
              <div className="mx-3 my-2 h-px bg-white/10" aria-hidden />
            )}
            <ul className="space-y-0.5">
              {g.items.map((i) => {
                const active = pathname === i.href || pathname.startsWith(i.href + "/");
                const Icon = i.icon;
                const link = (
                  <Link
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex h-9 items-center gap-3 rounded-[var(--radius-control)] text-sm transition-colors",
                      collapsed ? "justify-center px-0" : "px-2.5",
                      active ? "bg-white/10 font-medium text-white" : "text-white/75 hover:bg-white/[0.06] hover:text-white",
                    )}
                  >
                    {active && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-cyan" aria-hidden />}
                    <Icon className={cn("size-[18px] shrink-0", active ? "text-cyan" : "text-white/70 group-hover:text-white")} aria-hidden />
                    {collapsed ? <span className="sr-only">{i.label}</span> : <span className="truncate">{i.label}</span>}
                  </Link>
                );
                return <li key={i.href + i.label}>{collapsed ? <Tooltip content={i.label} side="right">{link}</Tooltip> : link}</li>;
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-white/10 p-2">
        {meta && (
          collapsed ? (
            <Tooltip content={`Data as of ${fmtDate(meta.reference_date)} (reference date)`} side="right">
              <div className="flex h-9 items-center justify-center text-white/70" tabIndex={0} aria-label={`Reference date ${fmtDate(meta.reference_date)}`}>
                <CalendarDays className="size-[18px]" />
              </div>
            </Tooltip>
          ) : (
            <div className="mb-1 rounded-[var(--radius-control)] bg-white/[0.06] px-3 py-2">
              <div className="flex items-center gap-1.5 text-2xs text-white/60">
                <CalendarDays className="size-3.5" aria-hidden /> Reference date
              </div>
              <div className="tnum text-sm font-medium">{fmtDate(meta.reference_date)}</div>
              <div className="text-2xs text-white/50">Every status is evaluated on this date</div>
            </div>
          )
        )}
        {!mobile && (
          <button
            onClick={onToggle}
            className={cn("flex h-9 w-full items-center gap-3 rounded-[var(--radius-control)] text-sm text-white/70 hover:bg-white/[0.06] hover:text-white", collapsed ? "justify-center" : "px-2.5")}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!collapsed}
          >
            {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <><PanelLeftClose className="size-[18px]" /> Collapse</>}
          </button>
        )}
      </div>
    </div>
  );
}
