"use client";

import * as React from "react";
import { CircleAlert, Clock, Info, ShieldCheck, Send } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox, Segmented } from "@/components/ui/misc";
import { Textarea, Label } from "@/components/ui/input";
import { ErrorState, LoadingBlock, Notice } from "@/components/data/states";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Plan, PlanAction } from "@/types/api";

const FIND = { critical: { icon: CircleAlert, cls: "text-crit-700" }, warning: { icon: Clock, cls: "text-warn-700" }, info: { icon: Info, cls: "text-info" } };

export function PlanDialog({ open, onOpenChange, horizon, setHorizon, onDone }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  horizon: number;
  setHorizon: (h: number) => void;
  onDone: () => void;
}) {
  const { user, refreshNotifications } = useShell();
  const plan = useApi<Plan>(open ? `/api/compliance/plan?horizon=${horizon}` : null);
  const canApprove = user.role === "Manager" || user.role === "Training";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Remediation plan</DialogTitle>
          <DialogDescription>Review each proposed action and its recipients. Nothing is sent until you approve it, and every approval is recorded in the audit trail.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented size="sm" label="Horizon" value={String(horizon)} onChange={(v) => setHorizon(Number(v))}
              options={[{ value: "15", label: "15 days" }, { value: "30", label: "30 days" }, { value: "60", label: "60 days" }, { value: "90", label: "90 days" }]} />
            {plan.data && <span className="text-2xs text-ink-2">Computed from deadlines as of {fmtDate(plan.data.reference_date)}</span>}
          </div>
          <ErrorState error={plan.error} onRetry={plan.reload} />
          {plan.loading && !plan.data ? <LoadingBlock rows={6} /> : plan.data && (
            <>
              <ul className="space-y-1.5">
                {plan.data.findings.map((f, i) => {
                  const m = FIND[f.tone] || FIND.info;
                  const Icon = m.icon;
                  return <li key={i} className="flex items-start gap-2 text-sm"><Icon className={cn("mt-0.5 size-4 shrink-0", m.cls)} aria-hidden />{f.text}</li>;
                })}
                {!plan.data.findings.length && <li className="text-sm text-ink-2">No obligation falls due within this horizon.</li>}
              </ul>
              {!canApprove && <Notice tone="info">Your manager or the Training team reviews and approves follow-up actions. You can act on your own items from My learning.</Notice>}
              {plan.data.actions.map((a) => (
                <ActionCard key={a.id + horizon} action={a} horizon={horizon} onDone={() => { plan.reload(); refreshNotifications(); onDone(); }} />
              ))}
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <p className="mr-auto flex items-center gap-1.5 text-2xs text-ink-2"><ShieldCheck className="size-3.5 text-teal-700" aria-hidden /> The server recomputes the plan on approval; recipients outside your scope can never be added.</p>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ActionCard({ action, horizon, onDone }: { action: PlanAction; horizon: number; onDone: () => void }) {
  const [picked, setPicked] = React.useState<Set<string>>(() => new Set(action.recipients.map((r) => r.person_id)));
  const [note, setNote] = React.useState("");
  const [confirm, setConfirm] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const act = useAction();
  const all = picked.size === action.recipients.length;
  const count = action.recipients_truncated && all ? action.recipient_count : picked.size;

  const approve = () =>
    act.run(async () => {
      const r = await api<{ executed: number; skipped: { name: string; reason: string }[]; message: string }>("/api/compliance/plan/approve", {
        body: { action_id: action.id, horizon, person_ids: action.recipients_truncated && all ? null : [...picked], note: note || null },
      });
      setDone(`${r.message}${r.skipped.length ? ` ${r.skipped.length} skipped (no active manager).` : ""}`);
      setConfirm(false);
      onDone();
      return r;
    }, (r) => `Approved: ${r.executed} notification(s) created.`);

  return (
    <section className="rounded-[var(--radius-card)] border border-line">
      <div className="border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">{action.label}</h3>
        <p className="text-xs text-ink-2">{action.detail}</p>
        <p className="mt-1 text-2xs text-ink-2">Effect: {action.effect}</p>
      </div>
      <div className="max-h-56 overflow-y-auto px-4 py-2">
        <label className="flex items-center gap-2 border-b border-line py-1.5 text-xs font-medium">
          <Checkbox checked={all ? true : picked.size ? "indeterminate" : false}
            onCheckedChange={(v) => setPicked(v ? new Set(action.recipients.map((r) => r.person_id)) : new Set())} aria-label="Select all recipients" />
          {action.recipient_count.toLocaleString("en-GB")} employee{action.recipient_count === 1 ? "" : "s"}
          {action.manager_count !== undefined && <span className="font-normal text-ink-2">across {action.manager_count} manager{action.manager_count === 1 ? "" : "s"}</span>}
        </label>
        <ul>
          {action.recipients.map((r) => (
            <li key={r.person_id}>
              <label className="flex items-center gap-2 py-1.5 text-xs">
                <Checkbox checked={picked.has(r.person_id)} onCheckedChange={(v) => {
                  const n = new Set(picked);
                  if (v) n.add(r.person_id); else n.delete(r.person_id);
                  setPicked(n);
                }} aria-label={`Include ${r.name}`} />
                <span className="min-w-0 flex-1 truncate">{r.name}<span className="ml-1.5 text-ink-2">{r.bu}{action.id === "notify_managers" ? `, manager ${r.manager || "none"}` : ""}</span></span>
                <span className="tnum shrink-0 text-2xs text-ink-2">{r.items} item{r.items === 1 ? "" : "s"}, next {fmtDate(r.next_deadline, { short: true })}</span>
              </label>
            </li>
          ))}
        </ul>
        {action.recipients_truncated && <p className="py-1.5 text-2xs text-ink-2">Showing the first {action.recipients.length}; keep everyone selected to include all {action.recipient_count}.</p>}
      </div>
      <div className="space-y-2 border-t border-line px-4 py-3">
        <Label htmlFor={`note-${action.id}`}>Note for recipients (optional)</Label>
        <Textarea id={`note-${action.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="min-h-14" placeholder="Added to each notification" />
        {done && <Notice tone="ok">{done}</Notice>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {confirm ? (
            <>
              <span className="mr-auto text-xs font-medium text-ink">Send {count.toLocaleString("en-GB")} notification{count === 1 ? "" : "s"} now?</span>
              <Button variant="secondary" size="sm" onClick={() => setConfirm(false)}>Cancel</Button>
              <Button variant="primary" size="sm" loading={act.busy} onClick={approve}><Send /> Confirm and send</Button>
            </>
          ) : (
            <Button variant="primary" size="sm" disabled={!picked.size} onClick={() => setConfirm(true)}>Approve action</Button>
          )}
        </div>
      </div>
    </section>
  );
}
