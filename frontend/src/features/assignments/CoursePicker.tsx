"use client";

import * as React from "react";
import { X } from "lucide-react";
import { useApi, useDebounced } from "@/hooks/use-api";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { Course, Page } from "@/types/api";

/** Search-as-you-type picker over active catalogue courses.
 *  `inline` renders results in the flow instead of a floating list (for use inside scrolling dialogs). */
export function CoursePicker({ value, onChange, inline, id = "course" }: {
  value: Course | null;
  onChange: (c: Course | null) => void;
  inline?: boolean;
  id?: string;
}) {
  const [q, setQ] = React.useState("");
  const dq = useDebounced(q, 200);
  const res = useApi<Page<Course>>(dq.length >= 2 ? `/api/catalogue?active=true&limit=8&q=${encodeURIComponent(dq)}` : null);
  if (value) return (
    <div className="flex h-9 items-center justify-between gap-2 rounded-[var(--radius-control)] border border-line-strong px-3 text-sm">
      <span className="truncate">{value.title} <span className="text-ink-2">({value.course_id})</span></span>
      <button type="button" onClick={() => onChange(null)} aria-label="Clear course" className="text-ink-2 hover:text-ink"><X className="size-4" /></button>
    </div>
  );
  const searched = dq.length >= 2 && !res.loading && res.data;
  return (
    <div className="relative">
      <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search active courses" autoComplete="off" />
      {dq.length >= 2 && !!res.data?.items.length && (
        <ul
          className={cn(
            "max-h-64 w-full overflow-y-auto rounded-[var(--radius-control)] border border-line bg-surface p-1",
            inline ? "mt-2" : "absolute z-20 mt-1 shadow-[var(--shadow-pop)]",
          )}
          role="listbox"
        >
          {res.data.items.map((c) => (
            <li key={c.course_id}>
              <button type="button" className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-subtle" onClick={() => { onChange(c); setQ(""); }}>
                {c.title} <span className="text-2xs text-ink-2">{c.provider}, {c.course_id}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {searched && !res.data!.items.length && <p className="mt-1.5 text-2xs text-ink-2">No active course matches “{dq}”.</p>}
    </div>
  );
}
