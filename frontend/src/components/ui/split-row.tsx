"use client";

import * as React from "react";
import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { useLocalStorage } from "@/hooks/use-api";
import { cn } from "@/lib/utils";

const MAIN: Record<number, string> = { 5: "xl:col-span-5", 6: "xl:col-span-6", 7: "xl:col-span-7", 8: "xl:col-span-8", 9: "xl:col-span-9" };
const ASIDE: Record<number, string> = { 3: "xl:col-span-3", 4: "xl:col-span-4", 5: "xl:col-span-5", 6: "xl:col-span-6", 7: "xl:col-span-7" };

/** Open/closed state of a right panel, remembered per panel on this device. */
export function useSidePanel(id: string) {
  const [open, setOpen] = useLocalStorage<boolean>(`klx.panel.${id}`, true);
  return { open, setOpen, toggle: () => setOpen(!open) };
}

/**
 * A main column with a toggleable right panel, for use inside a 12-column page grid.
 * On wide screens the panel can be hidden: it folds into a slim rail and the main column takes
 * the full width. On smaller screens the two stack and the panel is always shown.
 */
export function SplitRow({ id, label, main, aside, mainSpan = 8, className }: {
  /** Stable key for remembering the state, e.g. "dashboard.training.insights". */
  id: string;
  /** What the panel is, used in "Hide …" and "Show …". */
  label: string;
  main: React.ReactNode;
  aside: React.ReactNode;
  mainSpan?: 5 | 6 | 7 | 8 | 9;
  className?: string;
}) {
  const { open, setOpen } = useSidePanel(id);
  return (
    <div className={cn("grid gap-6 xl:col-span-12", open ? "xl:grid-cols-12" : "xl:grid-cols-[minmax(0,1fr)_2.75rem]", className)}>
      <div className={cn("min-w-0 [&>*]:h-full", open && MAIN[mainSpan])}>{main}</div>
      <div className={cn("relative min-w-0 [&>*]:h-full", open ? ASIDE[12 - mainSpan] : "xl:hidden")}>
        {open && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-expanded
            aria-label={`Hide ${label}`}
            title={`Hide ${label}`}
            className="group/hide absolute -top-2.5 right-3 z-10 hidden !h-5 items-center rounded-full border border-line bg-surface px-1 text-[0.625rem] font-medium leading-none text-ink-2 opacity-60 shadow-[var(--shadow-card)] transition-[opacity,color,border-color] duration-150 hover:border-line-strong hover:text-ink hover:opacity-100 focus-visible:opacity-100 xl:inline-flex"
          >
            <PanelRightClose className="size-3" aria-hidden />
            {/* The word appears only while hovered or focused, so the resting button is just a small icon. */}
            <span className="max-w-0 overflow-hidden whitespace-nowrap transition-[max-width,margin] duration-200 group-hover/hide:ml-1 group-hover/hide:max-w-12 group-focus-visible/hide:ml-1 group-focus-visible/hide:max-w-12">Hide</span>
          </button>
        )}
        {aside}
      </div>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          aria-label={`Show ${label}`}
          title={`Show ${label}`}
          className="hidden flex-col items-center gap-2 rounded-[var(--radius-card)] border border-dashed border-line-strong bg-surface/60 py-4 text-2xs font-medium text-ink-2 transition-colors hover:border-teal-700/40 hover:bg-teal-50/60 hover:text-teal-800 xl:flex"
        >
          <PanelRightOpen className="size-4 shrink-0" aria-hidden />
          <span className="[writing-mode:vertical-rl]">{label}</span>
        </button>
      )}
    </div>
  );
}
