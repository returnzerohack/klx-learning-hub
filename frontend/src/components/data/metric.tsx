import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RateBlock } from "@/types/api";

/** Signed change with an arrow. `good` says which direction is an improvement. */
export function DeltaChip({ value, unit = "pts", good = "up", digits = 1, className, label }: {
  value: number | null | undefined;
  unit?: string;
  good?: "up" | "down";
  digits?: number;
  className?: string;
  label?: string;
}) {
  if (value === null || value === undefined || Number.isNaN(value)) return <span className={cn("text-2xs text-ink-2", className)}>No comparison</span>;
  const flat = Math.abs(value) < Math.pow(10, -digits) / 2;
  const up = value > 0;
  const better = flat ? null : (up && good === "up") || (!up && good === "down");
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  const sign = flat ? "±" : up ? "+" : "−";
  return (
    <span
      className={cn(
        "tnum inline-flex items-center gap-0.5 rounded-[var(--radius-badge)] px-1.5 py-0.5 text-2xs font-medium",
        better === null ? "bg-subtle text-ink-2" : better ? "bg-ok-50 text-ok-700" : "bg-crit-50 text-crit-700",
        className,
      )}
      aria-label={label ? `${label}: ${sign}${Math.abs(value).toFixed(digits)} ${unit}` : undefined}
    >
      <Icon className="size-3" aria-hidden />
      {sign}
      {Math.abs(value).toFixed(digits)}
      {unit === "pts" ? " pts" : unit ? ` ${unit}` : ""}
    </span>
  );
}

export function Metric({ label, value, sub, size = "md", className, children }: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-xs text-ink-2">{label}</div>
      <div className={cn("tnum mt-1 font-semibold tracking-tight text-ink", size === "lg" ? "text-4xl" : size === "md" ? "text-3xl" : "text-xl")}>{value}</div>
      {sub && <div className="mt-1 text-2xs text-ink-2">{sub}</div>}
      {children}
    </div>
  );
}

export function RateValue({ rate, className }: { rate?: RateBlock | null; className?: string }) {
  if (!rate) return <span className={className}>N/A</span>;
  return (
    <span className={className} title={`${rate.numerator.toLocaleString("en-GB")} of ${rate.denominator.toLocaleString("en-GB")}`}>
      {rate.display}
    </span>
  );
}

export function KeyValue({ items, className }: { items: [React.ReactNode, React.ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-1.5 text-xs", className)}>
      {items.map(([k, v], i) => (
        <React.Fragment key={i}>
          <dt className="text-ink-2">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
