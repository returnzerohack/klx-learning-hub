"use client";

import * as React from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Clock, Plus, Search, ShieldCheck, Sparkles } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi, useDebounced } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader, SectionTitle } from "@/layouts/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea, FieldError } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/select";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { StatusBadge } from "@/components/data/status";
import { fmtDate, fmtNum } from "@/lib/format";
import { qs } from "@/lib/utils";
import type { Course, Page } from "@/types/api";
import { COURSE_CHANGED, RequestDialog, useCourseDrawer, type CatalogueInsights as Insights } from "@/features/catalogue/CourseDrawer";

interface Recs { manager_recommendations: { course_id: string; title: string | null; provider: string | null; status: string }[]; grounded_suggestions: { course_id: string; title: string; provider: string; reason: string }[] }

const PAGE = 24;

function CataloguePage() {
  const params = useSearchParams();
  const { user, refreshNotifications } = useShell();
  const [q, setQ] = React.useState("");
  const dq = useDebounced(q, 300);
  const [provider, setProvider] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [mandatoryOnly, setMandatoryOnly] = React.useState("");
  const [active, setActive] = React.useState(user.role === "Training" ? "" : "true");
  const [offset, setOffset] = React.useState(0);
  React.useEffect(() => setOffset(0), [dq, provider, category, active]);
  const list = useApi<Page<Course>>(`/api/catalogue${qs({ q: dq, provider, category, active, limit: mandatoryOnly ? 500 : PAGE, offset: mandatoryOnly ? 0 : offset })}`);
  const ins = useApi<Insights>("/api/catalogue/insights");
  const recs = useApi<Recs>(user.role === "Employee" ? "/api/recommendations/me" : null);
  const { openCourse, setEditHandler } = useCourseDrawer();
  const setDetail = (c: Course) => openCourse(c);
  const [requesting, setRequesting] = React.useState<Course | null>(null);
  const [editing, setEditing] = React.useState<Course | "new" | null>(null);
  const act = useAction();

  React.useEffect(() => {
    setEditHandler((c) => setEditing(c));
    return () => setEditHandler(null);
  }, [setEditHandler]);
  React.useEffect(() => {
    const reload = () => list.reload();
    window.addEventListener(COURSE_CHANGED, reload);
    return () => window.removeEventListener(COURSE_CHANGED, reload);
  }, [list.reload]);
  React.useEffect(() => {
    const id = params.get("course");
    if (!id) return;
    if (params.get("edit") === "1") api<Course>(`/api/courses/${encodeURIComponent(id)}`).then(setEditing).catch(() => undefined);
    else openCourse(id);
  }, [params, openCourse]);

  const items = (list.data?.items || []).filter((c) => !mandatoryOnly || (ins.data?.mandatory[c.course_id]?.length ?? 0) > 0);
  const enrol = (c: Course) => act.run(() => api("/api/enrolments", { body: { course_id: c.course_id } }).then((r) => { refreshNotifications(); return r; }),
    `Added ${c.title} to your learning plan. Voluntary enrolment needs no approval and does not change compliance.`);

  return (
    <>
      <PageHeader title="Training catalogue"
        actions={user.role === "Training" && <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New course</Button>} />

      {user.role === "Employee" && (
        <>
          <SectionTitle className="mt-0">Recommended for you</SectionTitle>
          {!recs.data ? <LoadingBlock rows={2} /> : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {[...recs.data.manager_recommendations.map((r) => ({ id: r.course_id, title: r.title || r.course_id, provider: r.provider || "", why: "Recommended by your manager" })),
                ...recs.data.grounded_suggestions.map((r) => ({ id: r.course_id, title: r.title, provider: r.provider, why: `Recommended because of ${r.reason}` }))].slice(0, 6).map((r) => (
                <button key={r.id} onClick={() => openCourse(r.id)}
                  className="flex gap-3 rounded-[var(--radius-card)] border border-teal-100 bg-teal-50/50 p-4 text-left transition-colors hover:bg-teal-50">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">{r.title}</span>
                    <span className="block text-2xs text-ink-2">{r.provider}</span>
                    <span className="mt-1 block text-xs text-teal-800">{r.why}</span>
                  </span>
                </button>
              ))}
              {!recs.data.manager_recommendations.length && !recs.data.grounded_suggestions.length && <p className="text-xs text-ink-2">No personal suggestion yet: no open training gap or recent activity to build on.</p>}
            </div>
          )}
          <SectionTitle>All courses</SectionTitle>
        </>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, description, provider" className="w-72 pl-8" aria-label="Search courses" />
        </div>
        <SimpleSelect label="Category" value={category} onChange={setCategory} allLabel="All categories" options={["Compliance", "Strategic"]} className="w-40" />
        <SimpleSelect label="Provider" value={provider} onChange={setProvider} allLabel="All providers" options={["IFCAM", "LinkedIn", "Pluralsight"]} className="w-40" />
        <SimpleSelect label="Mandatory" value={mandatoryOnly} onChange={setMandatoryOnly} allLabel="Mandatory and optional" options={[{ value: "1", label: "Mandatory only" }]} className="w-52" />
        {user.role === "Training" && <SimpleSelect label="State" value={active} onChange={setActive} allLabel="Active and inactive" options={[{ value: "true", label: "Active only" }, { value: "false", label: "Inactive only" }]} className="w-44" />}
        <span className="tnum ml-auto text-xs text-ink-2">{list.data ? `${(mandatoryOnly ? items.length : list.data.total).toLocaleString("en-GB")} courses` : ""}</span>
      </div>
      <ErrorState error={list.error} onRetry={list.reload} className="mb-4" />

      {list.loading && !list.data ? <LoadingBlock rows={8} /> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {items.map((c) => {
            const mand = ins.data?.mandatory[c.course_id] || [];
            const mine = ins.data?.my_obligations[c.course_id];
            const skills = ins.data?.skills[c.course_id] || [];
            return (
              <li key={c.course_id}>
                <Card className="flex h-full flex-col p-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="outline">{c.provider}</Badge>
                    <Badge tone="neutral">{c.category}</Badge>
                    {mine ? <Badge tone="crit"><ShieldCheck /> Mandatory for you</Badge> : mand.length ? <Badge tone="warn"><ShieldCheck /> Mandatory ({mand.join(", ")})</Badge> : <Badge tone="neutral">Optional</Badge>}
                    {!c.active && <Badge tone="crit">Inactive</Badge>}
                  </div>
                  <button onClick={() => setDetail(c)} className="mt-3 text-left text-sm font-semibold leading-snug text-ink hover:text-teal-700">{c.title}</button>
                  <p className="mt-1 flex items-center gap-1 text-2xs text-ink-2"><Clock className="size-3" aria-hidden />{c.duration_hours === null ? "Duration unavailable" : `${fmtNum(c.duration_hours, 1)} h`}<span className="mx-1">·</span>{c.cost_eur ? `${fmtNum(c.cost_eur)} EUR` : "Free"}</p>
                  {skills.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{skills.slice(0, 3).map((s) => <span key={s} className="rounded bg-subtle px-1.5 py-0.5 text-2xs text-ink-2">{s}</span>)}</div>}
                  {mine && <p className="mt-2 text-2xs text-ink-2">Your status: <StatusBadge status={mine.compliance} /> {mine.target_date ? `deadline ${fmtDate(mine.target_date)}` : ""}</p>}
                  <div className="mt-auto flex flex-wrap gap-2 pt-4">
                    <Button size="sm" variant="secondary" onClick={() => setDetail(c)}>View details</Button>
                    {user.role === "Employee" && c.active && (
                      <>
                        <Button size="sm" variant="subtle" onClick={() => setRequesting(c)}>Request training</Button>
                        {!c.cost_eur && <Button size="sm" variant="ghost" onClick={() => enrol(c)} disabled={act.busy}><Plus /> Add to plan</Button>}
                      </>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {list.data && !items.length && <EmptyState title="No course matches" className="py-12">Try another search term or clear a filter.</EmptyState>}
      {list.data && !mandatoryOnly && list.data.total > PAGE && (
        <div className="mt-6 flex items-center justify-center gap-2">
          <Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
          <span className="tnum text-xs text-ink-2">{offset + 1}–{Math.min(offset + PAGE, list.data.total)} of {list.data.total}</span>
          <Button size="sm" variant="secondary" disabled={offset + PAGE >= list.data.total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
        </div>
      )}
      <MethodNote className="mt-6">{"Skills come from LinkedIn Learning activity; the other providers supply none, and the catalogue has no difficulty level. Links are fictional navigation fixtures."}</MethodNote>


      <RequestDialog course={requesting} onClose={() => setRequesting(null)} onDone={refreshNotifications} />
      {editing && <CourseDialog course={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => list.reload()} />}
    </>
  );
}

const courseSchema = z.object({
  title: z.string().trim().min(3, "Title is required"),
  provider: z.string().trim().min(2, "Provider is required"),
  category: z.string().trim().min(2, "Category is required"),
  description: z.string().max(2000).optional(),
  external_url: z.string().trim().regex(/^https?:\/\/.+/, "Use an http or https URL"),
  duration_hours: z.union([z.literal(""), z.coerce.number().positive()]).optional(),
  cost_eur: z.coerce.number().min(0),
});
type CourseForm = z.input<typeof courseSchema>;

function CourseDialog({ course, onClose, onSaved }: { course: Course | null; onClose: () => void; onSaved: () => void }) {
  const act = useAction();
  const form = useForm<CourseForm>({
    resolver: zodResolver(courseSchema),
    defaultValues: course ? { title: course.title, provider: course.provider, category: course.category, description: course.description, external_url: course.external_url, duration_hours: course.duration_hours?.toString() ?? "", cost_eur: course.cost_eur }
      : { title: "", provider: "LinkedIn", category: "Strategic", description: "", external_url: "https://", duration_hours: "", cost_eur: 0 },
  });
  const e = form.formState.errors;
  const submit = form.handleSubmit((v) => act.run(async () => {
    const p = courseSchema.parse(v);
    const body = { ...p, duration_hours: p.duration_hours === "" || p.duration_hours === undefined ? null : p.duration_hours };
    const r = course ? await api<Course>(`/api/catalogue/${course.course_id}`, { method: "PATCH", body }) : await api<Course>("/api/catalogue", { body });
    onSaved();
    onClose();
    return r;
  }, (r) => `${r.course_id} saved and audited.`));
  const field = (name: keyof CourseForm, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1"><Label htmlFor={`c-${name}`}>{label}</Label><Input id={`c-${name}`} {...form.register(name)} aria-invalid={!!e[name]} {...props} /><FieldError>{e[name]?.message as string}</FieldError></div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide>
        <form onSubmit={submit} noValidate>
          <DialogHeader><DialogTitle>{course ? `Edit ${course.course_id}` : "New catalogue course"}</DialogTitle><DialogDescription>Changes are recorded in the audit trail.</DialogDescription></DialogHeader>
          <DialogBody className="grid gap-3 sm:grid-cols-2">
            {field("title", "Title")}
            {field("provider", "Provider")}
            {field("category", "Category")}
            {field("external_url", "External URL")}
            {field("duration_hours", "Duration (hours)", { type: "number", step: "0.25" })}
            {field("cost_eur", "Cost (EUR)", { type: "number", step: "1" })}
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="c-desc">Description</Label><Textarea id="c-desc" {...form.register("description")} /></div>
          </DialogBody>
          <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={act.busy}>Save course</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function Page() {
  return <Suspense fallback={null}><CataloguePage /></Suspense>;
}
