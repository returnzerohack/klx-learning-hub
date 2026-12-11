"use client";

import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { fmtNum } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Button, Empty, ErrorText, Field, Input, Loading, Notice, PageHeader, Panel, Select, Textarea } from "@/components/ui";

interface Course { course_id: string; provider: string; provider_content_id: string; title: string; description: string; category: string; duration_hours: number | null; cost_eur: number; active: boolean; external_url: string; url_provenance: string; source: string }
type Draft = { title: string; description: string; category: string; duration_hours: string; cost_eur: string; provider: string; external_url: string };
const EMPTY: Draft = { title: "", description: "", category: "Strategic", duration_hours: "", cost_eur: "0", provider: "LinkedIn", external_url: "https://" };

export default function Catalogue() {
  const { user, refreshBadge } = useShell();
  const [q, setQ] = useState("");
  const [provider, setProvider] = useState("");
  const [active, setActive] = useState(user.role === "Training" ? "" : "true");
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(0);
  const url = useMemo(() => {
    const p = new URLSearchParams({ limit: "40", offset: String(offset), t: String(tick) });
    if (q) p.set("q", q);
    if (provider) p.set("provider", provider);
    if (active) p.set("active", active);
    return `/api/catalogue?${p}`;
  }, [q, provider, active, offset, tick]);
  const { data, error, loading } = useApi<{ total: number; items: Course[] }>(url);
  const act = useAction();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [requesting, setRequesting] = useState<Course | null>(null);
  const [req, setReq] = useState({ cost_eur: "0", duration_hours: "", justification: "", cost_centre: "" });
  const [suggestQ, setSuggestQ] = useState("");
  const [suggest, setSuggest] = useState<{ courses: (Course & { url: string; score: number })[]; grounding: string } | null>(null);
  const refresh = () => { setTick((t) => t + 1); refreshBadge(); };

  const save = () => draft && act.run(async () => {
    const body = { ...draft, duration_hours: draft.duration_hours === "" ? null : Number(draft.duration_hours), cost_eur: Number(draft.cost_eur) };
    const r = editing ? await api<Course>(`/api/catalogue/${editing}`, { method: "PATCH", body }) : await api<Course>("/api/catalogue", { body });
    setDraft(null); setEditing(null); refresh();
    return r;
  }, (r) => `${r.course_id} saved.`);

  const toggle = (c: Course) => act.run(async () => {
    const r = await api<Course>(`/api/catalogue/${c.course_id}/${c.active ? "deactivate" : "activate"}`, { method: "POST" });
    refresh();
    return r;
  }, (r) => r.active ? `${r.course_id} reactivated.` : `${r.course_id} deactivated. New enrolments and assignments are blocked; existing mandatory obligations keep their target dates and can still be completed.`);

  const enrol = (c: Course) => act.run(() => api(`/api/enrolments`, { body: { course_id: c.course_id } }).then((r) => { refresh(); return r; }), `Enrolled in ${c.title}. Free voluntary enrolment needs no approval and does not change your compliance.`);

  const submitRequest = () => requesting && act.run(async () => {
    const r = await api<{ request_id: string; stages: string[] }>("/api/requests", { body: { course_id: requesting.course_id, cost_eur: Number(req.cost_eur), duration_hours: req.duration_hours ? Number(req.duration_hours) : null, justification: req.justification, cost_centre: req.cost_centre || null } });
    setRequesting(null); refresh();
    return r;
  }, (r) => `Request ${r.request_id} submitted. Approval path: ${r.stages.join(", then ")}.`);

  const runSuggest = () => act.run(async () => { setSuggest(await api(`/api/ai/catalogue-suggest?q=${encodeURIComponent(suggestQ)}`)); return true; });

  return (
    <>
      <PageHeader
        title="Training catalogue"
        intro="External learning opportunities from IFCAM, LinkedIn Learning and Pluralsight. Links open the provider; content is not hosted here."
        actions={user.role === "Training" && <Button variant="primary" onClick={() => { setDraft(EMPTY); setEditing(null); }}>New catalogue entry</Button>}
      />
      {act.message && <div className="mb-4"><Notice kind={act.message.kind}>{act.message.text}</Notice></div>}
      {draft && (
        <Panel title={editing ? `Edit ${editing}` : "New catalogue entry"} className="mb-5">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Title"><Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
            <Field label="Provider" hint="Required for an active entry"><Input value={draft.provider} onChange={(e) => setDraft({ ...draft, provider: e.target.value })} /></Field>
            <Field label="Description"><Textarea rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
            <Field label="External URL" hint="Required for an active entry (http or https)"><Input value={draft.external_url} onChange={(e) => setDraft({ ...draft, external_url: e.target.value })} /></Field>
            <Field label="Category"><Input value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Duration (hours)"><Input type="number" step="0.25" value={draft.duration_hours} onChange={(e) => setDraft({ ...draft, duration_hours: e.target.value })} /></Field>
              <Field label="Cost (EUR)"><Input type="number" step="1" value={draft.cost_eur} onChange={(e) => setDraft({ ...draft, cost_eur: e.target.value })} /></Field>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={save} disabled={act.busy}>Save entry</Button>
            <Button onClick={() => { setDraft(null); setEditing(null); }}>Cancel</Button>
          </div>
        </Panel>
      )}
      {requesting && (
        <Panel title={`Request: ${requesting.title}`} className="mb-5">
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Cost (EUR)" hint="Paid requests also need Finance approval"><Input type="number" value={req.cost_eur} onChange={(e) => setReq({ ...req, cost_eur: e.target.value })} /></Field>
            <Field label="Duration (hours)"><Input type="number" value={req.duration_hours} placeholder={requesting.duration_hours?.toString() || ""} onChange={(e) => setReq({ ...req, duration_hours: e.target.value })} /></Field>
            <Field label="Cost centre (if known)"><Input value={req.cost_centre} onChange={(e) => setReq({ ...req, cost_centre: e.target.value })} /></Field>
            <Field label="Justification"><Input value={req.justification} onChange={(e) => setReq({ ...req, justification: e.target.value })} /></Field>
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={submitRequest} disabled={act.busy || !req.justification.trim()}>Submit request</Button>
            <Button onClick={() => setRequesting(null)}>Cancel</Button>
          </div>
        </Panel>
      )}
      <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
        <div>
          <div className="mb-3 flex flex-wrap gap-2">
            <Input placeholder="Search title, description, provider" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} className="w-72" />
            <Select value={provider} onChange={(e) => { setProvider(e.target.value); setOffset(0); }} aria-label="Provider">
              <option value="">All providers</option><option>IFCAM</option><option>LinkedIn</option><option>Pluralsight</option>
            </Select>
            <Select value={active} onChange={(e) => { setActive(e.target.value); setOffset(0); }} aria-label="State">
              <option value="">Active and inactive</option><option value="true">Active only</option><option value="false">Inactive only</option>
            </Select>
          </div>
          <ErrorText error={error} />
          {loading && !data ? <Loading what="catalogue" /> : data && (
            <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
              <table className="ledger">
                <thead><tr><th>Course</th><th>Provider</th><th className="num">Hours</th><th className="num">EUR</th><th>State</th><th></th></tr></thead>
                <tbody>
                  {data.items.map((c) => (
                    <tr key={c.course_id}>
                      <td className="max-w-md">
                        <a href={c.external_url} target="_blank" rel="noreferrer" className="font-medium text-teal-dark hover:underline">{c.title}</a>
                        <div className="text-xs text-muted">{c.course_id}, {c.category}{c.description ? `, ${c.description}` : ""}</div>
                      </td>
                      <td>{c.provider}</td>
                      <td className="num">{c.duration_hours === null ? "–" : fmtNum(c.duration_hours, 2)}</td>
                      <td className="num">{fmtNum(c.cost_eur, 0)}</td>
                      <td>{c.active ? "Active" : <span className="text-crit">Inactive</span>}</td>
                      <td className="whitespace-nowrap text-right">
                        {user.role === "Employee" && c.active && (
                          <span className="flex justify-end gap-1">
                            {c.cost_eur === 0 && <Button size="sm" onClick={() => enrol(c)} disabled={act.busy}>Enrol</Button>}
                            <Button size="sm" onClick={() => { setRequesting(c); setReq({ cost_eur: String(c.cost_eur), duration_hours: "", justification: "", cost_centre: "" }); }}>Request</Button>
                          </span>
                        )}
                        {user.role === "Training" && (
                          <span className="flex justify-end gap-1">
                            <Button size="sm" onClick={() => { setEditing(c.course_id); setDraft({ title: c.title, description: c.description, category: c.category, duration_hours: c.duration_hours?.toString() || "", cost_eur: String(c.cost_eur), provider: c.provider, external_url: c.external_url }); }}>Edit</Button>
                            <Button size="sm" variant={c.active ? "danger" : "secondary"} onClick={() => toggle(c)} disabled={act.busy}>{c.active ? "Deactivate" : "Activate"}</Button>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.items.length && <Empty>No course matches. Try another search term.</Empty>}
              <div className="flex items-center justify-between border-t border-rule px-3 py-2 text-xs text-muted">
                <span className="tnum">{data.total} courses</span>
                <span className="flex gap-2">
                  <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 40))}>Previous</Button>
                  <Button size="sm" disabled={offset + 40 >= data.total} onClick={() => setOffset(offset + 40)}>Next</Button>
                </span>
              </div>
            </div>
          )}
        </div>
        <Panel title="Suggest courses with AI">
          <p className="mb-2 text-xs text-muted">Describe a need. Suggestions come only from catalogue entries, with their catalogue links.</p>
          <div className="flex gap-2">
            <Input value={suggestQ} onChange={(e) => setSuggestQ(e.target.value)} placeholder="e.g. prompt engineering for analysts" className="flex-1" onKeyDown={(e) => e.key === "Enter" && suggestQ && runSuggest()} />
            <Button onClick={runSuggest} disabled={!suggestQ || act.busy}>Suggest</Button>
          </div>
          {suggest && (
            <ul className="mt-3 divide-y divide-rule">
              {suggest.courses.map((c) => (
                <li key={c.course_id} className="py-2 text-sm">
                  <a href={c.url} target="_blank" rel="noreferrer" className="font-medium text-teal-dark hover:underline">{c.title}</a>
                  <div className="text-xs text-muted">{c.provider}, {c.course_id}{c.duration_hours ? `, ${fmtNum(c.duration_hours, 1)} h` : ""}</div>
                </li>
              ))}
              {!suggest.courses.length && <Empty>No catalogue course matches that need.</Empty>}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
