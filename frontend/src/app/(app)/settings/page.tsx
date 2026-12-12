"use client";

import * as React from "react";
import { RotateCcw, Save } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { PageHeader } from "@/layouts/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/misc";
import { ErrorState, LoadingBlock, Notice } from "@/components/data/states";
import { fmtDateTime } from "@/lib/format";
import { WhatsAppCard } from "@/features/whatsapp/WhatsAppCard";

interface Settings { values: Record<string, unknown>; editable: { key: string; label: string; type: string }[]; can_edit: boolean; updated_by: string | null; updated_at: string | null }

export default function SettingsPage() {
  const s = useApi<Settings>("/api/settings");
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [err, setErr] = React.useState<string | null>(null);
  const act = useAction();
  React.useEffect(() => {
    if (!s.data) return;
    const d: Record<string, string> = {};
    for (const e of s.data.editable) { const v = s.data.values[e.key]; d[e.key] = e.type === "json" ? JSON.stringify(v, null, 1) : v === null || v === undefined ? "" : String(v); }
    setDraft(d);
  }, [s.data]);
  if (s.loading && !s.data) return <LoadingBlock rows={8} />;
  if (!s.data) return <ErrorState error={s.error} onRetry={s.reload} />;
  const data = s.data;
  const save = () => {
    const patch: Record<string, unknown> = {};
    try {
      for (const e of data.editable) {
        const raw = draft[e.key];
        let v: unknown = raw;
        if (e.type === "json") v = JSON.parse(raw);
        else if (e.type === "integer") v = parseInt(raw, 10);
        else if (e.type === "number") v = parseFloat(raw);
        else if (e.type === "boolean") v = raw === "true";
        else if (e.type === "date") v = raw || null;
        if (JSON.stringify(v) !== JSON.stringify(data.values[e.key])) patch[e.key] = v;
      }
    } catch { setErr("One of the JSON fields is not valid JSON."); return; }
    if (!Object.keys(patch).length) { setErr("Nothing changed."); return; }
    setErr(null);
    act.run(async () => { const r = await api<{ changed: string[] }>("/api/settings", { method: "PUT", body: patch }); s.reload(); return r; },
      (r) => `Saved ${r.changed.join(", ")}. Statuses, dashboards and AI answers are recalculated; the change is audited.`);
  };
  const restore = () => act.run(async () => { const r = await api<{ changed: string[] }>("/api/settings/restore-defaults", { method: "POST" }); s.reload(); return r; },
    (r) => (r.changed.length ? `Defaults restored (${r.changed.join(", ")}).` : "Already on defaults."));
  const simple = data.editable.filter((e) => e.type !== "json");
  const json = data.editable.filter((e) => e.type === "json");
  return (
    <>
      <PageHeader title="Rules and parameters" description="Variable rules applied by every calculation. Defaults are initialization fixtures, not corporate policy. Saving recalculates results without deleting audit events, decisions or notifications."
        actions={data.can_edit && <><Button variant="secondary" onClick={restore} loading={act.busy}><RotateCcw /> Restore defaults</Button><Button variant="primary" onClick={save} loading={act.busy}><Save /> Save changes</Button></>} />
      {!data.can_edit && <Notice className="mb-4">Read only: only a Training session can change parameters.</Notice>}
      {err && <Notice tone="crit" className="mb-4">{err}</Notice>}
      <p className="mb-4 text-xs text-ink-2">Last changed by {data.updated_by || "system"}{data.updated_at ? ` on ${fmtDateTime(data.updated_at + "Z")}` : ""}. Fixed: approval sequence Manager, Training, Finance (paid only); the 28 IFCAM output columns and their order.</p>
      <WhatsAppCard className="mb-4" />
      <Card>
        <CardHeader><CardTitle>Dates, windows and defaults</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          {simple.map((e) => (
            <div key={e.key} className="space-y-1">
              <Label htmlFor={`p-${e.key}`}>{e.label}</Label>
              {e.type === "boolean" ? (
                <div className="flex h-9 items-center"><Switch id={`p-${e.key}`} disabled={!data.can_edit} checked={draft[e.key] === "true"} onCheckedChange={(v) => setDraft({ ...draft, [e.key]: String(v) })} /></div>
              ) : (
                <Input id={`p-${e.key}`} disabled={!data.can_edit} type={e.type === "date" ? "date" : e.type === "string" ? "text" : "number"} value={draft[e.key] ?? ""} onChange={(x) => setDraft({ ...draft, [e.key]: x.target.value })} />
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {json.map((e) => (
          <Card key={e.key}>
            <CardHeader><CardTitle>{e.label}</CardTitle></CardHeader>
            <CardContent><Textarea aria-label={e.label} disabled={!data.can_edit} rows={e.key === "pifor_rules" ? 18 : 6} className="text-xs" style={{ fontFamily: "ui-monospace, Menlo, monospace" }} value={draft[e.key] ?? ""} onChange={(x) => setDraft({ ...draft, [e.key]: x.target.value })} /></CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
