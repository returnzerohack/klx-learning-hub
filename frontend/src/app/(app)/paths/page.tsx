"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight, Clock, Euro, Layers } from "lucide-react";
import { api } from "@/services/http";
import { useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader, SectionTitle } from "@/layouts/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress, Tooltip } from "@/components/ui/misc";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { EmptyState, ErrorState, LoadingBlock } from "@/components/data/states";
import { CourseLink } from "@/features/catalogue/CourseDrawer";
import { fmtDate, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Course } from "@/types/api";

interface Module { module_id: string; course_id: string; mandatory: boolean; sequence: number; title: string | null }
interface Def { path_id: string; name: string; mandatory_modules: number; valid: boolean; validation_error: string | null; modules: Module[] }
interface Prog { path_assignment_id: string; path_id: string; person_id: string | null; name?: string; email: string; path_name: string; target_date?: string | null; completed_mandatory: number; total_mandatory: number; progress: number | null; progress_display: string; status: string; validation_error: string | null; modules: { module_id: string; status: string; mandatory: boolean; evidence: { provider: string; source_file: string; source_row: number } | null }[] }

const moduleTone = (status: string | undefined) => status === "Completed" ? "bg-teal" : status === "In Progress" ? "bg-teal/40" : "bg-line-strong";

export default function PathsPage() {
  const { user } = useShell();
  const defs = useApi<Def[]>("/api/paths");
  const prog = useApi<Prog[]>("/api/paths/progress");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const open = defs.data?.find((d) => d.path_id === openId) || null;

  const columns: ColumnDef<Prog, unknown>[] = [
    ...(user.role !== "Employee" ? [{ header: "Employee", id: "who", cell: ({ row: { original: r } }) => r.name || r.email } as ColumnDef<Prog, unknown>] : []),
    { header: "Path", accessorKey: "path_name", cell: ({ row: { original: r } }) => (
      <div>
        <button type="button" onClick={() => setOpenId(r.path_id)} className="text-left font-medium underline-offset-2 hover:text-teal-700 hover:underline">{r.path_name}</button>
        <p className="text-2xs text-ink-2">{r.path_assignment_id}</p>
      </div>
    ) },
    { header: "Modules", id: "mods", enableSorting: false, cell: ({ row: { original: r } }) => (
      <div className="flex gap-1">{r.modules.map((m) => (
        <Tooltip key={m.module_id} content={`${m.module_id}: ${m.status}${m.mandatory ? "" : ", optional"}${m.evidence ? ` (${m.evidence.provider}, ${m.evidence.source_file} row ${m.evidence.source_row})` : ""}`}>
          <span tabIndex={0} className={cn("h-2.5 w-6 rounded-[3px]", moduleTone(m.status), !m.mandatory && "opacity-50")} aria-label={`${m.module_id} ${m.status}`} />
        </Tooltip>
      ))}</div>
    ) },
    { header: "Progress", accessorKey: "progress", cell: ({ row: { original: r } }) => <div className="w-40"><div className="flex justify-between text-2xs"><span>{r.completed_mandatory} of {r.total_mandatory}</span><span className="tnum font-semibold">{r.progress_display}</span></div><Progress className="mt-1" value={r.progress} label={`${r.path_name} progress`} /></div> },
    { header: "Status", accessorKey: "status", cell: ({ row: { original: r } }) => <div>{r.status}{r.validation_error && <p className="text-2xs text-crit-700">{r.validation_error}</p>}</div> },
  ];
  return (
    <>
      <PageHeader title="Learning paths" />
      <ErrorState error={defs.error || prog.error} className="mb-4" />
      {!defs.data ? <LoadingBlock rows={4} /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {defs.data.map((d) => (
            <Card key={d.path_id}>
              <CardHeader>
                <CardTitle>
                  <button type="button" onClick={() => setOpenId(d.path_id)} className="group inline-flex items-center gap-1 text-left underline-offset-2 hover:text-teal-700 hover:underline" aria-haspopup="dialog">
                    {d.name}<ChevronRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-teal-700" aria-hidden />
                  </button>
                </CardTitle>
                <Badge tone={d.valid ? "teal" : "crit"}>{d.valid ? `${d.mandatory_modules} mandatory` : "Invalid"}</Badge>
              </CardHeader>
              <CardContent>
                {d.validation_error && <p className="mb-2 text-xs text-crit-700">{d.validation_error}</p>}
                <ol className="space-y-1.5">{d.modules.map((m) => (
                  <li key={m.module_id} className="flex gap-2 text-xs"><span className="tnum grid size-5 shrink-0 place-items-center rounded-full bg-subtle text-2xs">{m.sequence}</span><span className="min-w-0"><CourseLink id={m.course_id}>{m.title || m.course_id}</CourseLink><span className="ml-1 text-ink-2">{m.mandatory ? "" : "(optional)"}</span></span></li>
                ))}</ol>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <SectionTitle>Progress</SectionTitle>
      <Card className="overflow-hidden"><DataTable columns={columns} data={prog.data || []} loading={prog.loading} rowKey={(r) => r.path_assignment_id} empty="No learning path assigned in your scope." caption="Path progress" /></Card>

      <PathDrawer def={open} rows={(prog.data || []).filter((r) => r.path_id === openId)} employee={user.role === "Employee"} onClose={() => setOpenId(null)} />
    </>
  );
}

function PathDrawer({ def, rows, employee, onClose }: { def: Def | null; rows: Prog[]; employee: boolean; onClose: () => void }) {
  const [courses, setCourses] = React.useState<Record<string, Course | null>>({});
  React.useEffect(() => {
    if (!def) return;
    let alive = true;
    const missing = def.modules.map((m) => m.course_id).filter((id) => !(id in courses));
    if (!missing.length) return;
    Promise.all(missing.map((id) => api<Course>(`/api/courses/${encodeURIComponent(id)}`).then((c) => [id, c] as const).catch(() => [id, null] as const)))
      .then((pairs) => alive && setCourses((prev) => ({ ...prev, ...Object.fromEntries(pairs) })));
    return () => { alive = false; };
  }, [def]);

  const modules = def ? [...def.modules].sort((a, b) => a.sequence - b.sequence) : [];
  const loaded = modules.every((m) => m.course_id in courses);
  const known = modules.map((m) => courses[m.course_id]).filter((c): c is Course => !!c);
  const timed = known.filter((c) => c.duration_hours !== null);
  const hours = timed.reduce((s, c) => s + (c.duration_hours ?? 0), 0);
  const cost = known.reduce((s, c) => s + (c.cost_eur ?? 0), 0);
  const providers = [...new Set(known.map((c) => c.provider))];
  const mine = employee ? rows[0] : undefined;
  const statusOf = (moduleId: string) => mine?.modules.find((m) => m.module_id === moduleId)?.status;
  const done = rows.filter((r) => r.status === "Completed").length;
  const avg = rows.filter((r) => r.progress !== null);
  const avgProgress = avg.length ? avg.reduce((s, r) => s + (r.progress ?? 0), 0) / avg.length : null;

  return (
    <Sheet open={!!def} onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        {def && (
          <>
            <SheetHeader>
              <SheetTitle>{def.name}</SheetTitle>
              <SheetDescription>Learning path {def.path_id}</SheetDescription>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Badge tone={def.valid ? "teal" : "crit"}>{def.valid ? "Valid" : "Invalid"}</Badge>
                <Badge tone="neutral">{def.modules.length} modules</Badge>
                <Badge tone="neutral">{def.mandatory_modules} mandatory</Badge>
              </div>
            </SheetHeader>
            <SheetBody className="space-y-6">
              {def.validation_error && <p className="rounded-md border border-crit/30 bg-crit-50 p-3 text-xs text-crit-700">{def.validation_error}</p>}

              <div className="grid grid-cols-3 gap-2">
                <Fact icon={Clock} label="Total duration" value={!loaded ? "…" : timed.length ? `${fmtNum(hours, 1)} h${timed.length < modules.length ? "+" : ""}` : "Unavailable"} />
                <Fact icon={Euro} label="Total cost" value={loaded ? (cost ? `${fmtNum(cost)} EUR` : "Free") : "…"} />
                <Fact icon={Layers} label="Providers" value={loaded ? providers.join(", ") || "–" : "…"} />
              </div>

              {mine && (
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-2">Your progress</h3>
                  <div className="flex justify-between text-xs"><span>{mine.completed_mandatory} of {mine.total_mandatory} mandatory modules</span><span className="tnum font-semibold">{mine.progress_display}</span></div>
                  <Progress className="mt-1" value={mine.progress} label={`${def.name} progress`} />
                  <p className="mt-1 text-2xs text-ink-2">{mine.status}{mine.target_date ? `, target ${fmtDate(mine.target_date)}` : ""}</p>
                </section>
              )}

              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-2">Modules in order</h3>
                <ol className="space-y-2">
                  {modules.map((m) => {
                    const c = courses[m.course_id];
                    const st = statusOf(m.module_id);
                    return (
                      <li key={m.module_id} className="flex gap-3 rounded-[var(--radius-control)] border border-line p-3">
                        <span className={cn("tnum grid size-6 shrink-0 place-items-center rounded-full text-2xs font-semibold", st === "Completed" ? "bg-teal text-white" : "bg-subtle text-ink")}>{m.sequence}</span>
                        <div className="min-w-0 flex-1">
                          <CourseLink id={m.course_id} className="text-sm font-medium text-ink">{m.title || c?.title || m.course_id}</CourseLink>
                          <p className="mt-0.5 text-2xs text-ink-2">
                            {c ? `${c.provider}, ${c.duration_hours === null ? "duration unavailable" : `${fmtNum(c.duration_hours, 1)} h`}, ${c.cost_eur ? `${fmtNum(c.cost_eur)} EUR` : "free"}` : m.course_id in courses ? "Not in the catalogue" : "Loading…"}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <Badge tone={m.mandatory ? "warn" : "neutral"}>{m.mandatory ? "Mandatory" : "Optional"}</Badge>
                          {st && <span className="flex items-center gap-1 text-2xs text-ink-2"><span className={cn("h-2 w-4 rounded-[3px]", moduleTone(st))} aria-hidden />{st}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>

              {!employee && (
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-2">Assigned in your scope</h3>
                  {rows.length ? (
                    <>
                      <p className="mb-3 text-xs text-ink-2">{rows.length} assigned, {done} completed{avgProgress !== null ? `, average progress ${fmtNum(avgProgress, 0)}%` : ""}</p>
                      <ul className="divide-y divide-line">
                        {rows.map((r) => (
                          <li key={r.path_assignment_id} className="flex items-center gap-3 py-2">
                            <div className="min-w-0 flex-1">
                              {r.person_id ? <Link href={`/people/${r.person_id}`} className="block truncate text-sm text-ink hover:text-teal-700 hover:underline">{r.name || r.email}</Link> : <span className="block truncate text-sm text-ink">{r.name || r.email}</span>}
                              <p className="text-2xs text-ink-2">{r.status}{r.target_date ? `, target ${fmtDate(r.target_date)}` : ""}</p>
                            </div>
                            <div className="w-28 shrink-0">
                              <p className="tnum text-right text-2xs font-semibold">{r.progress_display}</p>
                              <Progress className="mt-1" value={r.progress} label={`${r.name || r.email} progress`} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : <EmptyState title="Nobody assigned" className="py-6">No one in your scope follows this path.</EmptyState>}
                </section>
              )}
              {employee && !mine && <p className="text-xs text-ink-2">This path is not assigned to you.</p>}
            </SheetBody>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Fact({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius-control)] border border-line bg-subtle/60 p-2.5">
      <p className="flex items-center gap-1 text-2xs text-ink-2"><Icon className="size-3" aria-hidden />{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-ink" title={value}>{value}</p>
    </div>
  );
}
