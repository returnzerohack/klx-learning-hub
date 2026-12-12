"use client";

import * as React from "react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, FieldError } from "@/components/ui/input";
import { Segmented } from "@/components/ui/misc";
import { SimpleSelect } from "@/components/ui/select";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { ErrorState, MethodNote } from "@/components/data/states";
import { fmtDate } from "@/lib/format";
import type { Course } from "@/types/api";
import { CourseLink } from "@/features/catalogue/CourseDrawer";
import { CoursePicker } from "@/features/assignments/CoursePicker";

interface Asg { assignment_id: string; name: string; course_id: string; title: string; type: string; status: string; assigned_date: string | null; target_date: string | null; assigned_by_role: string | null; source: string; batch_ref: string | null }

export default function AssignmentsPage() {
  const { user, meta, refreshNotifications } = useShell();
  const lookups = useApi<{ bus: string[]; roles: string[] }>("/api/lookups");
  const team = useApi<{ members: { person_id: string; name: string }[] }>(user.role === "Manager" ? "/api/dashboard/team" : null);
  const list = useApi<Asg[]>("/api/assignments");
  const act = useAction();
  const [course, setCourse] = React.useState<Course | null>(null);
  const [type, setType] = React.useState<"Mandatory" | "Recommendation">(user.role === "Manager" ? "Recommendation" : "Mandatory");
  const [target, setTarget] = React.useState("");
  const [bu, setBu] = React.useState("");
  const [role, setRole] = React.useState("");
  const [teamQ, setTeamQ] = React.useState("");
  const [people, setPeople] = React.useState("");
  const [person, setPerson] = React.useState("");
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (meta && !target) { const d = new Date(meta.reference_date + "T00:00:00"); d.setDate(d.getDate() + 60); setTarget(d.toISOString().slice(0, 10)); }
  }, [meta, target]);

  const submit = () => {
    if (!course) return setErr("Choose a course.");
    if (type === "Mandatory" && !target) return setErr("A mandatory assignment needs a target date.");
    if (user.role === "Manager" && !person) return setErr("Choose a direct report.");
    setErr(null);
    act.run(async () => {
      const r = user.role === "Training"
        ? await api<{ created: number; selected: number; skipped_existing: number }>("/api/assignments/bulk", { body: { course_id: course.course_id, type, target_date: type === "Mandatory" ? target : null, bus: bu ? [bu] : null, roles: role ? [role] : null, teams: teamQ ? [teamQ] : null, person_ids: people ? people.split(/[\s,;]+/).filter(Boolean) : null } })
        : await api<{ created: number; selected: number; skipped_existing: number }>("/api/assignments", { body: { person_id: person, course_id: course.course_id, type, target_date: type === "Mandatory" ? target : null } });
      list.reload(); refreshNotifications();
      return r;
    }, (r) => user.role === "Training" ? `${r.created} assignment(s) created for ${r.selected} employees (${r.skipped_existing} already had it). Each was notified.` : "Saved. Your direct report was notified.");
  };

  const columns: ColumnDef<Asg, unknown>[] = [
    { header: "Employee", accessorKey: "name" },
    { header: "Course", accessorKey: "title", cell: ({ row: { original: a } }) => <div className="max-w-sm"><p className="text-ink"><CourseLink id={a.course_id}>{a.title}</CourseLink></p><p className="text-2xs text-ink-2">{a.assignment_id}{a.batch_ref ? `, ${a.batch_ref}` : ""}</p></div> },
    { header: "Type", accessorKey: "type", cell: ({ getValue }) => <Badge tone={getValue() === "Mandatory" ? "warn" : "teal"}>{getValue() as string}</Badge> },
    { header: "Status", accessorKey: "status" },
    { header: "Assigned", accessorKey: "assigned_date", cell: ({ getValue }) => <span className="tnum whitespace-nowrap">{fmtDate(getValue() as string)}</span> },
    { header: "Target", accessorKey: "target_date", cell: ({ getValue }) => <span className="tnum whitespace-nowrap">{getValue() ? fmtDate(getValue() as string) : "–"}</span> },
    { header: "By", accessorKey: "assigned_by_role", cell: ({ getValue }) => <span className="text-2xs text-ink-2">{(getValue() as string) || "Supplied fixture"}</span> },
  ];

  return (
    <>
      <PageHeader title={user.role === "Training" ? "Assignments" : "Assign and recommend"} />
      <Card>
        <CardHeader><CardTitle>New assignment</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1 md:col-span-2"><Label htmlFor="course">Course</Label><CoursePicker value={course} onChange={setCourse} /></div>
            <div className="space-y-1"><Label>Type</Label><Segmented label="Assignment type" value={type} onChange={setType} options={[{ value: "Mandatory", label: "Mandatory" }, { value: "Recommendation", label: "Recommendation" }]} /></div>
            {type === "Mandatory" && <div className="space-y-1"><Label htmlFor="target">Target date</Label><Input id="target" type="date" value={target} onChange={(e) => setTarget(e.target.value)} /></div>}
            {user.role === "Manager" ? (
              <div className="space-y-1"><Label>Direct report</Label><SimpleSelect label="Direct report" value={person} onChange={setPerson} placeholder="Choose a direct report" className="w-full" options={(team.data?.members || []).map((m) => ({ value: m.person_id, label: m.name }))} /></div>
            ) : (
              <>
                <div className="space-y-1"><Label>Business unit</Label><SimpleSelect label="Business unit" value={bu} onChange={setBu} allLabel="Any business unit" className="w-full" options={(lookups.data?.bus || []).filter((b) => b !== "Unknown")} /></div>
                <div className="space-y-1"><Label>Role</Label><SimpleSelect label="Role" value={role} onChange={setRole} allLabel="Any role" className="w-full" options={lookups.data?.roles || []} /></div>
                <div className="space-y-1"><Label htmlFor="team">Team contains</Label><Input id="team" value={teamQ} onChange={(e) => setTeamQ(e.target.value)} placeholder="e.g. CRM" /></div>
                <div className="space-y-1 md:col-span-2"><Label htmlFor="ids">Or specific person IDs</Label><Input id="ids" value={people} onChange={(e) => setPeople(e.target.value)} placeholder="HR00280 HR00031 (overrides the filters)" /></div>
              </>
            )}
          </div>
          <FieldError>{err}</FieldError>
          <div className="flex items-center gap-3">
            <Button variant="primary" onClick={submit} loading={act.busy}>{type === "Mandatory" ? "Assign mandatory course" : "Send recommendation"}</Button>
            <MethodNote>Recipients get an in-app notification; the assignment is audited.</MethodNote>
          </div>
        </CardContent>
      </Card>
      <Card className="mt-6 overflow-hidden">
        <CardHeader className="pb-3"><CardTitle>Assignment history</CardTitle></CardHeader>
        <ErrorState error={list.error} className="mx-5 mb-3" />
        <DataTable columns={columns} data={list.data || []} loading={list.loading} rowKey={(a) => a.assignment_id} pageSize={15} caption="Assignment history" empty="No assignments yet." />
      </Card>
    </>
  );
}
