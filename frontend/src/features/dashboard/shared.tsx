"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ChevronDown, CircleAlert, Clock, Info, CircleCheck, Search, Sparkles, Wrench } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingBlock, ErrorState } from "@/components/data/states";
import { Sparkline } from "@/components/charts/trend-chart";
import { cn } from "@/lib/utils";
import { fmtDate } from "@/lib/format";
import type { Highlight } from "@/types/api";
import { ASSISTANT_COPY, assistantHref } from "@/features/assistant/copy";

export interface KpiCell {
  label: string;
  value: React.ReactNode;
  delta?: React.ReactNode;
  sub?: React.ReactNode;
  spark?: { values: (number | null)[]; projectedFrom?: number; label: string };
  viz?: React.ReactNode;
  status?: { tone: "ok" | "warn" | "crit" | "neutral"; text: string };
  href?: string;
}

const STATUS_TONE = {
  ok: { icon: CircleCheck, cls: "text-ok-700" },
  warn: { icon: Clock, cls: "text-warn-700" },
  crit: { icon: CircleAlert, cls: "text-crit-700" },
  neutral: { icon: Info, cls: "text-ink-2" },
};

/** One panel with four KPI cells separated by rules, instead of four floating cards. */
export function KpiStrip({ cells, loading, cols = 4 }: { cells: KpiCell[]; loading?: boolean; cols?: 4 | 5 }) {
  return (
    <Card className={cn("grid overflow-hidden sm:grid-cols-2", cols === 5 ? "xl:grid-cols-5" : "xl:grid-cols-4")}>
      {cells.map((c, i) => {
        const st = c.status ? STATUS_TONE[c.status.tone] : null;
        const StIcon = st?.icon;
        const body = (
          <div className="flex h-full flex-col gap-2 p-5">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-xs font-medium text-ink-2">{c.label}</h3>
              {c.delta}
            </div>
            {loading ? <LoadingBlock rows={2} /> : (
              <>
                <div className="flex items-end justify-between gap-3">
                  <div className="tnum text-3xl font-semibold tracking-tight text-ink">{c.value}</div>
                  {c.spark && <Sparkline values={c.spark.values} projectedFrom={c.spark.projectedFrom} label={c.spark.label} width={104} height={34} />}
                  {c.viz}
                </div>
                {c.sub && <div className="text-2xs leading-relaxed text-ink-2">{c.sub}</div>}
                {c.status && StIcon && (
                  <div className={cn("mt-auto inline-flex items-center gap-1 pt-1 text-2xs font-medium", st.cls)}>
                    <StIcon className="size-3.5" aria-hidden /> {c.status.text}
                  </div>
                )}
              </>
            )}
          </div>
        );
        return (
          <div key={c.label} className={cn("min-w-0 border-line", i > 0 && "border-t sm:border-t-0", i % 2 === 1 && "sm:border-l", i >= 2 && "sm:border-t xl:border-t-0", i > 0 && "xl:border-l")}>
            {c.href ? <Link href={c.href} className="block h-full transition-colors hover:bg-subtle/60">{body}</Link> : body}
          </div>
        );
      })}
    </Card>
  );
}

export function trendStatus(delta: number | null | undefined, goodUp = true): KpiCell["status"] {
  if (delta === null || delta === undefined) return { tone: "neutral", text: "No comparison available" };
  if (Math.abs(delta) < 0.05) return { tone: "neutral", text: "Unchanged over 30 days" };
  const better = goodUp ? delta > 0 : delta < 0;
  return better ? { tone: "ok", text: "Improving over 30 days" } : { tone: "crit", text: "Worsening over 30 days" };
}

const TONE = {
  critical: { icon: CircleAlert, cls: "text-crit-700", bar: "bg-crit" },
  warning: { icon: Clock, cls: "text-warn-700", bar: "bg-warn" },
  info: { icon: Info, cls: "text-info", bar: "bg-info" },
  ok: { icon: CircleCheck, cls: "text-ok-700", bar: "bg-ok" },
};

/** The AI insight panel: deterministic highlights, each with its evidence and two actions. */
export function InsightPanel({ highlights, mode, loading, error, referenceDate, sources, className, title = "Executive insights" }: {
  highlights?: Highlight[];
  mode?: string;
  loading?: boolean;
  error?: string | null;
  referenceDate?: string;
  sources?: { key: string; file: string | null }[];
  className?: string;
  title?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState<string | null>(null);
  return (
    <Card className={cn("flex flex-col overflow-hidden border-teal-100", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-teal-100 bg-teal-50/70 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-md bg-navy text-cyan"><Sparkles className="size-4" aria-hidden /></span>
          <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
        </div>
        {mode && <Badge tone={mode === "llm" ? "teal" : "outline"}>{mode === "llm" ? "LLM, numbers verified" : "From the data"}</Badge>}
      </div>
      <div className="flex-1 px-5 py-4">
        <ErrorState error={error} />
        {loading && !highlights ? <LoadingBlock rows={6} /> : (
          <ol className="space-y-3">
            {(highlights || []).map((h) => {
              const t = TONE[h.tone] || TONE.info;
              const Icon = t.icon;
              const isOpen = open === h.id;
              return (
                <li key={h.id} className="relative pl-6">
                  <Icon className={cn("absolute left-0 top-0.5 size-4", t.cls)} aria-hidden />
                  <p className="text-sm leading-snug text-ink">{h.text}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => setOpen(isOpen ? null : h.id)} aria-expanded={isOpen}
                      className="inline-flex items-center gap-0.5 rounded px-1 text-2xs font-medium text-ink-2 hover:text-ink">
                      Evidence <ChevronDown className={cn("size-3 transition-transform", isOpen && "rotate-180")} aria-hidden />
                    </button>
                    <Button size="sm" variant="ghost" className="h-6 px-2 text-2xs" onClick={() => router.push(assistantHref(h.prompt))}>
                      <Search className="!size-3" /> Investigate
                    </Button>
                    {h.href.startsWith("/compliance") && (
                      <Button size="sm" variant="ghost" className="h-6 px-2 text-2xs" onClick={() => router.push(h.href)}>
                        <Wrench className="!size-3" /> Remediation plan
                      </Button>
                    )}
                  </div>
                  {isOpen && (
                    <ul className="mt-1.5 space-y-0.5 rounded-md bg-subtle px-2.5 py-2 text-2xs text-ink-2">
                      {h.evidence.filter(Boolean).map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  )}
                </li>
              );
            })}
            {highlights && !highlights.length && <li className="text-xs text-ink-2">No insight for this scope.</li>}
          </ol>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-2.5 text-2xs text-ink-2">
        <span>{referenceDate ? `As of ${fmtDate(referenceDate)}` : ""}{sources?.length ? `, from ${sources.length} source files` : ""}</span>
        <Link href={assistantHref()} className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline">{ASSISTANT_COPY.openLink} <ArrowRight className="size-3" /></Link>
      </div>
    </Card>
  );
}

export function ChartCard({ title, description, actions, children, footer, className }: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("flex flex-col", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-semibold leading-6">{title}</h2>
          {description && <p className="text-xs text-ink-2">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="flex-1 px-5 pb-4 pt-3">{children}</div>
      {footer && <div className="border-t border-line px-5 py-2.5">{footer}</div>}
    </Card>
  );
}
