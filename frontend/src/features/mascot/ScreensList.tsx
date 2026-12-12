"use client";

import * as React from "react";
import { motion } from "motion/react";
import { Search } from "lucide-react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/api";
import { navFor } from "@/layouts/nav";
import { filterScreens } from "./screens";
import { MASCOT_COPY as M } from "@/features/assistant/copy";

/**
 * Every screen the role can open, grouped like the sidebar, with a filter box.
 * Enter opens the first match. Used by the companion's screens panel and the mini companion.
 */
export function ScreensList({ role, onGo, compact, autoFocus }: { role: Role; onGo: (href: string) => void; compact?: boolean; autoFocus?: boolean }) {
  const pathname = usePathname();
  const [q, setQ] = React.useState("");
  const id = React.useId();
  const groups = navFor(role).map((g) => ({ ...g, items: filterScreens(g.items, q) })).filter((g) => g.items.length);
  const first = groups[0]?.items[0];

  return (
    <div className="flex min-h-0 flex-col">
      <label htmlFor={id} className="sr-only">{M.screens.filter}</label>
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
        <input id={id} value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus} placeholder={M.screens.filter}
          onKeyDown={(e) => { if (e.key === "Enter" && first) { e.preventDefault(); onGo(first.href); } }}
          className="h-8 w-full rounded-xl border border-white bg-white/80 pl-8 pr-2 text-xs text-ink outline-none placeholder:text-ink-3 focus:border-teal-700/40 focus:ring-2 focus:ring-teal-700/10" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {groups.map((g, gi) => (
          <div key={g.label} className="mb-2">
            <p className="px-1 pb-1 text-2xs font-medium text-ink-3">{g.label}</p>
            <ul className={cn("grid gap-1", !compact && "sm:grid-cols-2")}>
              {g.items.map((it, i) => {
                const Icon = it.icon;
                const here = pathname === it.href || pathname.startsWith(it.href + "/");
                return (
                  <motion.li key={it.href + it.label} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 380, damping: 30, delay: 0.02 * (gi * 3 + i) }}>
                    <button type="button" onClick={() => onGo(it.href)} aria-current={here ? "page" : undefined}
                      className={cn("group flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white",
                        here && "bg-teal-50 ring-1 ring-teal-700/15")}>
                      <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg bg-white text-teal-700 shadow-[0_1px_3px_rgb(23_52_71/0.1)]", here && "bg-teal-700 text-white")}>
                        <Icon className="size-3.5" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-ink">{it.label}</span>
                        {!compact && it.description && <span className="block truncate text-2xs text-ink-3">{it.description}</span>}
                      </span>
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          </div>
        ))}
        {!groups.length && <p className="py-6 text-center text-2xs text-ink-2">{M.screens.none}</p>}
      </div>
    </div>
  );
}
