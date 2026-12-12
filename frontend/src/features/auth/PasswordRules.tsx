"use client";

import { Check, Circle } from "lucide-react";
import { cn } from "@/lib/utils";
import { passwordChecks, passwordScore, SCORE_LABEL } from "./lib";

const BAR = ["bg-line", "bg-crit-700", "bg-warn", "bg-teal", "bg-ok-700"];

/** Strength meter plus the rules, ticked as they're met. */
export function PasswordRules({ password, email, min = 12, id }: { password: string; email?: string; min?: number; id?: string }) {
  const score = passwordScore(password);
  const checks = passwordChecks(password, email, min);
  return (
    <div id={id} className="space-y-2" aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1" aria-hidden>
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i <= score ? BAR[score] : "bg-line")} />
          ))}
        </div>
        <span className="w-16 text-right text-2xs font-medium text-ink-2">{password ? SCORE_LABEL[score] : ""}</span>
      </div>
      <ul className="space-y-1">
        {checks.map((c) => (
          <li key={c.id} className={cn("flex items-center gap-1.5 text-2xs", c.ok ? "text-ok-700" : "text-ink-2")}>
            {c.ok ? <Check className="size-3" aria-hidden /> : <Circle className="size-3" aria-hidden />}
            {c.label}
            <span className="sr-only">{c.ok ? " (met)" : " (not met)"}</span>
          </li>
        ))}
      </ul>
      <p className="text-2xs text-ink-3">Tip: a few unrelated words make a long password that is easy to remember.</p>
    </div>
  );
}
