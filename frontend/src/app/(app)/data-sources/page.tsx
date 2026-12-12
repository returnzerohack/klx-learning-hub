"use client";

import * as React from "react";
import { CircleAlert, CircleCheck, Database, FileUp, RefreshCw, Upload } from "lucide-react";
import { api, upload } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { PageHeader, SectionTitle } from "@/layouts/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/misc";
import { Label } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/select";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { ErrorState, LoadingBlock, MethodNote, Notice } from "@/components/data/states";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Source {
  key: string; label: string; group: string; file: string | null; records: number; fields: number; status: string; provider: string | null;
  last_import?: { at: string; actor: string; file: string; rows_read: number; inserted: number; duplicates: number; errors: number } | null;
  issues?: { errors: number; warnings: number }; coverage?: { first: string | null; last: string | null; note: string };
  days_since_last_activity?: number | null; active_employees?: number;
}
interface Overview { reference_date: string; sources: Source[]; required_headers: Record<string, string[]> }
interface Batch { id: number; provider: string; file_name: string; started_at: string; actor: string; rows_read: number; rows_inserted: number; rows_duplicate: number; rows_error: number }
interface Diag { id: number; provider: string; source_file: string; source_row: number | null; severity: string; code: string; message: string }
interface Preview { ok: boolean; provider: string; file_name: string; rows: number; headers: string[]; missing_headers: string[]; extra_headers: string[]; would_insert?: number; duplicates?: number; identity?: Record<string, number>; diagnostics?: Record<string, number>; sample?: Record<string, unknown>[]; message: string }

const HEADLINE = ["hr", "ifcam_extract", "linkedin", "pluralsight"];

export default function DataSourcesPage() {
  const ov = useApi<Overview>("/api/data/sources");
  const batches = useApi<{ batches: Batch[]; diagnostic_counts: Record<string, number> }>("/api/imports");
  const [code, setCode] = React.useState("");
  const diags = useApi<{ total: number; items: Diag[] }>(`/api/imports/diagnostics?limit=200${code ? `&code=${code}` : ""}`);
  const [wizard, setWizard] = React.useState(false);
  const act = useAction();
  const reload = () => { ov.reload(); batches.reload(); diags.reload(); };
  const reimport = () => act.run(async () => { const r = await api<Batch[]>("/api/imports/reimport", { method: "POST" }); reload(); return r; },
    (r) => `Re-imported ${r.length} files: ${r.map((x) => `${x.provider} ${x.rows_inserted} new, ${x.rows_duplicate} duplicates`).join("; ")}.`);

  const head = (ov.data?.sources || []).filter((s) => HEADLINE.includes(s.key)).sort((a, b) => HEADLINE.indexOf(a.key) - HEADLINE.indexOf(b.key));
  const rest = (ov.data?.sources || []).filter((s) => !HEADLINE.includes(s.key));

  return (
    <>
      <PageHeader title="Data integration center" description="Supplied extracts, imports and diagnostics. Rows keep their file and row number; importing the same rows again adds nothing; unmatched people stay in diagnostics instead of being guessed."
        actions={<><Button variant="secondary" onClick={reimport} loading={act.busy}><RefreshCw /> Re-import provider files</Button><Button variant="primary" onClick={() => setWizard(true)}><Upload /> Upload CSV or Excel</Button></>} />
      <ErrorState error={ov.error} onRetry={ov.reload} className="mb-4" />
      {!ov.data ? <LoadingBlock rows={6} /> : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {head.map((s) => (
              <Card key={s.key} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2"><Database className="size-4 text-teal-700" aria-hidden /><h3 className="text-sm font-semibold">{s.label}</h3></div>
                  <Badge tone={s.status === "ok" ? "ok" : "crit"}>{s.status === "ok" ? <><CircleCheck /> Loaded</> : <><CircleAlert /> Missing</>}</Badge>
                </div>
                <p className="mt-1 truncate text-2xs text-ink-2" title={s.file || ""}>{s.file || "No file found"}</p>
                <dl className="mt-3 grid grid-cols-2 gap-y-2 text-xs">
                  <dt className="text-ink-2">Records</dt><dd className="tnum text-right font-medium">{s.records.toLocaleString("en-GB")}</dd>
                  <dt className="text-ink-2">Last load</dt><dd className="text-right">{s.last_import ? fmtDate(s.last_import.at) : "Initial load"}</dd>
                  <dt className="text-ink-2">Validation issues</dt><dd className="tnum text-right">{(s.issues?.errors ?? 0) + (s.issues?.warnings ?? 0)}</dd>
                  <dt className="text-ink-2">Freshness</dt>
                  <dd className="text-right">{s.key === "hr" ? `${s.active_employees} active` : s.coverage?.last ? `${s.days_since_last_activity} days before ref.` : "Undated"}</dd>
                </dl>
                {s.coverage?.first && <p className="mt-2 text-2xs text-ink-2">Coverage {fmtDate(s.coverage.first)} – {fmtDate(s.coverage.last)}</p>}
              </Card>
            ))}
          </div>
          <SectionTitle>All supplied datasets</SectionTitle>
          <Card className="overflow-hidden">
            <DataTable data={rest} rowKey={(s) => s.key} pageSize={20} caption="Supplied datasets" columns={[
              { header: "Dataset", accessorKey: "label", cell: ({ row: { original: s } }) => <div><p className="font-medium">{s.label}</p><p className="truncate text-2xs text-ink-2">{s.file}</p></div> },
              { header: "Group", accessorKey: "group", cell: ({ getValue }) => <Badge tone="neutral">{getValue() === "reference" ? "Reference" : "Complementary"}</Badge> },
              { header: "Records", accessorKey: "records", meta: { align: "right" }, cell: ({ getValue }) => (getValue() as number).toLocaleString("en-GB") },
              { header: "Fields", accessorKey: "fields", meta: { align: "right" } },
              { header: "Status", accessorKey: "status", cell: ({ getValue }) => <Badge tone={getValue() === "ok" ? "ok" : "crit"}>{getValue() === "ok" ? "Loaded" : "Missing"}</Badge> },
            ]} />
          </Card>
        </>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader className="pb-3"><CardTitle>Import history</CardTitle></CardHeader>
          <DataTable data={batches.data?.batches || []} loading={batches.loading} rowKey={(b) => String(b.id)} pageSize={8} caption="Import history" columns={[
            { header: "Provider", accessorKey: "provider" },
            { header: "When", accessorKey: "started_at", cell: ({ row: { original: b } }) => <div><p className="tnum text-xs">{fmtDateTime(b.started_at + "Z")}</p><p className="text-2xs text-ink-2">{b.actor || "System"}</p></div> },
            { header: "Read", accessorKey: "rows_read", meta: { align: "right" } },
            { header: "New", accessorKey: "rows_inserted", meta: { align: "right" } },
            { header: "Duplicates", accessorKey: "rows_duplicate", meta: { align: "right" } },
            { header: "Errors", accessorKey: "rows_error", meta: { align: "right" } },
          ] as ColumnDef<Batch, unknown>[]} />
        </Card>
        <Card className="overflow-hidden">
          <CardHeader className="pb-3">
            <CardTitle>Error reporting</CardTitle>
            <SimpleSelect label="Diagnostic code" value={code} onChange={setCode} allLabel="All codes" className="w-56"
              options={Object.entries(batches.data?.diagnostic_counts || {}).map(([k, v]) => ({ value: k, label: `${k} (${v})` }))} />
          </CardHeader>
          <DataTable data={diags.data?.items || []} loading={diags.loading} rowKey={(d) => String(d.id)} pageSize={8} caption="Row diagnostics" columns={[
            { header: "Code", accessorKey: "code", cell: ({ row: { original: d } }) => <Badge tone={d.severity === "error" ? "crit" : "warn"}>{d.code}</Badge> },
            { header: "Source", accessorKey: "source_file", cell: ({ row: { original: d } }) => <span className="text-2xs">{d.source_file} row {d.source_row}</span> },
            { header: "Message", accessorKey: "message", cell: ({ getValue }) => <span className="text-xs">{getValue() as string}</span> },
          ] as ColumnDef<Diag, unknown>[]} />
        </Card>
      </div>

      <UploadWizard open={wizard} onOpenChange={setWizard} required={ov.data?.required_headers || {}} onDone={reload} />
    </>
  );
}

const ACCEPTED = /\.(csv|txt|xlsx|xlsm)$/i;
const ACCEPT_ATTR = ".csv,.txt,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel.sheet.macroEnabled.12";
const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function UploadWizard({ open, onOpenChange, required, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; required: Record<string, string[]>; onDone: () => void }) {
  const [provider, setProvider] = React.useState("LinkedIn");
  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [result, setResult] = React.useState<Batch | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (!open) { setFile(null); setPreview(null); setResult(null); setProgress(null); setError(null); } }, [open]);
  React.useEffect(() => { setPreview(null); setResult(null); }, [provider, file]);
  const step = result ? 4 : preview ? 3 : file ? 2 : 1;
  const [dragging, setDragging] = React.useState(false);

  /** Accepts CSV and Excel files, and guesses the provider from the file name when it can. */
  const pick = (f: File | null | undefined) => {
    if (!f) return;
    if (!ACCEPTED.test(f.name)) { setError(`“${f.name}” is not a CSV or Excel (.xlsx) file.`); return; }
    setError(null);
    setFile(f);
    const guess = Object.keys(required).find((p) => f.name.toLowerCase().includes(p.toLowerCase()));
    if (guess) setProvider(guess);
  };

  const form = () => { const fd = new FormData(); fd.set("provider", provider); fd.set("file", file!); return fd; };
  const runPreview = async () => {
    setBusy(true); setError(null);
    try { setPreview(await upload<Preview>("/api/imports/preview", form(), setProgress)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); setProgress(null); }
  };
  const runImport = async () => {
    setBusy(true); setError(null);
    try { setResult(await upload<Batch>("/api/imports/upload", form(), setProgress)); onDone(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); setProgress(null); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Upload a provider file</DialogTitle>
          <DialogDescription>Choose the provider and file, check the dry-run preview, then import. The preview uses the same parser as the import and writes nothing.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <ol className="flex flex-wrap gap-2 text-2xs" aria-label="Upload steps">
            {["Provider and file", "Header check", "Preview", "Import"].map((s, i) => (
              <li key={s} className={cn("rounded-full border px-2.5 py-1", step > i + 1 ? "border-ok/30 bg-ok-50 text-ok-700" : step === i + 1 ? "border-teal-700 bg-teal-50 font-medium text-teal-800" : "border-line text-ink-3")}>{i + 1}. {s}</li>
            ))}
          </ol>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label>Provider format</Label><SimpleSelect label="Provider format" value={provider} onChange={setProvider} options={Object.keys(required)} className="w-full" /></div>
            <div className="space-y-1">
              <Label htmlFor="upload-file">CSV or Excel file</Label>
              <label htmlFor="upload-file"
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]); }}
                className={cn("flex min-h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-dashed px-3 py-1.5 text-sm transition-colors hover:border-teal-700",
                  dragging ? "border-teal-700 bg-teal-50 text-teal-800" : "border-line-strong text-ink-2")}>
                <FileUp className="size-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{file ? file.name : dragging ? "Drop the file here" : "Choose or drop a .csv or .xlsx file"}</span>
                {file && <span className="tnum shrink-0 text-2xs text-ink-3">{fmtBytes(file.size)}</span>}
              </label>
              <input id="upload-file" type="file" accept={ACCEPT_ATTR} className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
          </div>
          <MethodNote>Required headers for {provider}: {(required[provider] || []).join(", ")}. Headers must match the supplied files literally (FD 3.1), so there is no column remapping. Excel workbooks use their first sheet; CSVs saved with “;” or “,” are both accepted.</MethodNote>
          {progress !== null && <Progress value={progress} label="Upload progress" />}
          <ErrorState error={error} />
          {preview && (
            <div className="space-y-3">
              <Notice tone={!preview.ok ? "crit" : preview.would_insert ? "info" : "ok"} title={preview.ok ? "Header check passed" : "Header check failed"}>{preview.message}</Notice>
              {!preview.ok && <p className="text-xs">Missing: {preview.missing_headers.join(", ")}</p>}
              {preview.ok && (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    {[["Rows", preview.rows], ["Would add", preview.would_insert], ["Already loaded", preview.duplicates], ["Unmatched people", (preview.identity?.unmatched ?? 0) + (preview.identity?.ambiguous ?? 0)]].map(([k, v]) => (
                      <div key={k as string} className="rounded-md border border-line px-3 py-2"><p className="text-2xs text-ink-2">{k}</p><p className="tnum text-lg font-semibold">{v as number}</p></div>
                    ))}
                  </div>
                  {preview.diagnostics && Object.keys(preview.diagnostics).length > 0 && <div className="flex flex-wrap gap-1.5">{Object.entries(preview.diagnostics).map(([k, v]) => <Badge key={k} tone="warn">{k} {v}</Badge>)}</div>}
                  {!!preview.sample?.length && (
                    <div className="overflow-x-auto rounded-md border border-line">
                      <table className="w-full text-2xs">
                        <thead><tr className="bg-subtle text-left text-ink-2">{["Row", "Identity", "Title", "Progress", "Completed", "Hours"].map((h) => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
                        <tbody>{preview.sample.map((r, i) => (
                          <tr key={i} className="border-t border-line"><td className="px-2 py-1">{String(r.source_row)}</td><td className="px-2 py-1">{String(r.identity)}</td><td className="max-w-56 truncate px-2 py-1">{String(r.title ?? r.content_id)}</td><td className="px-2 py-1">{r.progress === null ? "–" : String(r.progress)}</td><td className="px-2 py-1">{r.completed ? fmtDate(r.completion_date as string) : "No"}</td><td className="px-2 py-1">{r.hours === null ? "missing" : String(r.hours)}</td></tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          {result && <Notice tone="ok" title="Import finished">{result.file_name}: {result.rows_read} rows read, {result.rows_inserted} new, {result.rows_duplicate} duplicates skipped, {result.rows_error} errors. The import is audited.</Notice>}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>{result ? "Close" : "Cancel"}</Button>
          {!result && <Button variant="secondary" disabled={!file} loading={busy && !preview} onClick={runPreview}>Run preview</Button>}
          {!result && <Button variant="primary" disabled={!preview?.ok || !preview.would_insert} loading={busy && !!preview} onClick={runImport}>Import {preview?.would_insert ?? ""} rows</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
