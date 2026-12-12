"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { STATUS_META } from "@/components/data/status";
import { cn } from "@/lib/utils";
import { fmtMonth } from "@/lib/format";
import type { RateBlock } from "@/types/api";

export interface BarRow {
  key: string;
  label: string;
  rate: RateBlock;
  sub?: string;
}

/** Horizontal bars for a rate per category. Zero-based; the scale ends at the next 10% above the maximum. */
export function BarListChart({ rows, selected, onSelect, unit = "%" }: { rows: BarRow[]; selected?: string | null; onSelect?: (key: string) => void; unit?: string }) {
  const max = Math.max(0, ...rows.map((r) => r.rate.rate ?? 0));
  const top = Math.max(10, Math.ceil(max / 10) * 10);
  return (
    <div>
      <ul className="space-y-1">
        {rows.map((r) => {
          const pct = r.rate.rate === null ? 0 : (r.rate.rate / top) * 100;
          const isSel = selected === r.key;
          const content = (
            <>
              <span className="w-28 shrink-0 truncate text-left text-xs text-ink sm:w-36" title={r.label}>{r.label}</span>
              <span className="relative h-5 flex-1 overflow-hidden rounded-[4px] bg-subtle">
                <span
                  className={cn("absolute inset-y-0 left-0 rounded-r-[4px] transition-[width] duration-500", isSel ? "bg-teal-800" : "bg-teal")}
                  style={{ width: `${Math.max(pct, r.rate.rate ? 0.8 : 0)}%` }}
                />
              </span>
              <span className="tnum w-16 shrink-0 text-right text-xs font-medium text-ink">{r.rate.display}</span>
              {r.sub && <span className="tnum hidden w-24 shrink-0 text-right text-2xs text-ink-2 sm:inline">{r.sub}</span>}
            </>
          );
          return (
            <li key={r.key}>
              {onSelect ? (
                <button type="button" onClick={() => onSelect(r.key)} aria-pressed={isSel}
                  className={cn("flex w-full items-center gap-3 rounded-md px-1.5 py-1 hover:bg-subtle", isSel && "bg-teal-50")}
                  aria-label={`${r.label}: ${r.rate.display} (${r.rate.numerator} of ${r.rate.denominator})${r.sub ? `, ${r.sub}` : ""}`}>
                  {content}
                </button>
              ) : (
                <div className="flex items-center gap-3 px-1.5 py-1">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-1 flex justify-between pl-[8.5rem] pr-[5.5rem] text-2xs text-ink-3 sm:pl-[10.5rem] sm:pr-[11.75rem]" aria-hidden>
        <span>0{unit}</span>
        <span>{top}{unit}</span>
      </div>
    </div>
  );
}

/** 100% bar split by status, with a legend that carries icon, label, count and share. */
export function SegmentedBar({ counts, order, label, total: totalProp }: { counts: Record<string, number>; order: string[]; label: string; total?: number }) {
  const total = totalProp ?? order.reduce((s, k) => s + (counts[k] || 0), 0);
  const parts = order.filter((k) => (counts[k] || 0) > 0);
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-subtle" role="img"
        aria-label={`${label}: ${order.map((k) => `${k} ${counts[k] || 0}`).join(", ")}`}>
        {parts.map((k) => (
          <span key={k} style={{ width: `${((counts[k] || 0) / (total || 1)) * 100}%`, background: STATUS_META[k]?.color || "#CBD5E1", minWidth: 3 }} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
        {order.map((k) => {
          const m = STATUS_META[k];
          const Icon = m?.icon;
          const n = counts[k] || 0;
          return (
            <li key={k} className="flex items-center gap-1.5 text-xs">
              {Icon && <Icon className="size-3.5 shrink-0" style={{ color: m.text }} aria-hidden />}
              <span className="truncate text-ink-2">{k}</span>
              <span className="tnum ml-auto font-medium text-ink">{n.toLocaleString("en-GB")}</span>
              <span className="tnum w-11 text-right text-2xs text-ink-2">{total ? `${((n / total) * 100).toFixed(1)}%` : "N/A"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function MonthlyBars({ months, height = 200, label }: { months: { month: string; total: number; by_provider: Record<string, number> }[]; height?: number; label: string }) {
  const sum = months.reduce((s, m) => s + m.total, 0);
  return (
    <div role="img" aria-label={`${label}: ${sum} completions over ${months.length} months`} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={months} margin={{ top: 8, right: 8, bottom: 0, left: -20 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="#EEF2F6" />
          <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: "#E5EAF0" }} tick={{ fill: "#64748B", fontSize: 12 }} tickFormatter={fmtMonth} interval="preserveStartEnd" minTickGap={16} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "#64748B", fontSize: 12 }} width={40} />
          <Tooltip cursor={{ fill: "#F1F4F8" }} content={<MonthTip />} />
          <Bar dataKey="total" fill="#008A98" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function MonthTip({ active, payload }: { active?: boolean; payload?: { payload: { month: string; total: number; by_provider: Record<string, number> } }[] }) {
  if (!active || !payload?.length) return null;
  const m = payload[0].payload;
  return (
    <div className="rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-pop)]">
      <p className="font-medium text-ink">{new Date(m.month + "-01T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</p>
      <p className="tnum text-base font-semibold">{m.total} completion{m.total === 1 ? "" : "s"}</p>
      {Object.entries(m.by_provider).map(([p, n]) => (
        <p key={p} className="tnum text-ink-2">{p}: {n}</p>
      ))}
    </div>
  );
}
