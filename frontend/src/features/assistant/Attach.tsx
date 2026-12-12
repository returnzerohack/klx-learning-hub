"use client";

import * as React from "react";
import { FileSpreadsheet, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ATTACH_COPY as C } from "./copy";

const OK = /\.(csv|txt|xlsx|xlsm)$/i;
const MAX = 8 * 1024 * 1024;

export function fmtSize(n: number) {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Returns the file when it is a CSV/Excel under the size limit, otherwise explains why not. */
export function acceptFile(f: File | null | undefined): File | null {
  if (!f) return null;
  if (!OK.test(f.name)) { toast.error(C.wrongType); return null; }
  if (f.size > MAX) { toast.error(C.tooBig); return null; }
  return f;
}

export function AttachButton({ onFile, className, disabled }: { onFile: (f: File) => void; className?: string; disabled?: boolean }) {
  const ref = React.useRef<HTMLInputElement | null>(null);
  return (
    <>
      <input ref={ref} type="file" accept={C.accept} className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => { const f = acceptFile(e.target.files?.[0]); if (f) onFile(f); e.target.value = ""; }} />
      <button type="button" onClick={() => ref.current?.click()} disabled={disabled} aria-label={C.button} title={C.button}
        className={cn("grid size-9 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-subtle hover:text-ink disabled:opacity-40", className)}>
        <Paperclip className="size-4" aria-hidden />
      </button>
    </>
  );
}

export function AttachmentChip({ name, size, onRemove, className }: { name: string; size: number; onRemove?: () => void; className?: string }) {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full border border-teal-700/25 bg-teal-50 px-2.5 py-1 text-2xs text-teal-800", className)}>
      <FileSpreadsheet className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate font-medium">{name}</span>
      <span className="shrink-0 text-teal-800/70">{fmtSize(size)}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={C.remove(name)} className="-mr-1 grid size-4 place-items-center rounded-full hover:bg-teal-100">
          <X className="size-3" aria-hidden />
        </button>
      )}
    </span>
  );
}

/** Drag-and-drop target for a whole composer area. */
export function useFileDrop(onFile: (f: File) => void) {
  const [over, setOver] = React.useState(false);
  const depth = React.useRef(0);
  const has = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  return {
    over,
    props: {
      onDragEnter: (e: React.DragEvent) => { if (!has(e)) return; e.preventDefault(); depth.current += 1; setOver(true); },
      onDragOver: (e: React.DragEvent) => { if (has(e)) e.preventDefault(); },
      onDragLeave: () => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); },
      onDrop: (e: React.DragEvent) => {
        if (!has(e)) return;
        e.preventDefault(); depth.current = 0; setOver(false);
        const f = acceptFile(e.dataTransfer.files?.[0]);
        if (f) onFile(f);
      },
    },
  };
}
