"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check, CircleAlert, ClipboardCheck, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/services/http";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ActionResult, AssistantAction } from "@/types/api";
import { useAssistant } from "./AssistantProvider";
import type { ActionOutcome, ChatMessage } from "./store";
import { ACTION_COPY as A } from "./copy";

/**
 * Cards for the actions the assistant prepared. Nothing runs until the user presses Confirm;
 * the server then applies the same permission checks as the regular screens.
 */
export function ActionCards({ msg, actions }: { msg: ChatMessage; actions: AssistantAction[] }) {
  const { recordAction } = useAssistant();
  const [busyAll, setBusyAll] = React.useState(false);
  const runners = React.useRef<Record<number, () => Promise<void>>>({});
  const open = actions.map((_, i) => i).filter((i) => !msg.actionState?.[i]);

  const confirmAll = async () => {
    setBusyAll(true);
    for (const i of open) await runners.current[i]?.();
    setBusyAll(false);
  };

  return (
    <section aria-label={A.sectionLabel} className="mt-3 space-y-2">
      {actions.map((a, i) => (
        <ActionCard key={i} action={a} outcome={msg.actionState?.[i]}
          register={(fn) => { runners.current[i] = fn; }}
          onOutcome={(o) => recordAction(msg.id, i, o)} />
      ))}
      {open.length > 1 && (
        <div className="flex justify-end">
          <Button size="sm" variant="primary" onClick={confirmAll} loading={busyAll}>
            {!busyAll && <ClipboardCheck />} {A.confirmAll(open.length)}
          </Button>
        </div>
      )}
    </section>
  );
}

function ActionCard({ action, outcome, onOutcome, register }: {
  action: AssistantAction; outcome?: ActionOutcome; onOutcome: (o: ActionOutcome) => void; register: (run: () => Promise<void>) => void;
}) {
  const [params, setParams] = React.useState<Record<string, unknown>>(action.params);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const set = (k: string, v: unknown) => setParams((p) => ({ ...p, [k]: v }));
  const mandatory = params.type === "Mandatory";
  const id = React.useId();

  const run = React.useCallback(async () => {
    if (action.kind === "assign" && params.type === "Mandatory" && !params.target_date) {
      setError(A.needDate);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<ActionResult>("/api/ai/actions/execute", { body: { kind: action.kind, params } });
      onOutcome({ status: "done", message: res.message, href: res.href });
      toast.success(res.message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [action.kind, params, onOutcome]);

  React.useEffect(() => { if (!outcome) register(run); }, [outcome, register, run]);

  if (outcome) {
    const done = outcome.status === "done";
    return (
      <div className={cn("flex items-center gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-xs",
        done ? "border-ok/30 bg-ok-50 text-ok-700" : "border-line bg-subtle text-ink-2")}>
        {done ? <Check className="size-4 shrink-0" aria-hidden /> : <Undo2 className="size-4 shrink-0" aria-hidden />}
        <span className="min-w-0 flex-1"><span className="font-medium">{action.title}</span> · {outcome.message}</span>
        {done && outcome.href && (
          <Link href={outcome.href} className="inline-flex shrink-0 items-center gap-1 font-medium text-teal-700 hover:underline">
            {A.open} <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className={cn("rounded-[var(--radius-control)] border bg-surface px-3 py-2.5 shadow-[var(--shadow-card)]",
      action.tone === "danger" ? "border-crit/30" : "border-teal-700/30")}
      onClick={(e) => e.stopPropagation()}>
      <p className="text-2xs font-semibold uppercase tracking-wide text-teal-700">{A.kind[action.kind]}</p>
      <p className="text-sm font-medium text-ink">{action.title}</p>
      <p className="text-xs text-ink-2">{action.detail}</p>

      {action.editable.length > 0 && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          {action.editable.includes("type") && (
            <div role="radiogroup" aria-label={A.typeLabel} className="inline-flex h-8 rounded-[var(--radius-control)] border border-line-strong p-0.5 text-xs">
              {(["Mandatory", "Recommendation"] as const).map((t) => (
                <button key={t} type="button" role="radio" aria-checked={params.type === t} onClick={() => set("type", t)}
                  className={cn("rounded px-2.5", params.type === t ? "bg-teal-700 text-white" : "text-ink-2 hover:text-ink")}>
                  {A.types[t]}
                </button>
              ))}
            </div>
          )}
          {action.editable.includes("target_date") && mandatory && (
            <label className="flex items-center gap-1.5 text-xs text-ink-2" htmlFor={`${id}-date`}>
              {A.dateLabel}
              <Input id={`${id}-date`} type="date" className="h-8 w-40" value={(params.target_date as string) || ""}
                onChange={(e) => set("target_date", e.target.value)} />
            </label>
          )}
          {(action.editable.includes("comment") || action.editable.includes("note")) && (
            <Input aria-label={A.noteLabel} placeholder={A.notePlaceholder} className="h-8 min-w-48 flex-1" maxLength={500}
              value={(params[action.editable.includes("comment") ? "comment" : "note"] as string) || ""}
              onChange={(e) => set(action.editable.includes("comment") ? "comment" : "note", e.target.value)} />
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 flex items-start gap-1.5 text-xs text-crit-700">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {error}
        </p>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <Button size="sm" variant={action.tone === "danger" ? "danger" : "primary"} onClick={run} loading={busy}>
          {!busy && <Check />} {A.confirm}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onOutcome({ status: "dismissed", message: A.dismissed })} disabled={busy}>
          <X /> {A.dismiss}
        </Button>
        <span className="ml-auto text-2xs text-ink-3">{A.safety}</span>
      </div>
    </div>
  );
}
