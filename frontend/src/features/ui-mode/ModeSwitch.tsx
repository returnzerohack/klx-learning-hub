"use client";

import { motion } from "motion/react";
import { LayoutGrid, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUiMode, type UiMode } from "./UiModeProvider";

const OPTIONS: { mode: UiMode; label: string; icon: typeof Sparkles }[] = [
  { mode: "classic", label: "Classic", icon: LayoutGrid },
  { mode: "mascot", label: "Companion", icon: Sparkles },
];

/** Two-option pill that flips between the classic layout and the mascot companion mode. */
export function ModeSwitch({ className, tone = "light", labelClassName }: { className?: string; tone?: "light" | "glass"; labelClassName?: string }) {
  const { mode, setMode, away } = useUiMode();
  const index = OPTIONS.findIndex((o) => o.mode === mode);
  return (
    <div
      role="radiogroup"
      aria-label="Interface mode"
      className={cn(
        "relative grid h-8 grid-cols-2 rounded-full p-0.5 text-2xs font-medium",
        tone === "glass" ? "border border-white/70 bg-white/55 shadow-[0_4px_20px_rgb(23_52_71/0.08)] backdrop-blur-xl" : "border border-line bg-subtle",
        className,
      )}
    >
      <motion.span
        aria-hidden
        className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-surface shadow-[0_1px_3px_rgb(23_52_71/0.16)]"
        initial={false}
        animate={{ x: `${index * 100}%` }}
        transition={{ type: "spring", stiffness: 520, damping: 36 }}
      />
      {OPTIONS.map((o) => {
        const Icon = o.icon;
        const on = o.mode === mode;
        return (
          <button
            key={o.mode}
            role="radio"
            aria-checked={on}
            aria-label={o.label}
            title={o.label}
            onClick={(e) => {
              // While the companion is minimised on a screen, "Companion" brings it back full size.
              if (on && !(o.mode === "mascot" && away)) return;
              const r = e.currentTarget.getBoundingClientRect();
              setMode(o.mode, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
            }}
            className={cn("relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full px-3 transition-colors", on ? "text-ink" : "text-ink-2 hover:text-ink")}
          >
            <Icon className={cn("size-3.5", on && o.mode === "mascot" && "text-teal-700")} aria-hidden />
            <span className={labelClassName}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
