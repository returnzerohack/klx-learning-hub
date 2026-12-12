import { CircleAlert, CircleCheck, CircleHelp, CircleMinus, Clock, Flame, Siren, CalendarClock, Eye } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { RiskTier } from "@/types/api";

type Tone = "ok" | "warn" | "crit" | "unres" | "neutral" | "info" | "teal";

export const STATUS_META: Record<string, { tone: Tone; icon: LucideIcon; color: string; text: string }> = {
  Compliant: { tone: "ok", icon: CircleCheck, color: "var(--color-ok)", text: "var(--color-ok-700)" },
  "At Risk": { tone: "warn", icon: Clock, color: "var(--color-warn)", text: "var(--color-warn-700)" },
  "Non-Compliant": { tone: "crit", icon: CircleAlert, color: "var(--color-crit)", text: "var(--color-crit-700)" },
  Unresolved: { tone: "unres", icon: CircleHelp, color: "var(--color-unres)", text: "var(--color-unres)" },
  "Not Applicable": { tone: "neutral", icon: CircleMinus, color: "var(--color-na)", text: "var(--color-ink-2)" },
};

export function StatusBadge({ status, className }: { status?: string | null; className?: string }) {
  const m = STATUS_META[status || ""] || STATUS_META["Not Applicable"];
  const Icon = m.icon;
  return (
    <Badge tone={m.tone} className={className}>
      <Icon aria-hidden />
      {status || "Unavailable"}
    </Badge>
  );
}

export const RISK_META: Record<RiskTier, { tone: Tone; icon: LucideIcon; color: string; text: string; label: string }> = {
  Critical: { tone: "crit", icon: Siren, color: "var(--color-crit)", text: "var(--color-crit-700)", label: "Critical" },
  High: { tone: "warn", icon: Flame, color: "var(--color-warn-600)", text: "var(--color-warn-700)", label: "High" },
  Medium: { tone: "warn", icon: CalendarClock, color: "#fbd38d", text: "var(--color-warn-700)", label: "Medium" },
  Low: { tone: "neutral", icon: Eye, color: "var(--color-line-strong)", text: "var(--color-ink-2)", label: "Low" },
};

export function RiskBadge({ risk, className }: { risk: RiskTier; className?: string }) {
  const m = RISK_META[risk];
  const Icon = m.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium", className)} style={{ color: m.text }}>
      <Icon className="size-3.5" aria-hidden />
      {m.label}
    </span>
  );
}

export function TrainingStatus({ status }: { status?: string | null }) {
  if (!status) return <span className="text-ink-2">–</span>;
  const tone = status === "Completed" ? "text-ok-700" : status === "Not Completed" ? "text-crit-700" : status === "In Progress" ? "text-info" : "text-ink-2";
  return <span className={cn("text-xs font-medium", tone)}>{status}</span>;
}

export function Dot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ background: color }} />;
}
