"use client";

import React, { useMemo, useState } from "react";
import { daysBetween, fmtDate, RateBlock } from "@/lib/format";
import { StatusIcon, statusColor } from "./ui";

/* --------------------------------------------------------------------------
 * Segmented status bar: one whole split into compliance states (tall, 28px).
 * Share printed inside blocks wide enough; legend in block order with counts.
 * ------------------------------------------------------------------------ */
export function StatusBar({ counts, label }: { counts: Record<string, number>; label: string }) {
  const parts = Object.entries(counts).filter(([, v]) => v > 0);
  const total = parts.reduce((a, [, v]) => a + v, 0);
  const [hover, setHover] = useState<string | null>(null);
  if (!total) return <p className="text-sm text-muted">No records in scope.</p>;
  return (
    <figure aria-label={`${label}: ` + parts.map(([k, v]) => `${k} ${v} (${((v / total) * 100).toFixed(1)}%)`).join(", ")}>
      <div className="relative flex h-7 w-full gap-[2px]">
        {parts.map(([k, v]) => {
          const share = (v / total) * 100;
          const dark = k === "At Risk" || k === "Not Applicable";
          return (
            <div
              key={k}
              tabIndex={0}
              onMouseEnter={() => setHover(k)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(k)}
              onBlur={() => setHover(null)}
              className="flex items-center overflow-visible rounded-[4px] px-1.5 text-xs font-semibold"
              style={{ width: `${share}%`, minWidth: 3, background: statusColor(k), color: dark ? "#17324a" : "#fff" }}
            >
              {share >= 9 ? `${share.toFixed(0)}%` : ""}
            </div>
          );
        })}
        {hover && (
          <div className="pointer-events-none absolute -top-9 left-0 z-10 rounded-[6px] border border-rule bg-surface px-2 py-1 text-xs shadow-sm">
            {hover}: {counts[hover].toLocaleString("en-GB")} of {total.toLocaleString("en-GB")} ({((counts[hover] / total) * 100).toFixed(2)}%)
          </div>
        )}
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {parts.map(([k, v]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <StatusIcon status={k} size={14} />
            {k} <span className="tnum text-muted">{v.toLocaleString("en-GB")}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/* --------------------------------------------------------------------------
 * Horizontal bars for one measure across categories (single hue, value at tip).
 * ------------------------------------------------------------------------ */
export function BarList({ rows, onSelect, selected }: {
  rows: { key: string; label: string; rate: RateBlock; extra?: string }[];
  onSelect?: (key: string) => void;
  selected?: string | null;
}) {
  return (
    <div role="list" className="flex flex-col gap-1.5">
      {rows.map((r) => {
        const pct = r.rate.rate ?? 0;
        const isSel = selected === r.key;
        return (
          <button
            role="listitem"
            key={r.key}
            onClick={() => onSelect?.(r.key)}
            disabled={!onSelect}
            title={`${r.label}: ${r.rate.display} (${r.rate.numerator} of ${r.rate.denominator})${r.extra ? ", " + r.extra : ""}`}
            className={`grid grid-cols-[minmax(8rem,12rem)_1fr_4.5rem] items-center gap-3 rounded-[6px] px-1 py-0.5 text-left text-sm ${onSelect ? "hover:bg-teal-soft" : ""} ${isSel ? "bg-teal-soft" : ""}`}
          >
            <span className="truncate">{r.label}</span>
            <span className="relative h-3.5 rounded-r-[4px] bg-mark-track/60">
              <span className="absolute inset-y-0 left-0 rounded-r-[4px] bg-mark" style={{ width: `${Math.max(pct, r.rate.rate === null ? 0 : 0.6)}%` }} />
            </span>
            <span className="tnum text-right text-xs font-semibold">{r.rate.display}</span>
          </button>
        );
      })}
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Deadline rail: obligations placed on a time line around the reference date.
 * Overdue to the left of the "as of" line, upcoming to the right.
 * ------------------------------------------------------------------------ */
export interface RailItem {
  id: string;
  title: string;
  date: string | null;
  status: string;
  who?: string;
}

export function DeadlineRail({ items, refDate, before = 45, after = 90 }: { items: RailItem[]; refDate: string; before?: number; after?: number }) {
  const [tip, setTip] = useState<{ x: number; item: RailItem } | null>(null);
  const W = 1000, H = 132, pad = 28, axisY = 96;
  const span = before + after;
  const x = (d: number) => pad + ((d + before) / span) * (W - 2 * pad);
  const { placed, older, later, noDate } = useMemo(() => {
    const placed: { item: RailItem; px: number; row: number }[] = [];
    let older = 0, later = 0, noDate = 0;
    const lastX: number[] = [];
    const sorted = [...items].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    for (const it of sorted) {
      if (!it.date) { noDate++; continue; }
      const d = daysBetween(refDate, it.date);
      if (d < -before) { older++; continue; }
      if (d > after) { later++; continue; }
      const px = x(d);
      let row = 0;
      while (lastX[row] !== undefined && px - lastX[row] < 18) row++;
      if (row > 3) row = 3;
      lastX[row] = px;
      placed.push({ item: it, px, row });
    }
    return { placed, older, later, noDate };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, refDate, before, after]);

  const ticks = useMemo(() => {
    const out: { px: number; label: string }[] = [];
    const start = new Date(refDate + "T00:00:00");
    start.setDate(start.getDate() - before);
    const d = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    while (daysBetween(refDate, d.toISOString().slice(0, 10)) <= after) {
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
      out.push({ px: x(daysBetween(refDate, iso)), label: d.toLocaleDateString("en-GB", { month: "short", year: d.getMonth() === 0 ? "numeric" : undefined }) });
      d.setMonth(d.getMonth() + 1);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refDate, before, after]);

  const nowX = x(0);
  return (
    <figure className="relative" aria-label={`Deadline rail around ${fmtDate(refDate)}: ${placed.length} dated items shown, ${older} older overdue, ${later} later`}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
        <rect x={pad} y={axisY - 1} width={nowX - pad} height={2} fill="var(--color-crit)" opacity={0.35} />
        <rect x={nowX} y={axisY - 1} width={W - pad - nowX} height={2} fill="var(--color-rule-strong)" />
        {ticks.map((t) => (
          <g key={t.px}>
            <line x1={t.px} x2={t.px} y1={axisY - 4} y2={axisY + 4} stroke="var(--color-rule-strong)" />
            <text x={t.px} y={axisY + 20} textAnchor="middle" fontSize="12" fill="var(--color-muted)">{t.label}</text>
          </g>
        ))}
        <line x1={nowX} x2={nowX} y1={8} y2={axisY + 8} stroke="var(--color-ink)" strokeWidth={2} />
        <text x={nowX + 6} y={18} fontSize="12" fontWeight={600} fill="var(--color-ink)">As of {fmtDate(refDate)}</text>
        <text x={pad} y={18} fontSize="12" fill="var(--color-crit)">{older ? `${older} older overdue` : "Overdue"}</text>
        <text x={W - pad} y={18} fontSize="12" textAnchor="end" fill="var(--color-muted)">{later ? `${later} later` : "Upcoming"}</text>
        {placed.map(({ item, px, row }) => (
          <g
            key={item.id}
            tabIndex={0}
            transform={`translate(${px - 8}, ${axisY - 26 - row * 18})`}
            onMouseEnter={() => setTip({ x: px, item })}
            onMouseLeave={() => setTip(null)}
            onFocus={() => setTip({ x: px, item })}
            onBlur={() => setTip(null)}
            style={{ cursor: "default" }}
          >
            <circle cx={8} cy={8} r={10} fill="var(--color-surface)" />
            <circle cx={8} cy={8} r={8} fill={statusColor(item.status)} />
            <g transform="translate(0,0)" color={item.status === "At Risk" ? "#17324a" : "#fff"}>
              {item.status === "Compliant" && <path d="M4.5 8.3l2.3 2.3 4.7-4.9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
              {item.status === "At Risk" && <><path d="M8 4.3v4.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><circle cx="8" cy="11.4" r="1" fill="currentColor" /></>}
              {item.status === "Non-Compliant" && <path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
            </g>
          </g>
        ))}
      </svg>
      {tip && (
        <div
          className="pointer-events-none absolute z-10 max-w-xs -translate-x-1/2 rounded-[6px] border border-rule bg-surface px-2.5 py-1.5 text-xs shadow-sm"
          style={{ left: `${(tip.x / W) * 100}%`, top: 0 }}
        >
          <div className="font-semibold">{tip.item.title}</div>
          {tip.item.who && <div>{tip.item.who}</div>}
          <div className="text-muted">{fmtDate(tip.item.date)}, {tip.item.status}</div>
        </div>
      )}
      {noDate > 0 && <figcaption className="text-xs text-muted">{noDate} item(s) without a target date are not placed.</figcaption>}
    </figure>
  );
}
