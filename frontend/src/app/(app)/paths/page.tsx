"use client";

import { useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader, SectionTitle } from "@/layouts/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress, Tooltip } from "@/components/ui/misc";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { ErrorState, LoadingBlock } from "@/components/data/states";
import { cn } from "@/lib/utils";

interface Def { path_id: string; name: string; mandatory_modules: number; valid: boolean; validation_error: string | null; modules: { module_id: string; course_id: string; mandatory: boolean; sequence: number; title: string | null }[] }
interface Prog { path_assignment_id: string; name?: string; email: string; path_name: string; completed_mandatory: number; total_mandatory: number; progress: number | null; progress_display: string; status: string; validation_error: string | null; modules: { module_id: string; status: string; mandatory: boolean; evidence: { provider: string; source_file: string; source_row: number } | null }[] }

export default function PathsPage() {
  const { user } = useShell();
  const defs = useApi<Def[]>("/api/paths");
  const prog = useApi<Prog[]>("/api/paths/progress");
  const columns: ColumnDef<Prog, unknown>[] = [
    ...(user.role !== "Employee" ? [{ header: "Employee", id: "who", cell: ({ row: { original: r } }) => r.name || r.email } as ColumnDef<Prog, unknown>] : []),
    { header: "Path", accessorKey: "path_name", cell: ({ row: { original: r } }) => <div><p className="font-medium">{r.path_name}</p><p className="text-2xs text-ink-2">{r.path_assignment_id}</p></div> },
    { header: "Modules", id: "mods", enableSorting: false, cell: ({ row: { original: r } }) => (
      <div className="flex gap-1">{r.modules.map((m) => (
        <Tooltip key={m.module_id} content={`${m.module_id}: ${m.status}${m.mandatory ? "" : ", optional"}${m.evidence ? ` (${m.evidence.provider}, ${m.evidence.source_file} row ${m.evidence.source_row})` : ""}`}>
          <span tabIndex={0} className={cn("h-2.5 w-6 rounded-[3px]", m.status === "Completed" ? "bg-teal" : m.status === "In Progress" ? "bg-teal/40" : "bg-line-strong", !m.mandatory && "opacity-50")} aria-label={`${m.module_id} ${m.status}`} />
        </Tooltip>
      ))}</div>
    ) },
    { header: "Progress", accessorKey: "progress", cell: ({ row: { original: r } }) => <div className="w-40"><div className="flex justify-between text-2xs"><span>{r.completed_mandatory} of {r.total_mandatory}</span><span className="tnum font-semibold">{r.progress_display}</span></div><Progress className="mt-1" value={r.progress} label={`${r.path_name} progress`} /></div> },
    { header: "Status", accessorKey: "status", cell: ({ row: { original: r } }) => <div>{r.status}{r.validation_error && <p className="text-2xs text-crit-700">{r.validation_error}</p>}</div> },
  ];
  return (
    <>
      <PageHeader title="Learning paths" description="Progress is completed mandatory modules divided by all mandatory modules. A module counts once whatever the attempts; optional modules never change the denominator; a path without mandatory modules shows N/A." />
      <ErrorState error={defs.error || prog.error} className="mb-4" />
      {!defs.data ? <LoadingBlock rows={4} /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {defs.data.map((d) => (
            <Card key={d.path_id}>
              <CardHeader><CardTitle>{d.name}</CardTitle><Badge tone={d.valid ? "teal" : "crit"}>{d.valid ? `${d.mandatory_modules} mandatory` : "Invalid"}</Badge></CardHeader>
              <CardContent>
                {d.validation_error && <p className="mb-2 text-xs text-crit-700">{d.validation_error}</p>}
                <ol className="space-y-1.5">{d.modules.map((m) => (
                  <li key={m.module_id} className="flex gap-2 text-xs"><span className="tnum grid size-5 shrink-0 place-items-center rounded-full bg-subtle text-2xs">{m.sequence}</span><span className="min-w-0">{m.title || m.course_id}<span className="ml-1 text-ink-2">{m.mandatory ? "" : "(optional)"}</span></span></li>
                ))}</ol>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <SectionTitle>Progress</SectionTitle>
      <Card className="overflow-hidden"><DataTable columns={columns} data={prog.data || []} loading={prog.loading} rowKey={(r) => r.path_assignment_id} empty="No learning path assigned in your scope." caption="Path progress" /></Card>
    </>
  );
}
