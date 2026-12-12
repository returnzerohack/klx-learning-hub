"use client";

import * as React from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { download } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SimpleSelect } from "@/components/ui/select";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { ErrorState } from "@/components/data/states";
import { fmtDateTime } from "@/lib/format";
import { qs } from "@/lib/utils";

interface Ev { id: number; ts: string; actor: string; actor_role: string | null; action: string; entity_type: string | null; entity_id: string | null; subject: string | null; before: unknown; after: unknown; source_file: string | null; source_row: number | null; details: unknown }
const short = (v: unknown) => (v === null || v === undefined ? "" : JSON.stringify(v).slice(0, 200));
const EVENTS = ["import", "movement", "ifcam", "assignment", "recommendation", "request", "certification", "catalogue", "config", "notification", "reminder", "remediation", "export", "ai", "session", "path"];

function AuditInner() {
  const params = useSearchParams();
  const { user } = useShell();
  const [action, setAction] = React.useState("");
  const [offset, setOffset] = React.useState(0);
  const entity = params.get("entity_type") || "";
  const list = useApi<{ items: Ev[] }>(`/api/audit${qs({ limit: 50, offset, action, entity_type: entity })}`);
  const act = useAction();
  const exp = (kind: string) => act.run(() => download(`/api/exports/${kind}.csv`, `klx_${kind}.csv`).then(() => true), "Export downloaded: only records in your scope, without names, birth dates or gender.");
  const columns: ColumnDef<Ev, unknown>[] = [
    { header: "When", accessorKey: "ts", enableSorting: false, cell: ({ getValue }) => <span className="tnum whitespace-nowrap text-xs">{fmtDateTime((getValue() as string) + "Z")}</span> },
    { header: "Actor", accessorKey: "actor", enableSorting: false, cell: ({ row: { original: e } }) => <div className="text-xs">{e.actor}<p className="text-2xs text-ink-2">{e.actor_role}</p></div> },
    { header: "Event", accessorKey: "action", enableSorting: false, cell: ({ getValue }) => <Badge tone="neutral">{getValue() as string}</Badge> },
    { header: "Entity", id: "en", enableSorting: false, cell: ({ row: { original: e } }) => <div className="text-xs">{e.entity_type} {e.entity_id}{e.subject && <p className="text-2xs text-ink-2">{e.subject}</p>}</div> },
    { header: "Before", accessorKey: "before", enableSorting: false, cell: ({ getValue }) => <span className="block max-w-56 break-all text-2xs text-ink-2">{short(getValue())}</span> },
    { header: "After or details", id: "after", enableSorting: false, cell: ({ row: { original: e } }) => <span className="block max-w-72 break-all text-2xs">{short(e.after) || short(e.details)}</span> },
    { header: "Source", id: "src", enableSorting: false, cell: ({ row: { original: e } }) => <span className="text-2xs text-ink-2">{e.source_file ? `${e.source_file}${e.source_row ? ` row ${e.source_row}` : ""}` : ""}</span> },
  ];
  return (
    <>
      <PageHeader title={user.role === "Training" ? "Audit log and exports" : "History and exports"}
        description="Every import, movement, synchronisation, assignment, decision, notification, reminder, approval and parameter change, with actor, time, source and before and after values. Recalculation never deletes events."
        actions={user.role !== "Finance" && <>{["employees", "obligations", "learning", "paths"].map((k) => <Button key={k} size="sm" variant="secondary" onClick={() => exp(k)} disabled={act.busy}><Download /> {k[0].toUpperCase() + k.slice(1)}</Button>)}</>} />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          <SimpleSelect label="Event type" value={action} onChange={(v) => { setAction(v); setOffset(0); }} allLabel="All events" options={EVENTS} />
          {entity && <Badge tone="teal">Entity: {entity}</Badge>}
        </div>
        <ErrorState error={list.error} className="mx-5 mb-3" />
        <DataTable columns={columns} data={list.data?.items || []} loading={list.loading} rowKey={(e) => String(e.id)} pageSize={50} caption="Audit events" empty="No events in your scope." />
        <div className="flex justify-end gap-2 border-t border-line px-5 py-2.5">
          <Button size="sm" variant="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Newer</Button>
          <Button size="sm" variant="ghost" disabled={(list.data?.items.length ?? 0) < 50} onClick={() => setOffset(offset + 50)}>Older</Button>
        </div>
      </Card>
    </>
  );
}

export default function AuditPage() {
  return <Suspense fallback={null}><AuditInner /></Suspense>;
}
