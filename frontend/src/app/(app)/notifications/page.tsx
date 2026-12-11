"use client";

import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Button, Empty, ErrorText, Loading, PageHeader } from "@/components/ui";

interface N { id: number; kind: string; title: string; body: string; created_at: string; read: boolean }
const KIND: Record<string, string> = {
  mandatory_assignment: "Mandatory assignment", recommendation: "Recommendation", risk_transition: "Compliance change",
  approval_pending: "Approval needed", request_approved: "Request approved", request_rejected: "Request rejected",
  manager_reminder: "Reminder", certification_validated: "Certification validated", certification_rejected: "Certification rejected",
};

export default function Notifications() {
  const { refreshBadge } = useShell();
  const { data, error, loading, reload } = useApi<{ unread: number; items: N[] }>("/api/notifications");
  const act = useAction();
  const read = (id?: number) => act.run(async () => {
    await api(id ? `/api/notifications/${id}/read` : "/api/notifications/read-all", { method: "POST" });
    reload(); refreshBadge();
    return true;
  });
  return (
    <>
      <PageHeader title="Notifications" intro="In-application notifications for this session's role. The first data load created none; each later event notifies once."
        actions={data && data.unread > 0 && <Button onClick={() => read()}>Mark all as read</Button>} />
      <ErrorText error={error} />
      {loading && !data ? <Loading /> : data && (
        data.items.length ? (
          <ul className="divide-y divide-rule rounded-[10px] border border-rule bg-surface">
            {data.items.map((n) => (
              <li key={n.id} className={`flex items-start justify-between gap-4 px-4 py-3 ${n.read ? "" : "border-l-4 border-l-teal"}`}>
                <div>
                  <div className="text-xs text-muted">{KIND[n.kind] || n.kind}, {new Date(n.created_at + "Z").toLocaleString("en-GB")}</div>
                  <div className={n.read ? "" : "font-semibold"}>{n.title}</div>
                  {n.body && <div className="text-sm text-muted">{n.body}</div>}
                </div>
                {!n.read && <Button size="sm" variant="ghost" onClick={() => read(n.id)}>Mark as read</Button>}
              </li>
            ))}
          </ul>
        ) : <Empty>No notifications yet. You will be notified about new assignments, recommendations, approvals and compliance changes.</Empty>
      )}
    </>
  );
}
