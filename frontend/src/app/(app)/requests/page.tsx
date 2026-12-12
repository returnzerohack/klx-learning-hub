"use client";

import * as React from "react";
import Link from "next/link";
import { Check, CircleDot, Library, X } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/misc";
import { Label, Textarea, FieldError } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { ErrorState, MethodNote } from "@/components/data/states";
import { KeyValue } from "@/components/data/metric";
import { fmtDate, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Req {
  request_id: string; requester: string; item_type: string; title: string | null; cost_eur: number; duration_hours: number | null;
  justification: string; cost_centre: string | null; request_date: string | null; paid: boolean; state: string; current_stage: string | null;
  stages: string[]; decided: string[]; decisions: { sequence: number; role: string; decision: string; decision_date: string | null; actor: string; comment: string | null }[]; source: string;
}
type Tab = "mine" | "Pending" | "Approved" | "Rejected" | "all";

const STATE_TONE: Record<string, "warn" | "ok" | "crit"> = { Pending: "warn", Approved: "ok", Rejected: "crit" };

export default function RequestsPage() {
  const { user, refreshNotifications } = useShell();
  const approver = user.role !== "Employee";
  const [tab, setTab] = React.useState<Tab>(approver ? "mine" : "all");
  const list = useApi<Req[]>(tab === "mine" ? "/api/requests?actionable=true" : tab === "all" ? "/api/requests" : `/api/requests?state=${tab}`);
  const allReqs = useApi<Req[]>("/api/requests");
  const [open, setOpen] = React.useState<Req | null>(null);

  const counts = (s: string) => (allReqs.data || []).filter((r) => r.state === s).length;
  const columns: ColumnDef<Req, unknown>[] = [
    { header: "Request", accessorKey: "title", cell: ({ row: { original: r } }) => <div className="max-w-xs"><p className="font-medium text-ink">{r.title || r.request_id}</p><p className="text-2xs text-ink-2">{r.request_id}, {fmtDate(r.request_date)}</p></div> },
    ...(approver ? [{ header: "Employee", accessorKey: "requester" } as ColumnDef<Req, unknown>] : []),
    { header: "Cost", accessorKey: "cost_eur", meta: { align: "right" }, cell: ({ getValue }) => `${fmtNum(getValue() as number, 2)} EUR` },
    { header: "Stage", id: "stage", cell: ({ row: { original: r } }) => <Stages r={r} compact /> },
    { header: "Status", accessorKey: "state", cell: ({ row: { original: r } }) => <Badge tone={STATE_TONE[r.state] || "neutral"}>{r.state}{r.state === "Pending" && r.current_stage ? `, ${r.current_stage}` : ""}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title={user.role === "Employee" ? "Training requests" : user.role === "Finance" ? "Paid approvals" : "Approvals"}
        description={user.role === "Employee" ? "Your requests and where they are. Every request goes to your manager, then Training, then Finance when it costs money."
          : user.role === "Finance" ? "Paid requests that reached the Finance stage, after the manager and Training approved." : "Decide requests waiting at your stage: Manager, then Training, then Finance for paid requests. A rejection ends the request."}
        actions={user.role === "Employee" && <Button asChild variant="primary"><Link href="/catalogue"><Library /> Request from the catalogue</Link></Button>}
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <Segmented label="Request filter" value={tab} onChange={setTab} options={[
            ...(approver ? [{ value: "mine" as Tab, label: "Awaiting me" }] : []),
            { value: "Pending", label: "Pending", count: counts("Pending") },
            { value: "Approved", label: "Approved", count: counts("Approved") },
            { value: "Rejected", label: "Rejected", count: counts("Rejected") },
            { value: "all", label: "All" },
          ]} />
          <p className="text-2xs text-ink-2">Select a request to see its timeline and decide.</p>
        </div>
        <ErrorState error={list.error} onRetry={list.reload} className="mx-5 mb-3" />
        <DataTable columns={columns} data={list.data || []} loading={list.loading} rowKey={(r) => r.request_id} onRowClick={setOpen}
          empty={tab === "mine" ? "Nothing is waiting for your decision." : "No requests in this view."} caption="Training requests" />
      </Card>
      <RequestSheet req={open} onClose={() => setOpen(null)} canDecide={approver && !!open && open.state === "Pending" && open.current_stage === user.role}
        onDecided={() => { list.reload(); allReqs.reload(); refreshNotifications(); setOpen(null); }} />
    </>
  );
}

function Stages({ r, compact }: { r: Req; compact?: boolean }) {
  const steps = ["Request", ...r.stages, "Assignment"];
  return (
    <ol className={cn("flex items-center", compact ? "gap-1" : "flex-col items-stretch gap-0")} aria-label="Approval timeline">
      {steps.map((s, i) => {
        const d = r.decisions.find((x) => x.role === s);
        const isReq = s === "Request";
        const isAsg = s === "Assignment";
        const done = isReq || d?.decision === "Approved" || (isAsg && r.state === "Approved");
        const rejected = d?.decision === "Rejected";
        const current = r.state === "Pending" && r.current_stage === s;
        const dot = cn("grid size-5 shrink-0 place-items-center rounded-full border", rejected ? "border-crit bg-crit-50 text-crit-700" : done ? "border-ok bg-ok-50 text-ok-700" : current ? "border-warn-600 bg-warn-50 text-warn-700" : "border-line-strong bg-surface text-ink-3");
        const icon = rejected ? <X className="size-3" /> : done ? <Check className="size-3" /> : <CircleDot className="size-3" />;
        if (compact) return <li key={s} title={`${s}${d ? `: ${d.decision}` : current ? ": waiting" : ""}`} className="flex items-center gap-1">{i > 0 && <span className="h-px w-2 bg-line-strong" aria-hidden />}<span className={dot}>{icon}</span><span className="sr-only">{s}</span></li>;
        return (
          <li key={s} className="relative flex gap-3 pb-4 last:pb-0">
            {i < steps.length - 1 && <span className="absolute left-[9px] top-5 h-full w-px bg-line" aria-hidden />}
            <span className={cn(dot, "relative z-10")}>{icon}</span>
            <div className="min-w-0 text-xs">
              <p className="font-medium text-ink">{isReq ? "Employee request" : isAsg ? "Assignment" : `${s} approval`}{current && <span className="ml-1.5 text-warn-700">waiting</span>}</p>
              <p className="text-2xs text-ink-2">
                {isReq ? `Submitted ${fmtDate(r.request_date)} by ${r.requester}` : isAsg ? (r.state === "Approved" ? "Approved requests become an assignment" : "Created once every stage approves")
                  : d ? `${d.decision} ${fmtDate(d.decision_date)} by ${d.actor}` : current ? "Decision pending" : rejected ? "" : "Not reached"}
              </p>
              {d?.comment && <p className="mt-0.5 rounded bg-subtle px-2 py-1 text-2xs text-ink">“{d.comment}”</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function RequestSheet({ req, onClose, canDecide, onDecided }: { req: Req | null; onClose: () => void; canDecide: boolean; onDecided: () => void }) {
  const [comment, setComment] = React.useState("");
  const [err, setErr] = React.useState<string | null>(null);
  const act = useAction();
  React.useEffect(() => { setComment(""); setErr(null); }, [req]);
  const decide = (decision: "Approved" | "Rejected") => {
    if (decision === "Rejected" && comment.trim().length < 5) {
      setErr("Explain the rejection in a comment (at least 5 characters).");
      return;
    }
    act.run(async () => {
      const r = await api<{ state: string; current_stage: string | null }>(`/api/requests/${req!.request_id}/decision`, { body: { decision, comment: comment || null } });
      onDecided();
      return r;
    }, (r) => `${req!.request_id} ${decision.toLowerCase()}. ${r.state === "Pending" ? `Now waiting for ${r.current_stage}.` : `Final state: ${r.state}.`}`);
  };
  return (
    <Sheet open={!!req} onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        {req && (
          <>
            <SheetHeader>
              <SheetTitle>{req.title || req.request_id}</SheetTitle>
              <SheetDescription>{req.request_id}, <Badge tone={STATE_TONE[req.state] || "neutral"}>{req.state}</Badge></SheetDescription>
            </SheetHeader>
            <SheetBody className="space-y-5">
              <KeyValue items={[
                ["Employee", req.requester], ["Training", req.title || "–"], ["Type", req.item_type],
                ["Cost", `${fmtNum(req.cost_eur, 2)} EUR${req.paid ? " (paid: Finance stage applies)" : " (free)"}`],
                ["Duration", req.duration_hours ? `${fmtNum(req.duration_hours, 1)} h` : "–"], ["Cost centre", req.cost_centre || "–"],
                ["Business justification", req.justification],
              ]} />
              <div><p className="mb-2 text-xs font-semibold text-ink">Status timeline and approval history</p><Stages r={req} /></div>
              {req.source === "seed" && <MethodNote>Seeded approval history records the approving role, not the individual approver.</MethodNote>}
              {canDecide && (
                <div className="space-y-2 rounded-[var(--radius-card)] border border-line p-4">
                  <Label htmlFor="decision-comment">Comment {`(required to reject)`}</Label>
                  <Textarea id="decision-comment" value={comment} onChange={(e) => { setComment(e.target.value); setErr(null); }} aria-invalid={!!err} />
                  <FieldError>{err}</FieldError>
                  <div className="flex justify-end gap-2">
                    <Button variant="danger" onClick={() => decide("Rejected")} loading={act.busy}><X /> Reject</Button>
                    <Button variant="primary" onClick={() => decide("Approved")} loading={act.busy}><Check /> Approve</Button>
                  </div>
                  <p className="text-2xs text-ink-2">The requester and the next stage are notified; the decision is audited.</p>
                </div>
              )}
            </SheetBody>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
