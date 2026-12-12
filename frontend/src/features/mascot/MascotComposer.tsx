"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUp, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { ASSISTANT_COPY, ATTACH_COPY, MASCOT_COPY } from "@/features/assistant/copy";
import { AttachButton, AttachmentChip, useFileDrop } from "@/features/assistant/Attach";

/**
 * The glass chat input of mascot mode. It shares `layoutId` between the centred stage and the
 * docked chat view, so it glides from under the mascot to the foot of the thread.
 * On first appearance it unfolds out of the mascot (scale from a small pill, content fades in last).
 */
export const MascotComposer = React.forwardRef<HTMLTextAreaElement, {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  busy: boolean;
  onFocusChange?: (focused: boolean) => void;
  onEscape?: () => void;
  className?: string;
  emerge?: boolean;
  attachment?: File | null;
  onAttach?: (f: File | null) => void;
}>(function MascotComposer({ value, onChange, onSend, busy, onFocusChange, onEscape, className, emerge, attachment, onAttach }, ref) {
  const drop = useFileDrop((f) => { onAttach?.(f); local.current?.focus(); });
  const canSend = (!!value.trim() || !!attachment) && !busy;
  const reduce = useReducedMotion();
  const local = React.useRef<HTMLTextAreaElement | null>(null);
  React.useImperativeHandle(ref, () => local.current as HTMLTextAreaElement);

  React.useEffect(() => {
    const el = local.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  return (
    <motion.form
      layoutId="mascot-composer"
      className={cn(
        "relative flex w-full origin-top flex-col gap-1 rounded-[22px] border border-white/80 bg-white/70 p-2 pl-4 shadow-[0_10px_40px_rgb(23_52_71/0.12),inset_0_1px_0_rgb(255_255_255/0.9)] backdrop-blur-xl focus-within:border-teal-700/40 focus-within:ring-4 focus-within:ring-teal-700/10",
        drop.over && "border-teal-700/50 ring-4 ring-teal-700/15",
        className,
      )}
      {...drop.props}
      initial={emerge && !reduce ? { opacity: 0, scaleX: 0.14, scaleY: 0.5, y: -64 } : false}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1, y: 0 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scaleX: 0.14, scaleY: 0.5, y: -64, transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
      transition={{ type: "spring", stiffness: 300, damping: 28, mass: 0.8 }}
      onSubmit={(e) => { e.preventDefault(); if (canSend) onSend(); }}
    >
      {drop.over && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[inherit] bg-teal-50/90 text-xs font-medium text-teal-800">{ATTACH_COPY.dropHint}</div>}
      {attachment && <div className="pt-1"><AttachmentChip name={attachment.name} size={attachment.size} onRemove={() => onAttach?.(null)} /></div>}
      <motion.div
        className="flex min-w-0 flex-1 items-end gap-2"
        initial={emerge && !reduce ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={{ delay: emerge ? 0.12 : 0, duration: 0.2 }}
      >
        {onAttach && <AttachButton onFile={(f) => { onAttach(f); local.current?.focus(); }} disabled={busy} className="-ml-2 size-10" />}
        <label htmlFor="mascot-input" className="sr-only">{ASSISTANT_COPY.inputLabel}</label>
        <textarea
          id="mascot-input"
          ref={local}
          rows={1}
          value={value}
          maxLength={2000}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (canSend) onSend(); }
            if (e.key === "Escape") onEscape?.();
          }}
          placeholder={attachment ? ATTACH_COPY.placeholder : MASCOT_COPY.inputPlaceholder}
          className="max-h-40 min-h-10 flex-1 resize-none bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-3"
        />
        <motion.button
          type="submit"
          disabled={!canSend}
          aria-label={ASSISTANT_COPY.sendLabel}
          whileTap={{ scale: 0.9 }}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-navy text-white shadow-[0_4px_14px_rgb(23_52_71/0.3)] transition-[background-color,opacity] hover:bg-teal-700 disabled:opacity-40"
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <ArrowUp className="size-4" aria-hidden />}
        </motion.button>
      </motion.div>
    </motion.form>
  );
});
