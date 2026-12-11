"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Button, Empty, ErrorText, Field, Input, Loading, Notice, PageHeader, Panel, Select } from "@/components/ui";

interface Course { course_id: string; title: string; provider: string; active: boolean; duration_hours: number | null }
interface Asg { assignment_id: string; name: string; title: string; type: string; status: string; assigned_date: string | null; target_date: string | null; assigned_by_role: string | null; source: string; batch_ref: string | null }

function CoursePicker({ value, onChange }: { value: Course | null; onChange: (c: Course | null) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Course[]>([]);
  useEffect(() => {
    if (q.length < 2) { setItems([]); return; }
    const t = setTimeout(() => api<{ items: Course[] }>(`/api/catalogue?active=true&limit=8&q=${encodeURIComponent(q)}`).then((r) => setItems(r.items)).catch(() => setItems([])), 200);
    return () => clearTimeout(t);
  }, [q]);
  if (value)
    return (
      <div className="flex items-center justify-between gap-2 rounded-[6px] border border-rule-strong px-2.5 py-1.5 text-sm">
        <span>{value.title} <span className="text-muted">({value.course_id})</span></span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  return (
    <div className="relative">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search active courses" className="w-full" />
      {items.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-[6px] border border-rule bg-surface shadow-sm">
          {items.map((c) => (
            <li key={c.course_id}>
              <button className="w-full px-3 py-1.5 text-left text-sm hover:bg-teal-soft" onClick={() => { onChange(c); setQ(""); }}>
                {c.title} <span className="text-xs text-muted">{c.provider}, {c.course_id}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Assignments() {
  const { user, meta, refreshBadge } = useShell();
  const lookups = useApi<{ bus: string[]; teams: string[]; roles: string[] }>("/api/lookups");
  const team = useApi<{ members: { person_id: string; name: string }[] }>(user.role === "Manager" ? "/api/dashboard/team" : null);
  const list = useApi<Asg[]>("/api/assignments");
  const act = useAction();
  const [course, setCourse] = useState<Course | null>(null);
  const [type, setType] = useState(user.role === "Manager" ? "Recommendation" : "Mandatory");
  const [target, setTarget] = useState("");
  const [bus, setBus] = useState<string[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [team_, setTeam] = useState("");
  const [people, setPeople] = useState("");
  const [person, setPerson] = useState("");

  useEffect(() => {
    if (meta && !target) {
      const d = new Date(meta.reference_date + "T00:00:00");
      d.setDate(d.getDate() + 60);
      setTarget(d.toISOString().slice(0, 10));
    }
  }, [meta, target]);

  const submit = () => act.run(async () => {
    if (!course) throw new Error("Choose a course first.");
    let r: { created?: number; selected?: number; skipped_existing?: number; created_flag?: boolean };
    if (user.role === "Training") {
      r = await api("/api/assignments/bulk", { body: { course_id: course.course_id, type, target_date: type === "Mandatory" ? target : null, bus: bus.length ? bus : null, roles: roles.length ? roles : null, teams: team_ ? [team_] : null, person_ids: people ? people.split(/[\s,;]+/).filter(Boolean) : null } });
    } else {
      r = await api("/api/assignments", { body: { person_id: person, course_id: course.course_id, type, target_date: type === "Mandatory" ? target : null } });
    }
    list.reload(); refreshBadge();
    return r;
  }, (r) => user.role === "Training" ? `${r.created} assignment(s) created for ${r.selected} selected employees (${r.skipped_existing} already had it). Each employee was notified.` : "Saved. Your direct report was notified.");

  const multi = (vals: string[], set: (v: string[]) => void) => (e: React.ChangeEvent<HTMLSelectElement>) => set(Array.from(e.target.selectedOptions).map((o) => o.value));

  return (
    <>
      <PageHeader
        title={user.role === "Training" ? "Assignments" : "Assign and recommend"}
        intro={user.role === "Training"
          ? "Assign a course to selected employees, business units, departments or roles. A mandatory assignment needs a target date and creates one obligation per person; a recommendation never affects compliance."
          : "Recommend optional courses to your direct reports, or assign a mandatory course with a target date."}
      />
      {act.message && <div className="mb-4"><Notice kind={act.message.kind}>{act.message.text}</Notice></div>}
      <Panel title="New assignment" className="mb-5">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Course"><CoursePicker value={course} onChange={setCourse} /></Field>
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="Mandatory">Mandatory (creates an obligation)</option>
              <option value="Recommendation">Recommendation (optional)</option>
            </Select>
          </Field>
          {type === "Mandatory" && <Field label="Target date"><Input type="date" value={target} onChange={(e) => setTarget(e.target.value)} /></Field>}
          {user.role === "Manager" ? (
            <Field label="Direct report">
              <Select value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Choose a direct report</option>
                {team.data?.members.map((m) => <option key={m.person_id} value={m.person_id}>{m.name}</option>)}
              </Select>
            </Field>
          ) : (
            <>
              <Field label="Business units" hint="Hold Ctrl or Cmd to select several">
                <Select multiple size={5} value={bus} onChange={multi(bus, setBus)}>{lookups.data?.bus.filter((b) => b !== "Unknown").map((b) => <option key={b}>{b}</option>)}</Select>
              </Field>
              <Field label="Roles">
                <Select multiple size={5} value={roles} onChange={multi(roles, setRoles)}>{lookups.data?.roles.map((r) => <option key={r}>{r}</option>)}</Select>
              </Field>
              <Field label="Department or team (contains)"><Input value={team_} onChange={(e) => setTeam(e.target.value)} placeholder="e.g. CRM" /></Field>
              <Field label="Or specific person IDs" hint="Overrides the filters, e.g. HR00280 HR00031"><Input value={people} onChange={(e) => setPeople(e.target.value)} /></Field>
            </>
          )}
        </div>
        <div className="mt-4">
          <Button variant="primary" onClick={submit} disabled={act.busy || !course || (user.role === "Manager" && !person)}>
            {type === "Mandatory" ? "Assign mandatory course" : "Send recommendation"}
          </Button>
        </div>
      </Panel>
      <Panel title="Assignment history">
        <ErrorText error={list.error} />
        {list.loading && !list.data ? <Loading /> : list.data && (
          <div className="-m-4 max-h-[32rem] overflow-auto">
            <table className="ledger">
              <thead><tr><th>Employee</th><th>Course</th><th>Type</th><th>Status</th><th>Assigned</th><th>Target</th><th>By</th></tr></thead>
              <tbody>
                {list.data.slice(0, 300).map((a) => (
                  <tr key={a.assignment_id}>
                    <td>{a.name}</td>
                    <td className="max-w-xs">{a.title}<div className="text-xs text-muted">{a.assignment_id}{a.batch_ref ? `, ${a.batch_ref}` : ""}</div></td>
                    <td>{a.type}</td>
                    <td>{a.status}</td>
                    <td className="tnum whitespace-nowrap">{fmtDate(a.assigned_date)}</td>
                    <td className="tnum whitespace-nowrap">{a.target_date ? fmtDate(a.target_date) : "–"}</td>
                    <td className="text-xs text-muted">{a.assigned_by_role || "Supplied fixture"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!list.data.length && <Empty>No assignments yet.</Empty>}
          </div>
        )}
      </Panel>
    </>
  );
}
