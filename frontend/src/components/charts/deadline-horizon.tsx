"use client";

import * as React from "react";
import { RISK_META } from "@/components/data/status";
import { fmtDate } from "@/lib/format";
import type { HorizonBucket, RiskTier } from "@/types/api";

const UP: RiskTier[] = ["High", "Medium", "Low"];

function useWidth<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null);
  const [w, setW] = React.useState(0);
  React.useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(e[0].contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Signature chart: open obligations by deadline week. Above the horizon line: due and not completed yet
 *  (by risk tier). Below it: deadlines in recent weeks that were missed (now Non-Compliant). One count scale. */
export function DeadlineHorizon({ buckets, referenceDate, height = 240, onSelectWeek }: {
  buckets: HorizonBucket[];
  referenceDate: string;
  height?: number;
  onSelectWeek?: (b: HorizonBucket) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = React.useState<number | null>(null);
  const up = (b: HorizonBucket) => UP.reduce((s, k) => s + b[k], 0);
  const maxUp = Math.max(1, ...buckets.map(up));
  const maxDown = Math.max(1, ...buckets.map((b) => b.Critical));
  const scaleMax = Math.max(maxUp, maxDown);
  const padL = 8, padR = 8, labelH = 18;
  const plotH = height - labelH * 2 - 8;
  const upShare = maxUp / (maxUp + maxDown);
  const horizonY = labelH + Math.max(0.35, Math.min(0.75, upShare)) * plotH;
  const pxPerUnit = Math.min((horizonY - labelH - 4) / maxUp, (height - labelH - 6 - horizonY) / maxDown, (plotH * 0.7) / scaleMax);
  const n = buckets.length;
  const colW = width > 0 ? (width - padL - padR) / n : 0;
  const barW = Math.max(4, Math.min(26, colW * 0.62));
  const refIdx = buckets.findIndex((b) => b.week === 0);
  const totalUp = buckets.reduce((s, b) => s + up(b), 0);
  const totalDown = buckets.reduce((s, b) => s + b.Critical, 0);
  const hb = hover !== null ? buckets[hover] : null;

  return (
    <div className="relative" ref={ref}>
      <svg width="100%" height={height} role="img"
        aria-label={`Deadline horizon around ${fmtDate(referenceDate)}: ${totalUp} open obligations due in the next ${buckets.filter((b) => b.week >= 0).length} weeks, ${totalDown} deadlines missed in the previous ${buckets.filter((b) => b.week < 0).length} weeks.`}>
        {width > 0 && (
          <>
            <text x={padL} y={12} fontSize="11" fill="#64748B">Due, not completed yet</text>
            <text x={padL} y={height - 4} fontSize="11" fill="#64748B">Missed in recent weeks (now overdue)</text>
            {refIdx >= 0 && (
              <rect x={padL + refIdx * colW} y={labelH} width={(n - refIdx) * colW} height={horizonY - labelH} fill="#E8F5F6" opacity="0.55" />
            )}
            {buckets.map((b, i) => {
              const cx = padL + i * colW + colW / 2;
              let y = horizonY;
              const segs = UP.filter((k) => b[k] > 0).map((k) => {
                const h = b[k] * pxPerUnit;
                y -= h;
                return <rect key={k} x={cx - barW / 2} y={y} width={barW} height={Math.max(h - 1.5, 1)} rx={2} fill={RISK_META[k].color} />;
              });
              const dh = b.Critical * pxPerUnit;
              return (
                <g key={b.week}>
                  {segs}
                  {b.Critical > 0 && <rect x={cx - barW / 2} y={horizonY + 1.5} width={barW} height={Math.max(dh - 1.5, 1)} rx={2} fill={RISK_META.Critical.color} opacity={hover === null || hover === i ? 0.9 : 0.45} />}
                  <rect
                    x={padL + i * colW} y={labelH} width={colW} height={height - labelH * 2}
                    fill={hover === i ? "rgba(23,52,71,0.05)" : "transparent"}
                    tabIndex={0}
                    role="button"
                    aria-label={`Week of ${fmtDate(b.start)}: ${up(b)} due (${UP.map((k) => `${k} ${b[k]}`).join(", ")}), ${b.Critical} missed`}
                    onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                    onClick={() => onSelectWeek?.(b)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelectWeek?.(b)}
                    style={{ cursor: onSelectWeek ? "pointer" : "default", outline: "none" }}
                  />
                  {(b.week % 4 === 0) && (
                    <text x={cx} y={horizonY + 14} fontSize="10" textAnchor="middle" fill="#94A3B8" style={{ pointerEvents: "none" }}>
                      {b.week === 0 ? "" : fmtDate(b.start, { short: true })}
                    </text>
                  )}
                </g>
              );
            })}
            <line x1={padL} x2={width - padR} y1={horizonY} y2={horizonY} stroke="#173447" strokeWidth="1.5" />
            {refIdx >= 0 && (
              <g>
                <line x1={padL + refIdx * colW} x2={padL + refIdx * colW} y1={labelH} y2={height - labelH} stroke="#173447" strokeDasharray="2 3" />
                <text x={padL + refIdx * colW + 4} y={labelH + 10} fontSize="11" fill="#173447" fontWeight="500">Reference date</text>
              </g>
            )}
          </>
        )}
      </svg>
      {hb && (
        <div className="pointer-events-none absolute top-6 z-10 w-52 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-pop)]"
          style={{ left: Math.min(Math.max(0, padL + (hover as number) * colW - 90), Math.max(0, width - 210)) }}>
          <p className="font-medium text-ink">Week of {fmtDate(hb.start, { short: true })} – {fmtDate(hb.end, { short: true })}</p>
          {hb.week >= 0 ? UP.map((k) => (
            <p key={k} className="tnum flex justify-between text-ink-2"><span>{k}</span><span className="text-ink">{hb[k]}</span></p>
          )) : (
            <p className="tnum flex justify-between text-ink-2"><span>Missed deadlines</span><span className="text-ink">{hb.Critical}</span></p>
          )}
        </div>
      )}
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-2xs text-ink-2">
        {(["Critical", ...UP] as RiskTier[]).map((k) => {
          const Icon = RISK_META[k].icon;
          return (
            <li key={k} className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-[2px]" style={{ background: RISK_META[k].color }} aria-hidden />
              <Icon className="size-3" style={{ color: RISK_META[k].text }} aria-hidden />
              {k}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
