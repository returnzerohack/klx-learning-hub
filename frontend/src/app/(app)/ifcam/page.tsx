"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Download, History, RefreshCw, Search, Sparkles } from "lucide-react";
import { api, download } from "@/services/http";
import { useAction, useApi, useDebounced } from "@/hooks/use-api";
import { PageHeader } from "@/layouts/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { EmptyState, ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { qs } from "@/lib/utils";
import { assistantHref } from "@/features/assistant/copy";
import { SplitRow } from "@/components/ui/split-row";

interface Stats { exported_rows: number; added: number; removed: number; modified_rows: number; unchanged_rows: number; quarantined: number; preserved_absent_from_hr: number; manager_fallbacks: number; previous_rows: number; change_report_rows: number; modified_fields: Record<string, number>; exceptions_by_code: Record<string, number> }
interface Run { id: number; run_at: string; actor: string; reference_date: string; directory_sha256: string; report_sha256: string; stats: Stats; exceptions?: { code: string; external_id: string; email: string; message: string }[]; identical_to_previous_run?: boolean }
interface Change { external_id: string; action: string; field: string; before: string; after: string; trace: Record<string, unknown> | null }
interface Trace { external_id: string; status: string; current_row: Record<string, string> | null; changes: Change[] }

const ACTION_TONE: Record<string, "ok" | "crit" | "warn"> = { Added: "ok", Removed: "crit", Modified: "warn" };

export default function IfcamPage() {
  const router = useRouter();
  const runs = useApi<Run[]>("/api/ifcam/runs");
  const latest = useApi<Run>("/api/ifcam/runs/latest");
  const [action, setAction] = React.useState("");
  const [field, setField] = React.useState("");
  const [q, setQ] = React.useState("");
  const dq = useDebounced(q, 300);
  const [offset, setOffset] = React.useState(0);
  React.useEffect(() => setOffset(0), [action, field, dq]);
  const changes = useApi<{ total: number; items: Change[] }>(latest.data ? `/api/ifcam/runs/latest/changes${qs({ action, field, q: dq, limit: 25, offset })}` : null);
  const [trace, setTrace] = React.useState<Trace | null>(null);
  const act = useAction();
  const run = latest.data;
  const s = run?.stats;
  const stamp = run?.reference_date.replaceAll("-", "") || "";

  const sync = () => act.run(async () => {
    const r = await api<Run>("/api/ifcam/sync", { method: "POST" });
    latest.reload(); runs.reload(); changes.reload();
    return r;
  }, (r) => `Run ${r.id} finished. ${r.identical_to_previous_run ? "Output identical to the previous run." : "Output differs from the previous run."}`);
  const openTrace = (ext: string) => act.run(async () => { setTrace(await api<Trace>(`/api/ifcam/trace?external_id=${encodeURIComponent(ext)}`)); return true; });

  const columns: ColumnDef<Change, unknown>[] = [
    { header: "ExternalId", accessorKey: "external_id", enableSorting: false, cell: ({ getValue }) => <button className="tnum font-medium text-teal-700 hover:underline" onClick={(e) => { e.stopPropagation(); openTrace(getValue() as string); }}>{getValue() as string}</button> },
    { header: "Change", accessorKey: "action", enableSorting: false, cell: ({ getValue }) => <Badge tone={ACTION_TONE[getValue() as string] || "neutral"}>{getValue() as string}</Badge> },
    { header: "Field", accessorKey: "field", enableSorting: false, cell: ({ getValue }) => <span className="text-xs">{getValue() as string}</span> },
    { header: "Before", accessorKey: "before", enableSorting: false, cell: ({ getValue }) => <span className="block max-w-xs truncate text-xs text-crit-700 line-through decoration-crit/40" title={getValue() as string}>{(getValue() as string) || "–"}</span> },
    { header: "After", accessorKey: "after", enableSorting: false, cell: ({ getValue }) => <span className="block max-w-xs truncate text-xs text-ok-700" title={getValue() as string}>{(getValue() as string) || "–"}</span> },
  ];

  const explanation = s ? [
    `${s.change_report_rows.toLocaleString("en-GB")} change-report rows were produced between the supplied previous directory (${s.previous_rows.toLocaleString("en-GB")} rows) and this run (${s.exported_rows.toLocaleString("en-GB")} rows).`,
    `${s.added} people were added and ${s.removed} removed; ${s.modified_rows.toLocaleString("en-GB")} rows changed at least one business field, most often ${Object.entries(s.modified_fields).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k).join(" and ")}.`,
    `${s.preserved_absent_from_hr} rows absent from HR were preserved, ${s.quarantined} joiner(s) with an unknown BU were quarantined, and ${s.manager_fallbacks.toLocaleString("en-GB")} manager fields used the BU reference manager.`,
  ] : [];

  return (
    <>
      <PageHeader title="IFCAM intelligence center" description="Full directory synchronisation: the 28-column import file and a field-level change report against the supplied previous directory. Repeating a run gives the same result."
        actions={<>
          <Button variant="secondary" asChild><Link href="/audit?entity_type=ifcam_run"><History /> Audit history</Link></Button>
          <Button variant="primary" onClick={sync} loading={act.busy}><RefreshCw /> Run synchronisation</Button>
        </>} />
      <ErrorState error={latest.error} onRetry={latest.reload} className="mb-4" />
      {!run || !s ? <LoadingBlock rows={6} /> : (
        <>
          <Card className="grid grid-cols-2 overflow-hidden md:grid-cols-4 xl:grid-cols-8">
            {[
              ["Rows exported", s.exported_rows, `from ${s.previous_rows} previous`],
              ["Added", s.added, "new joiners"], ["Removed", s.removed, "departures"], ["Modified", s.modified_rows, "business change"],
              ["Unchanged", s.unchanged_rows, "identical rows"], ["Preserved", s.preserved_absent_from_hr, "absent from HR"],
              ["Quarantined", s.quarantined, "not exported"], ["Exceptions", Object.values(s.exceptions_by_code).reduce((a, b) => a + b, 0), "to review"],
            ].map(([l, v, sub], i) => (
              <div key={l as string} className={`border-line p-4 ${i ? "border-l" : ""} ${i >= 2 ? "max-md:border-t" : ""} ${i >= 4 ? "md:border-t xl:border-t-0" : ""}`}>
                <p className="text-2xs text-ink-2">{l}</p>
                <p className="tnum mt-1 text-2xl font-semibold">{(v as number).toLocaleString("en-GB")}</p>
                <p className="text-2xs text-ink-2">{sub}</p>
              </div>
            ))}
          </Card>

          <div className="mt-6 grid gap-6 xl:grid-cols-12">
            <SplitRow id="ifcam.downloads" label="Downloads" mainSpan={9} main={<div className="grid gap-6 xl:grid-cols-9">
            <Card className="overflow-hidden border-teal-100 xl:col-span-5">
              <div className="flex items-center gap-2 border-b border-teal-100 bg-teal-50/70 px-5 py-3">
                <span className="grid size-7 place-items-center rounded-md bg-navy text-cyan"><Sparkles className="size-4" aria-hidden /></span>
                <h2 className="text-[0.9375rem] font-semibold">What changed</h2>
                <Badge tone="outline" className="ml-auto">From run {run.id} results</Badge>
              </div>
              <CardContent className="space-y-2 pt-4">
                {explanation.map((t) => <p key={t} className="text-sm leading-relaxed">{t}</p>)}
                <MethodNote>Generated from the reconciliation statistics, not from a language model. Run {run.id} by {run.actor}, {fmtDateTime(run.run_at + "Z")}, {run.identical_to_previous_run === false ? "output differs from the previous run" : "deterministic output"}.</MethodNote>
                <Button size="sm" variant="subtle" onClick={() => router.push(assistantHref("What changed in the IFCAM directory and what are the exceptions?"))}><Sparkles /> Ask the IFCAM agent</Button>
              </CardContent>
            </Card>
            <Card className="xl:col-span-4">
              <CardHeader><CardTitle>Modified fields</CardTitle><span className="text-2xs text-ink-2">Select to filter</span></CardHeader>
              <CardContent>
                <ul className="space-y-1">
                  {Object.entries(s.modified_fields).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
                    const max = Math.max(...Object.values(s.modified_fields));
                    return (
                      <li key={k}>
                        <button onClick={() => { setField(k); setAction("Modified"); }} className="flex w-full items-center gap-2 rounded px-1 py-1 text-xs hover:bg-subtle" aria-pressed={field === k}>
                          <span className="w-32 truncate text-left">{k}</span>
                          <span className="h-3 flex-1 overflow-hidden rounded-[3px] bg-subtle"><span className="block h-full rounded-r-[3px] bg-teal" style={{ width: `${(v / max) * 100}%` }} /></span>
                          <span className="tnum w-12 text-right font-medium">{v.toLocaleString("en-GB")}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
            </div>} aside={<Card>
              <CardHeader><CardTitle>Downloads</CardTitle></CardHeader>
              <CardContent className="flex flex-col gap-2">
                <Button variant="secondary" className="justify-start" onClick={() => act.run(() => download("/api/ifcam/runs/latest/files/directory", `IFCAM_Directory_${stamp}.csv`))}><Download /> Directory CSV (28 columns)</Button>
                <Button variant="secondary" className="justify-start" onClick={() => act.run(() => download("/api/ifcam/runs/latest/files/change-report", `IFCAM_Change_Report_${stamp}.csv`))}><Download /> Change report</Button>
                <Button variant="secondary" className="justify-start" onClick={() => act.run(() => download("/api/ifcam/runs/latest/files/exceptions", `IFCAM_Exceptions_${stamp}.csv`))}><Download /> Exceptions</Button>
                <p className="break-all text-2xs text-ink-2">Directory SHA-256 {run.directory_sha256.slice(0, 20)}…</p>
              </CardContent>
            </Card>} />
          </div>

          <Card className="mt-6 overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 px-5 py-4">
              <div className="mr-auto">
                <h2 className="text-[0.9375rem] font-semibold">Change explorer</h2>
                <p className="text-xs text-ink-2">Previous export compared with this run. Select an ExternalId for its before and after record and its sources.</p>
              </div>
              <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ExternalId or value" className="w-52 pl-8" aria-label="Search changes" /></div>
              <SimpleSelect label="Change type" value={action} onChange={setAction} allLabel="All changes" options={["Added", "Removed", "Modified"]} className="w-36" />
              <SimpleSelect label="Field" value={field} onChange={setField} allLabel="All fields" options={[...Object.keys(s.modified_fields), "*"]} className="w-44" />
            </div>
            <ErrorState error={changes.error} className="mx-5 mb-3" />
            <DataTable columns={columns} data={changes.data?.items || []} loading={changes.loading} onRowClick={(c) => openTrace(c.external_id)}
              paging={changes.data ? { total: changes.data.total, limit: 25, offset, onOffset: setOffset } : undefined} caption="IFCAM change report" />
          </Card>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Data validation issues</CardTitle></CardHeader>
              <CardContent>
                <div className="mb-3 flex flex-wrap gap-1.5">{Object.entries(s.exceptions_by_code).map(([k, v]) => <Badge key={k} tone="warn">{k} {v}</Badge>)}</div>
                <ul className="max-h-72 divide-y divide-line overflow-y-auto">
                  {(run.exceptions || []).map((e, i) => (
                    <li key={i} className="py-2 text-xs">
                      <button className="tnum font-medium text-teal-700 hover:underline" onClick={() => e.external_id && openTrace(e.external_id)} disabled={!e.external_id}>{e.external_id || "No ExternalId"}</button>
                      <span className="ml-2 text-ink-2">{e.code}</span>
                      <p className="text-ink">{e.message}</p>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Export history</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y divide-line">
                  {(runs.data || []).map((r, i, all) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                      <span>Run {r.id}, {fmtDateTime(r.run_at + "Z")}, {r.actor}</span>
                      <span className="tnum text-ink-2">{r.stats.exported_rows} rows, SHA {r.directory_sha256.slice(0, 10)}
                        {all[i + 1] && <Badge tone={all[i + 1].directory_sha256 === r.directory_sha256 ? "ok" : "warn"} className="ml-2">{all[i + 1].directory_sha256 === r.directory_sha256 ? "identical to previous" : "differs"}</Badge>}
                      </span>
                    </li>
                  ))}
                </ul>
                <MethodNote className="mt-2">Reference date {fmtDate(run.reference_date)}. Each run compares with the same supplied baseline, so changes never accumulate.</MethodNote>
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <Sheet open={!!trace} onOpenChange={(o) => !o && setTrace(null)}>
        <SheetContent className="max-w-2xl">
          {trace && (
            <>
              <SheetHeader><SheetTitle>ExternalId {trace.external_id}</SheetTitle><SheetDescription>{trace.status}. Before and after, with the rule and sources behind each value.</SheetDescription></SheetHeader>
              <SheetBody>
                {trace.changes.length ? (
                  <ul className="space-y-3">
                    {trace.changes.map((c, i) => (
                      <li key={i} className="rounded-[var(--radius-control)] border border-line p-3 text-xs">
                        <div className="flex items-center gap-2"><Badge tone={ACTION_TONE[c.action] || "neutral"}>{c.action}</Badge><span className="font-medium">{c.field}</span></div>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <div className="rounded bg-crit-50 px-2 py-1.5"><p className="text-2xs text-ink-2">Before</p><p className="break-all">{c.before || "–"}</p></div>
                          <div className="rounded bg-ok-50 px-2 py-1.5"><p className="text-2xs text-ink-2">After</p><p className="break-all">{c.after || "–"}</p></div>
                        </div>
                        {c.trace && (
                          <div className="mt-2 space-y-0.5 text-2xs text-ink-2">
                            {"rule" in c.trace && <p>Rule: {String(c.trace.rule)}</p>}
                            {"previous_source" in c.trace && c.trace.previous_source ? <p>Previous: {String(c.trace.previous_source)}</p> : null}
                            {"hr_source" in c.trace && <p>HR: {String(c.trace.hr_source)}</p>}
                            {"movements" in c.trace && (c.trace.movements as string[]).length > 0 && <p>Movement: {(c.trace.movements as string[]).join(", ")}</p>}
                            {"reason" in c.trace && <p>{String(c.trace.reason)}</p>}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : <EmptyState title="No business change" className="py-6">This row is exported unchanged.</EmptyState>}
                <Link href="/audit?entity_type=ifcam_run" className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline">View audit history <ArrowRight className="size-3" /></Link>
              </SheetBody>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
