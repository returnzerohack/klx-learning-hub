"use client";

import * as React from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtDate } from "@/lib/format";
import type { RateBlock } from "@/types/api";

export interface TrendPoint {
  date: string;
  projection: boolean;
  rate: RateBlock;
  estimate?: number | null;
}

interface Row {
  date: string;
  actual?: number | null;
  projected?: number | null;
  estimate?: number | null;
  rate: RateBlock;
  projection: boolean;
}

const TEAL = "#008A98";
const NAVY = "#173447";

/** One measure over time: recomputed history (solid), no-action projection (dashed), optional estimate (dotted). */
export function TrendChart({ points, referenceDate, label, height = 260, showEstimate }: {
  points: TrendPoint[];
  referenceDate: string;
  label: string;
  height?: number;
  showEstimate?: boolean;
}) {
  const rows: Row[] = points.map((p) => ({
    date: p.date,
    rate: p.rate,
    projection: p.projection,
    actual: !p.projection ? p.rate.rate : null,
    projected: p.projection || p.date === referenceDate ? p.rate.rate : null,
    estimate: showEstimate ? (p.date === referenceDate ? p.rate.rate : p.projection ? p.estimate ?? null : null) : null,
  }));
  const max = Math.max(5, ...rows.map((r) => Math.max(r.actual ?? 0, r.projected ?? 0, r.estimate ?? 0)));
  const top = Math.ceil((max * 1.15) / 5) * 5;
  const first = rows[0];
  const last = rows[rows.length - 1];
  const cur = rows.find((r) => r.date === referenceDate);
  const summary = `${label}: ${first?.rate.display} on ${fmtDate(first?.date)}, ${cur?.rate.display} on the reference date ${fmtDate(referenceDate)}, ${last?.rate.display} projected for ${fmtDate(last?.date)}.`;

  return (
    <figure className="m-0">
      <div role="img" aria-label={summary} style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 18, right: 12, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke="#EEF2F6" />
            <XAxis dataKey="date" tickLine={false} axisLine={{ stroke: "#E5EAF0" }} tick={{ fill: "#64748B", fontSize: 12 }}
              tickFormatter={(d: string) => (d === referenceDate ? "" : new Date(d + "T00:00:00").toLocaleDateString("en-GB", { month: "short" }))}
              interval="preserveStartEnd" minTickGap={18} />
            <YAxis domain={[0, top]} tickLine={false} axisLine={false} tick={{ fill: "#64748B", fontSize: 12 }} tickFormatter={(v: number) => `${v}%`} width={48} />
            <Tooltip cursor={{ stroke: "#CBD5E1", strokeDasharray: "3 3" }} content={<TrendTooltip referenceDate={referenceDate} />} />
            <ReferenceLine x={referenceDate} stroke={NAVY} strokeDasharray="2 3" ifOverflow="extendDomain"
              label={{ value: `Reference date ${fmtDate(referenceDate, { short: true })}`, position: "top", fill: NAVY, fontSize: 11 }} />
            <Area type="monotone" dataKey="actual" stroke="none" fill={TEAL} fillOpacity={0.07} connectNulls={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="actual" stroke={TEAL} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="projected" stroke={TEAL} strokeWidth={2} strokeDasharray="6 4" dot={false} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} connectNulls isAnimationActive={false} />
            {showEstimate && (
              <Line type="monotone" dataKey="estimate" stroke={NAVY} strokeWidth={2} strokeDasharray="1 4" strokeLinecap="round" dot={false} connectNulls isAnimationActive={false} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-2">
        <span className="inline-flex items-center gap-1.5"><svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" stroke={TEAL} strokeWidth="2" /></svg>Recomputed history</span>
        <span className="inline-flex items-center gap-1.5"><svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" stroke={TEAL} strokeWidth="2" strokeDasharray="6 4" /></svg>No-action projection</span>
        {showEstimate && <span className="inline-flex items-center gap-1.5"><svg width="18" height="6" aria-hidden><line x1="1" y1="3" x2="18" y2="3" stroke={NAVY} strokeWidth="2" strokeDasharray="1 4" strokeLinecap="round" /></svg>Statistical estimate</span>}
      </figcaption>
    </figure>
  );
}

function TrendTooltip({ active, payload, referenceDate }: { active?: boolean; payload?: { payload: Row }[]; referenceDate: string }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const kind = r.date === referenceDate ? "Official value on the reference date" : r.projection ? "No-action projection" : "Recomputed with the FD rules";
  return (
    <div className="rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-pop)]">
      <p className="font-medium text-ink">{fmtDate(r.date)}</p>
      <p className="tnum mt-0.5 text-base font-semibold text-ink">{r.rate.display}</p>
      <p className="tnum text-ink-2">{r.rate.numerator.toLocaleString("en-GB")} of {r.rate.denominator.toLocaleString("en-GB")}</p>
      {r.estimate !== null && r.estimate !== undefined && r.projection && <p className="tnum text-ink-2">Estimate {r.estimate.toFixed(2)}%</p>}
      <p className="mt-1 text-2xs text-ink-2">{kind}</p>
    </div>
  );
}

export function Sparkline({ values, width = 120, height = 32, label, projectedFrom }: { values: (number | null)[]; width?: number; height?: number; label: string; projectedFrom?: number }) {
  const v = values.map((x) => (x === null ? NaN : x));
  const finite = v.filter((x) => Number.isFinite(x));
  if (finite.length < 2) return null;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min || 1;
  const x = (i: number) => (i / (v.length - 1)) * (width - 4) + 2;
  const y = (n: number) => height - 3 - ((n - min) / span) * (height - 6);
  const cut = projectedFrom ?? v.length - 1;
  const path = (from: number, to: number) =>
    v.slice(from, to + 1).map((n, i) => (Number.isFinite(n) ? `${i === 0 ? "M" : "L"}${x(from + i).toFixed(1)},${y(n).toFixed(1)}` : "")).join(" ");
  const lastIdx = cut;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="overflow-visible">
      <path d={path(0, cut)} fill="none" stroke={TEAL} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {cut < v.length - 1 && <path d={path(cut, v.length - 1)} fill="none" stroke={TEAL} strokeWidth="2" strokeDasharray="3 3" opacity="0.8" />}
      {Number.isFinite(v[lastIdx]) && <circle cx={x(lastIdx)} cy={y(v[lastIdx])} r="2.5" fill={TEAL} stroke="#fff" strokeWidth="1.5" />}
    </svg>
  );
}
