"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing, CalendarClock, ClipboardPlus, ExternalLink, Sparkles } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger, Progress } from "@/components/ui/misc";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { StatusBadge, TrainingStatus } from "@/components/data/status";
import { EmptyState, ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { daysBetween, fmtDate, fmtNum, initials, relDays } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Obligation, PersonBrief, RateBlock } from "@/types/api";
import { CourseLink } from "@/features/catalogue/CourseDrawer";
import { ASSISTANT_COPY, assistantHref } from "@/features/assistant/copy";
import { AssignTrainingDialog } from "@/features/assignments/AssignTrainingDialog";

export interface Profile {
  person: PersonBrief & { manager_email?: string; entry_date?: string | null; internalization_date?: string | null };
  obligations: Obligation[];
  rates: { obligation_rate: RateBlock; training_obligation_rate: RateBlock; employee_status: Record<string, number> };
  assignments: { assignment_id: string; course_id: string; title: string; provider: string | null; type: string; status: string; target_date: string | null; assigned_by_role: string | null; url: string | null; course_active: boolean | null }[];
  recommendations: { assignment_id: string; course_id: string; title: string; provider: string | null; status: string; url: string | null; assigned_by: string | null }[];
  certifications: { cert_id: string; name: string; issuer: string; obtained: string | null; expiry: string | null; validation_state: string; role_relevant: boolean; affects_compliance: boolean; renews_cert_id: string | null; obligation: { compliance: string } | null }[];
  requests: { request_id: string; course_id: string | null; title: string | null; cost_eur: number; request_date: string | null; state: string; current_stage: string | null }[];
  platform: { provider: string; association: string; activity_records: number; last_activity: string | null; entitlement: string; entitlement_source: string; renewal_date: string | null }[];
  paths: { path_assignment_id: string; path_name: string; progress_display: string; progress: number | null; status: string; completed_mandatory: number; total_mandatory: number; target_date?: string | null }[];
  activity: { provider: string; title?: string; content_id: string; course_id: string | null; activity_date: string | null; status: string; progress: number | null; hours: number | null; source_file: string; source_row: number }[];
  activity_total: number;
}

type Act = Profile["activity"][number];

export function PersonProfile({ personId, self }: { personId: string; self?: boolean }) {
  const router = useRouter();
  const { user, meta, refreshNotifications } = useShell();
  const { data, error, loading, reload } = useApi<Profile>(`/api/people/${personId}`);
  const act = useAction();
  const [assignOpen, setAssignOpen] = React.useState(false);
  const ref = meta?.reference_date;

  if (loading && !data) return <Card><CardContent className="pt-5"><LoadingBlock rows={8} /></CardContent></Card>;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const p = data.person;
  const open = data.obligations.filter((o) => o.training_status !== "Completed" && o.kind === "training");
  const overdue = data.obligations.filter((o) => o.compliance === "Non-Compliant");
  const upcoming = data.obligations
    .filter((o) => o.compliance !== "Non-Compliant" && o.target_date && o.training_status !== "Completed" && ref && o.target_date >= ref)
    .sort((a, b) => (a.target_date || "").localeCompare(b.target_date || ""));
  const next = upcoming[0];
  const pendingRecs = data.recommendations.filter((r) => r.status === "Active");

  const accept = (ids?: string[]) =>
    act.run(async () => {
      const r = await api<{ accepted: string[] }>("/api/recommendations/accept", { body: { assignment_ids: ids ?? null } });
      reload();
      refreshNotifications();
      return r;
    }, (r) => `${r.accepted.length} recommendation(s) accepted. Recommendations do not change your compliance.`);

  const remind = () =>
    act.run(() => api("/api/reminders", { body: { person_id: p.person_id } }).then((r) => { refreshNotifications(); return r; }),
      `Reminder sent to ${p.name}. It appears in their notifications and in the audit trail.`);

  const oblColumns: ColumnDef<Obligation, unknown>[] = [
    { header: "Obligation", accessorKey: "title", cell: ({ row: { original: o } }) => (
      <div className="min-w-56 max-w-md">
        <p className="font-medium text-ink"><CourseLink id={o.course_id}>{o.title}</CourseLink></p>
        <p className="text-2xs text-ink-2">{o.kind === "certification" ? "Certification" : `Course ${o.course_id}`}, {o.sources.join(", ")}</p>
      </div>
    ) },
    { header: "Deadline", accessorKey: "target_date", cell: ({ row: { original: o } }) => (
      <div className="whitespace-nowrap">
        <p className="tnum">{fmtDate(o.target_date)}</p>
        <p className="text-2xs text-ink-2">{o.target_basis}</p>
      </div>
    ) },
    { header: "Compliance", accessorKey: "compliance", cell: ({ getValue }) => <StatusBadge status={getValue() as string} /> },
    { header: "Training status", accessorKey: "training_status", cell: ({ row: { original: o } }) => (
      <div>
        <TrainingStatus status={o.training_status} />
        {o.late && <p className="text-2xs text-ink-2">Completed after the deadline</p>}
        {o.progress !== null && o.training_status !== "Completed" && <p className="tnum text-2xs text-ink-2">{fmtNum(o.progress)}% progress</p>}
      </div>
    ) },
    { header: "Evidence", id: "evidence", enableSorting: false, cell: ({ row: { original: o } }) => (
      <span className="text-2xs text-ink-2">{o.evidence.length ? o.evidence.map((e) => `${e.provider}, ${e.source_file} row ${e.source_row}`).join("; ") : "No completion evidence"}</span>
    ) },
  ];

  const actColumns: ColumnDef<Act, unknown>[] = [
    { header: "Activity", accessorKey: "title", cell: ({ row: { original: a } }) => (
      <div className="max-w-sm"><p className="text-ink"><CourseLink id={a.course_id}>{a.title || a.content_id}</CourseLink></p><p className="text-2xs text-ink-2">{a.course_id || "Not in the catalogue"}</p></div>
    ) },
    { header: "Provider", accessorKey: "provider" },
    { header: "Date", accessorKey: "activity_date", cell: ({ getValue }) => <span className="tnum whitespace-nowrap">{fmtDate(getValue() as string)}</span> },
    { header: "Status", accessorKey: "status", cell: ({ getValue }) => <TrainingStatus status={getValue() as string} /> },
    { header: "Progress", accessorKey: "progress", meta: { align: "right" }, cell: ({ getValue }) => (getValue() === null ? "–" : `${fmtNum(getValue() as number)}%`) },
    { header: "Observed hours", accessorKey: "hours", meta: { align: "right" }, cell: ({ getValue }) => (getValue() === null ? <span className="text-ink-2">missing</span> : fmtNum(getValue() as number, 2)) },
    { header: "Source", id: "src", enableSorting: false, cell: ({ row: { original: a } }) => <span className="text-2xs text-ink-2">{a.source_file} row {a.source_row}</span> },
  ];

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <div className="grid gap-0 lg:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))]">
          <div className="flex items-start gap-4 p-5">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-navy text-sm font-semibold text-white">{initials(p.name)}</span>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-ink">{p.name}</h2>
              <p className="text-xs text-ink-2">{p.job_title || p.role || "Role unavailable"}, {p.bu}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <StatusBadge status={p.status} />
                <Badge tone="outline">{p.category === "KLx_Int" ? "Internal" : p.category === "KLx_Ext" ? "External" : "Category unavailable"}</Badge>
                <Badge tone="neutral">{p.code}</Badge>
              </div>
              {p.eligibility_diagnostic && <p className="mt-2 text-2xs text-warn-700">{p.eligibility_diagnostic}</p>}
            </div>
          </div>
          <Stat label="Obligations compliant" value={data.rates.obligation_rate.display}
            sub={`${data.rates.obligation_rate.numerator} of ${data.rates.obligation_rate.denominator}, At Risk included`} />
          <Stat label="Overdue" value={overdue.length.toLocaleString("en-GB")} tone={overdue.length ? "crit" : undefined}
            sub={`${open.length} open training obligation${open.length === 1 ? "" : "s"}`} />
          <Stat label="Next deadline" value={next ? fmtDate(next.target_date, { short: true }) : "None upcoming"}
            sub={next && ref ? `${next.title.slice(0, 48)}${next.title.length > 48 ? "…" : ""}, ${relDays(daysBetween(ref, next.target_date!))}` : "Overdue items are counted as Non-Compliant"} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-subtle/50 px-5 py-2.5">
          {user.role === "Manager" && !self && (
            <>
              <Button size="sm" variant="primary" onClick={() => setAssignOpen(true)}><ClipboardPlus /> Assign training</Button>
              <Button size="sm" variant="secondary" onClick={remind} loading={act.busy}><BellRing /> Send reminder</Button>
            </>
          )}
          {user.role !== "Finance" && (
            <Button size="sm" variant="secondary" onClick={() => router.push(assistantHref(self ? "Am I compliant?" : `Is ${p.name} compliant?`))}>
              <Sparkles /> {ASSISTANT_COPY.askButton}
            </Button>
          )}
          <span className="ml-auto text-2xs text-ink-2">Statuses evaluated on {ref ? fmtDate(ref) : "the reference date"}</span>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-5">
          <CardHeader><CardTitle>Deadlines</CardTitle></CardHeader>
          <CardContent>
            {overdue.length + upcoming.length === 0 ? (
              <EmptyState icon={CalendarClock} title="Nothing due" className="py-6">No open obligation with a deadline.</EmptyState>
            ) : (
              <ol className="space-y-1">
                {[...upcoming.slice(0, 6), ...overdue.slice(0, Math.max(0, 8 - Math.min(6, upcoming.length)))].map((o) => {
                  const days = ref && o.target_date ? daysBetween(ref, o.target_date) : null;
                  return (
                    <li key={o.key} className="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-subtle">
                      <span className={cn("tnum w-16 shrink-0 text-right text-xs font-medium", days !== null && days < 0 ? "text-crit-700" : days !== null && days <= 15 ? "text-warn-700" : "text-ink-2")}>
                        {days === null ? "–" : days < 0 ? `${-days}d late` : days === 0 ? "Today" : `${days}d`}
                      </span>
                      <CourseLink id={o.course_id} title={o.title} className="min-w-0 flex-1 truncate text-xs text-ink">{o.title}</CourseLink>
                      <StatusBadge status={o.compliance} />
                    </li>
                  );
                })}
              </ol>
            )}
            {overdue.length > 0 && <MethodNote className="mt-3">{overdue.length} overdue item{overdue.length === 1 ? "" : "s"} in total; the full list is in Obligations below.</MethodNote>}
          </CardContent>
        </Card>
        <Card className="xl:col-span-7">
          <CardHeader><CardTitle>Learning paths and platform access</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {data.paths.length ? data.paths.map((x) => (
              <div key={x.path_assignment_id}>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-ink">{x.path_name}</span>
                  <span className="tnum text-ink-2">{x.completed_mandatory} of {x.total_mandatory} mandatory modules, {x.progress_display}</span>
                </div>
                <Progress className="mt-1.5" value={x.progress ?? (x.total_mandatory ? (x.completed_mandatory / x.total_mandatory) * 100 : null)} label={`${x.path_name} progress`} />
              </div>
            )) : <p className="text-xs text-ink-2">No learning path assigned.</p>}
            <div className="grid gap-2 sm:grid-cols-3">
              {data.platform.map((x) => (
                <div key={x.provider} className="rounded-[var(--radius-control)] border border-line px-3 py-2">
                  <p className="text-xs font-medium text-ink">{x.provider}</p>
                  <p className="text-2xs text-ink-2">Licence: {x.entitlement}</p>
                  <p className="text-2xs text-ink-2">{x.activity_records ? `${x.activity_records} activity records` : "No activity"}</p>
                </div>
              ))}
            </div>
            <MethodNote>Activity shows an association only and never grants access. Without a supplied entitlement the licence state is Unknown.</MethodNote>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="obligations">
        <TabsList className="w-full overflow-x-auto">
          <TabsTrigger value="obligations">Obligations <Count n={data.obligations.length} /></TabsTrigger>
          <TabsTrigger value="recommendations">Recommendations <Count n={data.recommendations.length + data.assignments.filter((a) => a.type !== "Mandatory").length} /></TabsTrigger>
          <TabsTrigger value="certifications">Certifications <Count n={data.certifications.length} /></TabsTrigger>
          <TabsTrigger value="requests">Requests <Count n={data.requests.length} /></TabsTrigger>
          <TabsTrigger value="history">Learning history <Count n={data.activity_total} /></TabsTrigger>
        </TabsList>
        <TabsContent value="obligations" className="mt-4">
          <Card className="overflow-hidden">
            <DataTable columns={oblColumns} data={data.obligations} rowKey={(o) => o.key} pageSize={12}
              empty={`No obligations. ${p.eligibility_diagnostic || ""}`} caption="Obligations" />
          </Card>
        </TabsContent>
        <TabsContent value="recommendations" className="mt-4">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Recommended by a manager</CardTitle>
                {self && pendingRecs.length > 1 && <Button size="sm" onClick={() => accept()} loading={act.busy}>Accept all</Button>}
              </CardHeader>
              <CardContent>
                {data.recommendations.length ? (
                  <ul className="divide-y divide-line">
                    {data.recommendations.map((r) => (
                      <li key={r.assignment_id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <CourseLink id={r.course_id} className="block w-full truncate text-sm font-medium text-ink">{r.title}</CourseLink>
                          <p className="text-2xs text-ink-2">{r.provider}, {r.status === "Accepted" ? "accepted" : "awaiting your answer"}</p>
                        </div>
                        {self && r.status === "Active" && <Button size="sm" variant="subtle" onClick={() => accept([r.assignment_id])} disabled={act.busy}>Accept</Button>}
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-xs text-ink-2">No recommendations.</p>}
                <MethodNote className="mt-3">Recommendations never create a compliance obligation.</MethodNote>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Voluntary and approved enrolments</CardTitle></CardHeader>
              <CardContent>
                {data.assignments.filter((a) => a.type !== "Mandatory").length ? (
                  <ul className="divide-y divide-line">
                    {data.assignments.filter((a) => a.type !== "Mandatory").map((a) => (
                      <li key={a.assignment_id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <CourseLink id={a.course_id} className="block w-full truncate text-sm font-medium text-ink">{a.title}</CourseLink>
                          <p className="text-2xs text-ink-2">{a.type}{a.course_active === false ? ", course deactivated" : ""}</p>
                        </div>
                        {a.url && <a href={a.url} target="_blank" rel="noreferrer" className="text-ink-2 hover:text-ink" aria-label={`Open ${a.title}`}><ExternalLink className="size-4" /></a>}
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-xs text-ink-2">No voluntary enrolments yet. <Link href="/catalogue" className="text-teal-700 hover:underline">Browse the catalogue</Link></p>}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="certifications" className="mt-4">
          <Card className="overflow-hidden">
            <DataTable
              data={data.certifications}
              rowKey={(c) => c.cert_id}
              caption="Certifications"
              empty="No certifications registered."
              columns={[
                { header: "Certification", accessorKey: "name", cell: ({ row: { original: c } }) => (
                  <div><p className="font-medium text-ink">{c.name}</p><p className="text-2xs text-ink-2">{c.issuer}, {c.cert_id}{c.renews_cert_id ? `, renews ${c.renews_cert_id}` : ""}</p></div>
                ) },
                { header: "Expiry", accessorKey: "expiry", cell: ({ getValue }) => <span className="tnum">{fmtDate(getValue() as string)}</span> },
                { header: "Validation", accessorKey: "validation_state", cell: ({ getValue }) => <Badge tone={getValue() === "Validated" ? "ok" : getValue() === "Rejected" ? "crit" : "warn"}>{getValue() as string}</Badge> },
                { header: "Role relevant", accessorKey: "role_relevant", cell: ({ getValue }) => (getValue() ? "Yes" : "No") },
                { header: "Compliance effect", id: "effect", cell: ({ row: { original: c } }) => (c.affects_compliance && c.obligation ? <StatusBadge status={c.obligation.compliance} /> : <span className="text-2xs text-ink-2">Not counted</span>) },
              ]}
            />
          </Card>
        </TabsContent>
        <TabsContent value="requests" className="mt-4">
          <Card className="overflow-hidden">
            <DataTable
              data={data.requests}
              rowKey={(r) => r.request_id}
              caption="Training requests"
              empty="No training requests."
              columns={[
                { header: "Request", accessorKey: "title", cell: ({ row: { original: r } }) => <div><p className="font-medium text-ink"><CourseLink id={r.course_id}>{r.title || "Untitled"}</CourseLink></p><p className="text-2xs text-ink-2">{r.request_id}</p></div> },
                { header: "Date", accessorKey: "request_date", cell: ({ getValue }) => <span className="tnum">{fmtDate(getValue() as string)}</span> },
                { header: "Cost", accessorKey: "cost_eur", meta: { align: "right" }, cell: ({ getValue }) => `${fmtNum(getValue() as number, 2)} EUR` },
                { header: "State", accessorKey: "state", cell: ({ row: { original: r } }) => <Badge tone={r.state === "Approved" ? "ok" : r.state === "Rejected" ? "crit" : "warn"}>{r.state}{r.state === "Pending" && r.current_stage ? `, ${r.current_stage}` : ""}</Badge> },
              ]}
            />
          </Card>
        </TabsContent>
        <TabsContent value="history" className="mt-4">
          <Card className="overflow-hidden">
            <DataTable columns={actColumns} data={data.activity} pageSize={15} caption="Learning history" empty="No learning activity recorded." />
            {data.activity_total > data.activity.length && <p className="border-t border-line px-5 py-2 text-2xs text-ink-2">Showing the latest {data.activity.length} of {data.activity_total} records.</p>}
          </Card>
        </TabsContent>
      </Tabs>

      {user.role === "Manager" && !self && (
        <AssignTrainingDialog open={assignOpen} onOpenChange={setAssignOpen} person={{ person_id: p.person_id, name: p.name }} onAssigned={reload} />
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "crit" }) {
  return (
    <div className="border-t border-line p-5 lg:border-l lg:border-t-0">
      <p className="text-xs text-ink-2">{label}</p>
      <p className={cn("tnum mt-1 text-2xl font-semibold tracking-tight", tone === "crit" ? "text-crit-700" : "text-ink")}>{value}</p>
      {sub && <p className="mt-1 line-clamp-2 text-2xs text-ink-2">{sub}</p>}
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <span className="tnum rounded bg-subtle px-1.5 text-2xs font-medium text-ink-2">{n.toLocaleString("en-GB")}</span>;
}
