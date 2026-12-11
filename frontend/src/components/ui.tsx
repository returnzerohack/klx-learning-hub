"use client";

import Link from "next/link";
import React from "react";
import { RateBlock, Status } from "@/lib/format";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function PageHeader({ title, intro, actions }: { title: string; intro?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {intro && <p className="mt-1 text-sm text-muted">{intro}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, aside, children, className }: { title?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-[10px] border border-rule bg-surface", className)}>
      {(title || aside) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-3">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {aside}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost"; size?: "sm" | "md" };
export function Button({ variant = "secondary", size = "md", className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-2 text-sm",
        variant === "primary" && "bg-teal text-white hover:bg-teal-dark",
        variant === "secondary" && "border border-rule-strong bg-surface text-ink hover:bg-teal-soft",
        variant === "danger" && "border border-crit/40 bg-surface text-crit hover:bg-crit/5",
        variant === "ghost" && "text-teal-dark hover:bg-teal-soft",
        className,
      )}
    />
  );
}

export function LinkText({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-teal-dark underline decoration-teal/30 underline-offset-2 hover:decoration-teal">
      {children}
    </Link>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

const control = "rounded-[6px] border border-rule-strong bg-surface px-2.5 py-1.5 text-sm text-ink placeholder:text-muted/70 focus:border-teal focus:outline-none";
export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(control, p.className)} />;
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(control, p.className)} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(control, "pr-7", p.className)} />;

export function Notice({ kind, children }: { kind: "ok" | "error" | "info"; children: React.ReactNode }) {
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={cx(
        "rounded-[6px] border px-3 py-2 text-sm",
        kind === "ok" && "border-ok/40 bg-ok/5",
        kind === "error" && "border-crit/40 bg-crit/5",
        kind === "info" && "border-rule bg-teal-soft",
      )}
    >
      {children}
    </div>
  );
}

export function Loading({ what = "data" }: { what?: string }) {
  return <p className="py-6 text-sm text-muted">Loading {what}…</p>;
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? <Notice kind="error">{error}</Notice> : null;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-sm text-muted">{children}</p>;
}

// --------------------------------------------------------------------------- status

const STATUS_STYLE: Record<string, { color: string; icon: React.ReactNode }> = {
  Compliant: { color: "var(--color-ok)", icon: <path d="M4 8.5l2.5 2.5L12 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /> },
  "At Risk": { color: "#b77d00", icon: <><path d="M8 4v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="8" cy="12" r="1.1" fill="currentColor" /></> },
  "Non-Compliant": { color: "var(--color-crit)", icon: <path d="M5 5l6 6M11 5l-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> },
  Unresolved: { color: "var(--color-unres)", icon: <><path d="M6 6.2a2 2 0 113 1.7c-.6.4-1 .8-1 1.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><circle cx="8" cy="12" r="1" fill="currentColor" /></> },
  "Not Applicable": { color: "#8a99a5", icon: <path d="M5 8h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> },
};

export function statusColor(s: string) {
  return (
    {
      Compliant: "var(--color-ok)",
      "At Risk": "var(--color-warn)",
      "Non-Compliant": "var(--color-crit)",
      Unresolved: "var(--color-unres)",
      "Not Applicable": "var(--color-na)",
    } as Record<string, string>
  )[s] || "var(--color-na)";
}

export function StatusIcon({ status, size = 16 }: { status: string; size?: number }) {
  const st = STATUS_STYLE[status] || STATUS_STYLE["Not Applicable"];
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden style={{ color: st.color }} className="shrink-0">
      <circle cx="8" cy="8" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {st.icon}
    </svg>
  );
}

export function StatusPill({ status }: { status: Status | string | null | undefined }) {
  if (!status) return <span className="text-muted">Unavailable</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
      <StatusIcon status={status} />
      <span>{status}</span>
    </span>
  );
}

export function TrainingStatus({ value }: { value?: string | null }) {
  return <span className="whitespace-nowrap text-xs text-muted">{value || "–"}</span>;
}

/** A rate always shows its fraction: auditability is a functional requirement (FD 2.14). */
export function RateFigure({ label, rate, note, big }: { label: string; rate?: RateBlock | null; note?: string; big?: boolean }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className={cx("tnum font-semibold leading-tight", big ? "text-hero" : "text-2xl")}>{rate ? rate.display : "N/A"}</div>
      {rate && (
        <div className="tnum text-xs text-muted">
          {rate.numerator.toLocaleString("en-GB")} of {rate.denominator.toLocaleString("en-GB")}
          {note ? ` ${note}` : ""}
        </div>
      )}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className="tnum text-2xl font-semibold leading-tight">{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; count?: number }[] }) {
  return (
    <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-rule">
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cx(
            "-mb-px border-b-2 px-3 py-2 text-sm",
            value === it.value ? "border-teal font-semibold text-ink" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {it.label}
          {it.count !== undefined && <span className="tnum ml-1.5 text-xs text-muted">{it.count}</span>}
        </button>
      ))}
    </div>
  );
}
