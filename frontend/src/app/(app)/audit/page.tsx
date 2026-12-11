"use client";

import { useMemo, useState } from "react";
import { download } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Button, Empty, ErrorText, Loading, Notice, PageHeader, Panel, Select } from "@/components/ui";

interface Ev { id: number; ts: string; actor: string; actor_role: string | null; action: string; entity_type: string | null; entity_id: string | null; subject: string | null; before: unknown; after: unknown; source_file: string | null; source_row: number | null; details: unknown }

const short = (v: unknown) => (v === null || v === undefined ? "" : JSON.stringify(v).slice(0, 220));

export default function Audit() {
  const { user } = useShell();
  const [action, setAction] = useState("");
  const [offset, setOffset] = useState(0);
  const url = useMemo(() => `/api/audit?limit=100&offset=${offset}${action ? `&action=${action}` : ""}`, [action, offset]);
  const { data, error, loading } = useApi<{ items: Ev[] }>(url);
  const act = useAction();
  const exp = (kind: string) => act.run(() => download(`/api/exports/${kind}.csv`, `klx_${kind}.csv`).then(() => true), "Export downloaded. It contains only records in your scope and no names, birth dates or gender.");
  return (
    <>
      <PageHeader
        title={user.role === "Training" ? "Audit trail and exports" : user.role === "Manager" ? "History and exports" : "My history"}
        intro="Every import, movement, synchronization, assignment, decision, notification, reminder and parameter change, with actor, time, source and before/after values. Recalculation never deletes events."
      />
      {act.message && <div className="mb-4"><Notice kind={act.message.kind}>{act.message.text}</Notice></div>}
      {user.role !== "Finance" && (
        <Panel title="Exports for your scope" className="mb-5">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => exp("employees")}>Employee compliance</Button>
            <Button onClick={() => exp("obligations")}>Obligations with evidence</Button>
            <Button onClick={() => exp("learning")}>Learning activity</Button>
            <Button onClick={() => exp("paths")}>Learning paths</Button>
          </div>
        </Panel>
      )}
      <div className="mb-3 flex gap-2">
        <Select value={action} onChange={(e) => { setAction(e.target.value); setOffset(0); }} aria-label="Event type">
          <option value="">All events</option>
          {["import", "movement", "ifcam", "assignment", "recommendation", "request", "certification", "catalogue", "config", "notification", "reminder", "export", "ai", "session", "path"].map((a) => <option key={a} value={a}>{a}</option>)}
        </Select>
      </div>
      <ErrorText error={error} />
      {loading && !data ? <Loading what="events" /> : data && (
        <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
          <table className="ledger">
            <thead><tr><th>When</th><th>Actor</th><th>Event</th><th>Entity</th><th>Before</th><th>After or details</th><th>Source</th></tr></thead>
            <tbody>
              {data.items.map((e) => (
                <tr key={e.id}>
                  <td className="tnum whitespace-nowrap text-xs">{new Date(e.ts + "Z").toLocaleString("en-GB")}</td>
                  <td className="text-xs">{e.actor}<div className="text-muted">{e.actor_role}</div></td>
                  <td className="text-xs font-medium">{e.action}</td>
                  <td className="text-xs">{e.entity_type} {e.entity_id}{e.subject ? <div className="text-muted">{e.subject}</div> : null}</td>
                  <td className="max-w-[14rem] break-all text-xs text-muted">{short(e.before)}</td>
                  <td className="max-w-[18rem] break-all text-xs">{short(e.after) || short(e.details)}</td>
                  <td className="text-xs text-muted">{e.source_file ? `${e.source_file}${e.source_row ? ` row ${e.source_row}` : ""}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && <Empty>No events in your scope.</Empty>}
          <div className="flex justify-end gap-2 border-t border-rule px-3 py-2">
            <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>Newer</Button>
            <Button size="sm" disabled={data.items.length < 100} onClick={() => setOffset(offset + 100)}>Older</Button>
          </div>
        </div>
      )}
    </>
  );
}
