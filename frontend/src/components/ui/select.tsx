"use client";

import * as React from "react";
import { Select as S } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const ALL = "__all";

function SelectTrigger({ className, children, ...props }: React.ComponentProps<typeof S.Trigger>) {
  return (
    <S.Trigger
      className={cn(
        "inline-flex h-9 min-w-0 items-center justify-between gap-2 rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm text-ink transition-colors hover:border-ink-3 focus-visible:border-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/25 data-[placeholder]:text-ink-2 [&>span]:truncate",
        className,
      )}
      {...props}
    >
      {children}
      <S.Icon asChild>
        <ChevronDown className="size-4 shrink-0 text-ink-2" aria-hidden />
      </S.Icon>
    </S.Trigger>
  );
}

function SelectContent({ className, children, position = "popper", ...props }: React.ComponentProps<typeof S.Content>) {
  return (
    <S.Portal>
      <S.Content
        position={position}
        sideOffset={4}
        className={cn(
          "z-50 max-h-[min(24rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[var(--radius-control)] border border-line bg-surface shadow-[var(--shadow-pop)] data-[state=open]:animate-pop",
          className,
        )}
        {...props}
      >
        <S.Viewport className="p-1">{children}</S.Viewport>
      </S.Content>
    </S.Portal>
  );
}

function SelectItem({ className, children, ...props }: React.ComponentProps<typeof S.Item>) {
  return (
    <S.Item
      className={cn(
        "relative flex w-full cursor-default select-none items-center rounded-md py-1.5 pl-2 pr-8 text-sm text-ink outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-subtle",
        className,
      )}
      {...props}
    >
      <S.ItemText>{children}</S.ItemText>
      <S.ItemIndicator className="absolute right-2 inline-flex">
        <Check className="size-4 text-teal-700" aria-hidden />
      </S.ItemIndicator>
    </S.Item>
  );
}

export interface Option {
  value: string;
  label: string;
}

/** Filter select: "" means all. Radix forbids empty item values, so "" maps to a sentinel. */
function SimpleSelect({
  value,
  onChange,
  options,
  allLabel,
  label,
  className,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: (Option | string)[];
  allLabel?: string;
  label: string;
  className?: string;
  placeholder?: string;
}) {
  const opts = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  return (
    <S.Root value={value === "" ? (allLabel ? ALL : undefined) : value} onValueChange={(v) => onChange(v === ALL ? "" : v)}>
      <SelectTrigger aria-label={label} className={cn("w-44", className)}>
        <S.Value placeholder={placeholder || label} />
      </SelectTrigger>
      <SelectContent>
        {allLabel && <SelectItem value={ALL}>{allLabel}</SelectItem>}
        {opts.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </S.Root>
  );
}

const Select = S.Root;
const SelectValue = S.Value;

export { Select, SelectTrigger, SelectContent, SelectItem, SelectValue, SimpleSelect };
