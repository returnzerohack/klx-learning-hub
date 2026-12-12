"use client";

import * as React from "react";
import { Eye, EyeOff, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Password input with a show/hide toggle and a Caps Lock warning. */
export function PasswordField({ className, id, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const [show, setShow] = React.useState(false);
  const [caps, setCaps] = React.useState(false);
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);
  return (
    <div>
      <div className="relative">
        <Input id={id} type={show ? "text" : "password"} className={cn("h-10 pr-10", className)} onKeyDown={onKey} onKeyUp={onKey}
          onBlur={() => setCaps(false)} spellCheck={false} autoCapitalize="none" {...props} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}
          aria-controls={id} className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-[var(--radius-control)] text-ink-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/25">
          {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        </button>
      </div>
      {caps && (
        <p className="mt-1 flex items-center gap-1 text-2xs font-medium text-warn-700" role="status">
          <TriangleAlert className="size-3" aria-hidden /> Caps Lock is on
        </p>
      )}
    </div>
  );
}
