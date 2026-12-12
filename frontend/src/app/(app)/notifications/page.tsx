"use client";

import { BellOff, CheckCheck } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/data/states";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Notification } from "@/types/api";

const KIND: Record<string, string> = {
  mandatory_assignment: "Mandatory assignment", recommendation: "Recommendation", risk_transition: "Compliance change", approval_pending: "Approval needed",
  request_approved: "Request approved", request_rejected: "Request rejected", manager_reminder: "Reminder", certification_validated: "Certification validated",
  certification_rejected: "Certification rejected", compliance_escalation: "Compliance follow-up", certification_renewal: "Renewal reminder",
};

export default function NotificationsPage() {
  const { refreshNotifications } = useShell();
  const list = useApi<{ unread: number; items: Notification[] }>("/api/notifications");
  const act = useAction();
  const read = (id?: number) => act.run(async () => { await api(id ? `/api/notifications/${id}/read` : "/api/notifications/read-all", { method: "POST" }); list.reload(); refreshNotifications(); return true; });
  return (
    <>
      <PageHeader title="Notifications" description="In-application notifications for this session's role. The first data load created none; each later event notifies once."
        actions={list.data && list.data.unread > 0 && <Button variant="secondary" onClick={() => read()}><CheckCheck /> Mark all as read</Button>} />
      <ErrorState error={list.error} className="mb-4" />
      {list.loading && !list.data ? <LoadingBlock rows={6} /> : list.data && (list.data.items.length ? (
        <Card className="divide-y divide-line overflow-hidden">
          {list.data.items.map((n) => (
            <div key={n.id} className={cn("flex items-start gap-4 px-5 py-3.5", !n.read && "bg-teal-50/40")}>
              <span className={cn("mt-2 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-teal")} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><Badge tone="neutral">{KIND[n.kind] || n.kind}</Badge><span className="text-2xs text-ink-2">{fmtDateTime(n.created_at + "Z")}</span></div>
                <p className={cn("mt-1 text-sm", !n.read && "font-semibold")}>{n.title}</p>
                {n.body && <p className="text-xs text-ink-2">{n.body}</p>}
              </div>
              {!n.read && <Button size="sm" variant="ghost" onClick={() => read(n.id)}>Mark as read</Button>}
            </div>
          ))}
        </Card>
      ) : <EmptyState icon={BellOff} title="No notifications yet">You are notified about new assignments, recommendations, approvals and compliance changes.</EmptyState>)}
    </>
  );
}
