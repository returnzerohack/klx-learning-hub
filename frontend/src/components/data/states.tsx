import * as React from "react";
import { CircleAlert, Info, Inbox, TriangleAlert, CircleCheck, RefreshCw } from "lucide-react";
import { Skeleton } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon = Inbox, title, children, action, className }: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-10 text-center", className)}>
      <span className="grid size-10 place-items-center rounded-full bg-subtle text-ink-2">
        <Icon className="size-5" />
      </span>
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <div className="max-w-md text-xs text-ink-2">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error?: string | null; onRetry?: () => void; className?: string }) {
  if (!error) return null;
  const forbidden = /403|not allowed|not authorized|no access|Finance sessions/i.test(error);
  return (
    <div role="alert" className={cn("flex items-start gap-3 rounded-[var(--radius-control)] border border-crit/25 bg-crit-50 px-4 py-3", className)}>
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-crit-700" aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-crit-700">{forbidden ? "Your role cannot see this" : "This could not be loaded"}</p>
        <p className="text-xs text-ink">{error}</p>
      </div>
      {onRetry && !forbidden && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RefreshCw /> Retry
        </Button>
      )}
    </div>
  );
}

export function LoadingBlock({ rows = 4, className, label = "Loading" }: { rows?: number; className?: string; label?: string }) {
  return (
    <div className={cn("space-y-2.5", className)} role="status" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-4" style={{ width: `${92 - ((i * 17) % 40)}%` }} />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}

const NOTICE = {
  info: { icon: Info, cls: "border-info/20 bg-info-50 text-ink", ic: "text-info" },
  warn: { icon: TriangleAlert, cls: "border-warn/30 bg-warn-50 text-ink", ic: "text-warn-700" },
  ok: { icon: CircleCheck, cls: "border-ok/25 bg-ok-50 text-ink", ic: "text-ok-700" },
  crit: { icon: CircleAlert, cls: "border-crit/25 bg-crit-50 text-ink", ic: "text-crit-700" },
};

export function Notice({ tone = "info", children, className, title }: { tone?: keyof typeof NOTICE; children: React.ReactNode; className?: string; title?: string }) {
  const n = NOTICE[tone];
  const Icon = n.icon;
  return (
    <div className={cn("flex items-start gap-2.5 rounded-[var(--radius-control)] border px-3.5 py-2.5 text-xs", n.cls, className)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", n.ic)} aria-hidden />
      <div className="min-w-0 leading-relaxed">
        {title && <p className="mb-0.5 font-medium">{title}</p>}
        {children}
      </div>
    </div>
  );
}

/** Small method/provenance line under a figure or chart. */
export function MethodNote({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("text-2xs leading-relaxed text-ink-2", className)}>{children}</p>;
}
