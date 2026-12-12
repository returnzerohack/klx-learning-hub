"use client";

import * as React from "react";
import { Checkbox as C, Progress as P, Separator as Sep, Switch as Sw, Tabs as T, Tooltip as Tt, ToggleGroup as TG } from "radix-ui";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/* Tabs ------------------------------------------------------------------- */
const Tabs = T.Root;

function TabsList({ className, ...props }: React.ComponentProps<typeof T.List>) {
  return <T.List className={cn("inline-flex h-9 items-center gap-1 border-b border-line", className)} {...props} />;
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn(
        "-mb-px inline-flex h-9 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-2.5 text-sm font-medium text-ink-2 transition-colors hover:text-ink data-[state=active]:border-teal-700 data-[state=active]:text-ink [&_svg]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof T.Content>) {
  return <T.Content className={cn("focus-visible:outline-none", className)} {...props} />;
}

/* Segmented control (single choice) -------------------------------------- */
function Segmented<V extends string>({
  value,
  onChange,
  options,
  label,
  className,
  size = "md",
}: {
  value: V;
  onChange: (v: V) => void;
  options: { value: V; label: React.ReactNode; count?: number }[];
  label: string;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <TG.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as V)}
      aria-label={label}
      className={cn("inline-flex rounded-[var(--radius-control)] border border-line bg-subtle p-0.5", className)}
    >
      {options.map((o) => (
        <TG.Item
          key={o.value}
          value={o.value}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-[6px] px-2.5 font-medium text-ink-2 transition-colors hover:text-ink data-[state=on]:bg-surface data-[state=on]:text-ink data-[state=on]:shadow-[var(--shadow-card)]",
            size === "sm" ? "h-7 text-xs" : "h-8 text-sm",
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="tnum text-2xs text-ink-2">{o.count.toLocaleString("en-GB")}</span>}
        </TG.Item>
      ))}
    </TG.Root>
  );
}

/* Tooltip ---------------------------------------------------------------- */
const TooltipProvider = Tt.Provider;

function Tooltip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <Tt.Root>
      <Tt.Trigger asChild>{children}</Tt.Trigger>
      <Tt.Portal>
        <Tt.Content
          side={side}
          sideOffset={6}
          className="z-50 max-w-xs rounded-md bg-navy px-2.5 py-1.5 text-2xs leading-snug text-white shadow-[var(--shadow-pop)] data-[state=delayed-open]:animate-fade"
        >
          {content}
          <Tt.Arrow className="fill-navy" />
        </Tt.Content>
      </Tt.Portal>
    </Tt.Root>
  );
}

/* Checkbox / Switch / Separator / Progress / Skeleton --------------------- */
function Checkbox({ className, ...props }: React.ComponentProps<typeof C.Root>) {
  return (
    <C.Root
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-ink-3 bg-surface data-[state=checked]:border-teal-700 data-[state=checked]:bg-teal-700 data-[state=indeterminate]:border-teal-700 data-[state=indeterminate]:bg-teal-700",
        className,
      )}
      {...props}
    >
      <C.Indicator>
        <Check className="size-3 text-white" strokeWidth={3} aria-hidden />
      </C.Indicator>
    </C.Root>
  );
}

function Switch({ className, ...props }: React.ComponentProps<typeof Sw.Root>) {
  return (
    <Sw.Root
      className={cn("inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-line-strong p-0.5 transition-colors data-[state=checked]:bg-teal-700", className)}
      {...props}
    >
      <Sw.Thumb className="block size-4 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-4" />
    </Sw.Root>
  );
}

function Separator({ className, orientation = "horizontal", ...props }: React.ComponentProps<typeof Sep.Root>) {
  return <Sep.Root orientation={orientation} className={cn("shrink-0 bg-line", orientation === "horizontal" ? "h-px w-full" : "h-full w-px", className)} {...props} />;
}

function Progress({ value, className, tone = "teal", label }: { value: number | null; className?: string; tone?: "teal" | "ok" | "warn" | "crit"; label: string }) {
  const v = value === null ? 0 : Math.max(0, Math.min(100, value));
  const color = { teal: "bg-teal", ok: "bg-ok", warn: "bg-warn", crit: "bg-crit" }[tone];
  return (
    <P.Root value={v} aria-label={label} className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-subtle", className)}>
      <P.Indicator className={cn("h-full rounded-full transition-[width] duration-500", color)} style={{ width: `${v}%` }} />
    </P.Root>
  );
}

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div aria-hidden className={cn("animate-shimmer rounded-md bg-subtle", className)} {...props} />;
}

export { Tabs, TabsList, TabsTrigger, TabsContent, Segmented, TooltipProvider, Tooltip, Checkbox, Switch, Separator, Progress, Skeleton };
