"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Button, ErrorText, Field, Loading, Notice, PageHeader, Panel, Select } from "@/components/ui";

interface Batch { id: number; provider: string; file_name: string; started_at: string; actor: string; rows_read: number; rows_inserted: number; rows_duplicate: number; rows_error: number }
interface Diag { id: number; provider: string; source_file: string; source_row: number | null; severity: string; code: string; message: string }

export default function Imports() {
  const b = useApi<{ batches: Batch[]; diagnostic_counts: Record<string, number> }>("/api/imports");
  const [code, setCode] = useState("");
  const d = useApi<{ total: number; items: Diag[]; movements: { movement_id: string; scenario: string; status: string; changes?: string[] }[] }>(`/api/imports/diagnostics?limit=100${code ? `&code=${code}` : ""}`);
  const inv = useApi<{ key: string; file: string; records: number; fields: number; status: string }[]>("/api/data/inventory");
  const act = useAction();
  const [provider, setProvider] = useState("IFCAM");
  const [file, setFile] = useState<File | null>(null);

  const reimport = () => act.run(async () => {
    const r = await api<Batch[]>("/api/imports/reimport", { method: "POST" });
    b.reload(); d.reload();
    return r;
  }, (r) => `Re-imported ${r.length} files: ${r.map((x) => `${x.provider} ${x.rows_inserted} new, ${x.rows_duplicate} duplicates skipped`).join("; ")}.`);

  const upload = () => file && act.run(async () => {
    const fd = new FormData();
    fd.set("provider", provider);
    fd.set("file", file);
    const r = await api<Batch>("/api/imports/upload", { form: fd });
    b.reload(); d.reload();
    return r;
  }, (r) => `${r.file_name}: ${r.rows_read} rows read, ${r.rows_inserted} new, ${r.rows_duplicate} duplicates skipped, ${r.rows_error} errors.`);

  return (
    <>
      <PageHeader title="Imports and diagnostics" intro="Provider extracts are imported without live integration. Each row keeps its file and row number; importing the same rows again adds nothing; unmatched people stay in diagnostics instead of being guessed."
        actions={<Button variant="primary" onClick={reimport} disabled={act.busy}>Re-import supplied provider files</Button>} />
      {act.message && <div className="mb-4"><Notice kind={act.message.kind}>{act.message.text}</Notice></div>}
      <div className="mb-5 grid gap-5 lg:grid-cols-[1fr_22rem]">
        <Panel title="Import history">
          <ErrorText error={b.error} />
          {!b.data ? <Loading /> : (
            <div className="-m-4 overflow-x-auto">
              <table className="ledger">
                <thead><tr><th>Provider</th><th>File</th><th>When</th><th>By</th><th className="num">Read</th><th className="num">New</th><th className="num">Duplicates</th><th className="num">Errors</th></tr></thead>
                <tbody>
                  {b.data.batches.map((x) => (
                    <tr key={x.id}>
                      <td>{x.provider}</td><td className="text-xs">{x.file_name}</td>
                      <td className="text-xs">{new Date(x.started_at + "Z").toLocaleString("en-GB")}</td><td className="text-xs">{x.actor}</td>
                      <td className="num">{x.rows_read}</td><td className="num">{x.rows_inserted}</td><td className="num">{x.rows_duplicate}</td><td className="num">{x.rows_error}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title="Upload a provider file">
          <div className="flex flex-col gap-3">
            <Field label="Provider format">
              <Select value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option>IFCAM</option><option>LinkedIn</option><option>Pluralsight</option><option>Supplementary</option>
              </Select>
            </Field>
            <Field label="CSV file" hint="Original headers are required"><input type="file" accept=".csv" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-sm" /></Field>
            <Button onClick={upload} disabled={!file || act.busy}>Import file</Button>
          </div>
        </Panel>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Row diagnostics" aside={
          <Select value={code} onChange={(e) => setCode(e.target.value)} aria-label="Diagnostic code">
            <option value="">All codes</option>
            {b.data && Object.entries(b.data.diagnostic_counts).map(([k, v]) => <option key={k} value={k}>{k} ({v})</option>)}
          </Select>
        }>
          {!d.data ? <Loading /> : (
            <div className="-m-4 max-h-96 overflow-auto">
              <table className="ledger">
                <thead><tr><th>Code</th><th>Source</th><th>Message</th></tr></thead>
                <tbody>
                  {d.data.items.map((x) => (
                    <tr key={x.id}><td className="text-xs font-medium">{x.code}</td><td className="text-xs">{x.source_file} row {x.source_row}</td><td className="text-xs">{x.message}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <div className="flex flex-col gap-5">
          <Panel title="Employee movements">
            {d.data && (
              <ul className="text-sm">
                {d.data.movements.map((m) => (
                  <li key={m.movement_id} className="flex justify-between border-b border-rule py-1 last:border-0">
                    <span>{m.movement_id} {m.scenario}</span><span className="text-xs text-muted">{m.status}{m.changes?.length ? `: ${m.changes.join(", ")}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted">Each MovementID is applied once when its effective date is on or before the reference date.</p>
          </Panel>
          <Panel title="Supplied datasets">
            {inv.data && (
              <ul className="text-xs">
                {inv.data.map((x) => (
                  <li key={x.key} className="flex justify-between gap-2 border-b border-rule py-1 last:border-0"><span className="truncate">{x.file || x.key}</span><span className="tnum shrink-0 text-muted">{x.records} rows, {x.fields} fields</span></li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
