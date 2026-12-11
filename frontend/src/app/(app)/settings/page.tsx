"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Button, ErrorText, Field, Input, Loading, Notice, PageHeader, Panel, Select, Textarea } from "@/components/ui";

interface Settings { values: Record<string, unknown>; editable: { key: string; label: string; type: string }[]; can_edit: boolean; updated_by: string | null; updated_at: string | null; fixed: Record<string, unknown> }

export default function SettingsPage() {
  const { refreshMeta } = useShell();
  const { data, error, loading, reload } = useApi<Settings>("/api/settings");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const act = useAction();
  useEffect(() => {
    if (!data) return;
    const d: Record<string, string> = {};
    for (const e of data.editable) {
      const v = data.values[e.key];
      d[e.key] = e.type === "json" ? JSON.stringify(v, null, 1) : v === null || v === undefined ? "" : String(v);
    }
    setDraft(d);
  }, [data]);
  if (loading && !data) return <Loading what="parameters" />;
  if (error || !data) return <ErrorText error={error} />;

  const save = () => act.run(async () => {
    const patch: Record<string, unknown> = {};
    for (const e of data.editable) {
      const raw = draft[e.key];
      const cur = data.values[e.key];
      let v: unknown = raw;
      if (e.type === "json") v = JSON.parse(raw);
      else if (e.type === "integer") v = parseInt(raw, 10);
      else if (e.type === "number") v = parseFloat(raw);
      else if (e.type === "boolean") v = raw === "true";
      else if (e.type === "date") v = raw || null;
      if (JSON.stringify(v) !== JSON.stringify(cur)) patch[e.key] = v;
    }
    if (!Object.keys(patch).length) throw new Error("Nothing changed.");
    const r = await api<{ changed: string[] }>("/api/settings", { method: "PUT", body: patch });
    reload(); refreshMeta();
    return r;
  }, (r) => `Saved ${r.changed.join(", ")}. Statuses, dashboards and AI answers are recalculated; the change is in the audit trail.`);

  const restore = () => act.run(async () => {
    const r = await api<{ changed: string[] }>("/api/settings/restore-defaults", { method: "POST" });
    reload(); refreshMeta();
    return r;
  }, (r) => r.changed.length ? `Defaults restored (${r.changed.join(", ")}). Results match the baseline again.` : "Already on defaults.");

  const simple = data.editable.filter((e) => e.type !== "json");
  const json = data.editable.filter((e) => e.type === "json");
  return (
    <>
      <PageHeader title="Rules and parameters" intro="Variable rules applied by every calculation. Defaults are initialization fixtures, not corporate policy. Saving recalculates results without deleting audit events, approval decisions or notification history."
        actions={data.can_edit && <><Button onClick={restore} disabled={act.busy}>Restore defaults</Button><Button variant="primary" onClick={save} disabled={act.busy}>Save changes</Button></>} />
      {act.message && <div className="mb-4"><Notice kind={act.message.kind}>{act.message.text}</Notice></div>}
      <p className="mb-4 text-xs text-muted">Last changed by {data.updated_by || "system"}{data.updated_at ? ` on ${new Date(data.updated_at + "Z").toLocaleString("en-GB")}` : ""}. Fixed: approval sequence Manager, Training, Finance (paid only); 28 IFCAM output columns in fixed order.</p>
      <Panel title="Dates, windows and defaults" className="mb-5">
        <div className="grid gap-4 md:grid-cols-3">
          {simple.map((e) => (
            <Field key={e.key} label={e.label}>
              {e.type === "boolean" ? (
                <Select disabled={!data.can_edit} value={draft[e.key] || "false"} onChange={(x) => setDraft({ ...draft, [e.key]: x.target.value })}>
                  <option value="true">Yes</option><option value="false">No</option>
                </Select>
              ) : (
                <Input disabled={!data.can_edit} type={e.type === "date" ? "date" : e.type === "string" ? "text" : "number"} value={draft[e.key] ?? ""} onChange={(x) => setDraft({ ...draft, [e.key]: x.target.value })} />
              )}
            </Field>
          ))}
        </div>
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        {json.map((e) => (
          <Panel key={e.key} title={e.label}>
            <Textarea disabled={!data.can_edit} rows={e.key === "pifor_rules" ? 18 : 6} className="w-full font-mono text-xs" value={draft[e.key] ?? ""} onChange={(x) => setDraft({ ...draft, [e.key]: x.target.value })} />
          </Panel>
        ))}
      </div>
    </>
  );
}
