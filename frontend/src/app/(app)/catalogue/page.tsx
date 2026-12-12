"use client";

import * as React from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Clock, ExternalLink, Plus, Search, ShieldCheck, Sparkles } from "lucide-react";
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
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EmptyState, ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { StatusBadge } from "@/components/data/status";
import { KeyValue } from "@/components/data/metric";
import { fmtDate, fmtNum } from "@/lib/format";
import { qs } from "@/lib/utils";
import type { Course, Page } from "@/types/api";

interface Insights {
  skills: Record<string, string[]>;
  mandatory: Record<string, string[]>;
  my_obligations: Record<string, { compliance: string; training_status: string | null; target_date: string | null }>;
}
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
  const [detail, setDetail] = React.useState<Course | null>(null);
  const [requesting, setRequesting] = React.useState<Course | null>(null);
  const [editing, setEditing] = React.useState<Course | "new" | null>(null);
  const act = useAction();

  React.useEffect(() => {
    const id = params.get("course");
    if (id) api<Course>(`/api/courses/${id}`).then(setDetail).catch(() => undefined);
  }, [params]);

  const items = (list.data?.items || []).filter((c) => !mandatoryOnly || (ins.data?.mandatory[c.course_id]?.length ?? 0) > 0);
  const enrol = (c: Course) => act.run(() => api("/api/enrolments", { body: { course_id: c.course_id } }).then((r) => { refreshNotifications(); return r; }),
    `Added ${c.title} to your learning plan. Voluntary enrolment needs no approval and does not change compliance.`);
  const toggle = (c: Course) => act.run(async () => {
    const r = await api<Course>(`/api/catalogue/${c.course_id}/${c.active ? "deactivate" : "activate"}`, { method: "POST" });
    list.reload();
    setDetail(r);
    return r;
  }, (r) => (r.active ? `${r.course_id} reactivated.` : `${r.course_id} deactivated. Existing mandatory obligations keep their target dates.`));

  return (
    <>
      <PageHeader title="Training catalogue" description="Courses from IFCAM, LinkedIn Learning and Pluralsight. Links open the provider; content is not hosted here."
        actions={user.role === "Training" && <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New course</Button>} />

      {user.role === "Employee" && (
        <>
          <SectionTitle className="mt-0">Recommended for you</SectionTitle>
          {!recs.data ? <LoadingBlock rows={2} /> : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {[...recs.data.manager_recommendations.map((r) => ({ id: r.course_id, title: r.title || r.course_id, provider: r.provider || "", why: "Recommended by your manager" })),
                ...recs.data.grounded_suggestions.map((r) => ({ id: r.course_id, title: r.title, provider: r.provider, why: `Recommended because of ${r.reason}` }))].slice(0, 6).map((r) => (
                <button key={r.id} onClick={() => api<Course>(`/api/courses/${r.id}`).then(setDetail)}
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

      <Sheet open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <SheetContent>
          {detail && (
            <>
              <SheetHeader>
                <SheetTitle>{detail.title}</SheetTitle>
                <SheetDescription>{detail.provider}, {detail.course_id}</SheetDescription>
              </SheetHeader>
              <SheetBody className="space-y-4">
                {detail.description && <p className="text-sm text-ink">{detail.description}</p>}
                <KeyValue items={[
                  ["Category", detail.category],
                  ["Duration", detail.duration_hours === null ? "Unavailable" : `${fmtNum(detail.duration_hours, 2)} hours`],
                  ["Cost", detail.cost_eur ? `${fmtNum(detail.cost_eur, 2)} EUR` : "Free"],
                  ["Provider content id", detail.provider_content_id || "–"],
                  ["Mandatory basis", (ins.data?.mandatory[detail.course_id] || []).join(", ") || "Optional"],
                  ["Skills", (ins.data?.skills[detail.course_id] || []).join(", ") || "Not supplied"],
                  ["State", detail.active ? "Active" : "Inactive"],
                ]} />
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="secondary"><a href={detail.external_url} target="_blank" rel="noreferrer"><ExternalLink /> Open at provider</a></Button>
                  {user.role === "Employee" && detail.active && <Button variant="primary" onClick={() => { setRequesting(detail); setDetail(null); }}>Request training</Button>}
                  {user.role === "Employee" && detail.active && !detail.cost_eur && <Button variant="subtle" onClick={() => enrol(detail)}><Plus /> Add to plan</Button>}
                  {user.role === "Training" && (
                    <>
                      <Button variant="secondary" onClick={() => { setEditing(detail); setDetail(null); }}>Edit</Button>
                      <Button variant={detail.active ? "danger" : "secondary"} onClick={() => toggle(detail)} loading={act.busy}>{detail.active ? "Deactivate" : "Activate"}</Button>
                    </>
                  )}
                </div>
              </SheetBody>
            </>
          )}
        </SheetContent>
      </Sheet>

      <RequestDialog course={requesting} onClose={() => setRequesting(null)} onDone={refreshNotifications} />
      {editing && <CourseDialog course={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => list.reload()} />}
    </>
  );
}

const requestSchema = z.object({
  cost_eur: z.coerce.number().min(0, "Cost cannot be negative"),
  duration_hours: z.union([z.literal(""), z.coerce.number().positive("Duration must be positive")]).optional(),
  cost_centre: z.string().max(60).optional(),
  justification: z.string().trim().min(10, "Explain the business need in at least 10 characters").max(1000),
});
type RequestForm = z.input<typeof requestSchema>;

function RequestDialog({ course, onClose, onDone }: { course: Course | null; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const form = useForm<RequestForm>({ resolver: zodResolver(requestSchema), values: { cost_eur: course?.cost_eur ?? 0, duration_hours: "", cost_centre: "", justification: "" } });
  const submit = form.handleSubmit((v) => act.run(async () => {
    const p = requestSchema.parse(v);
    const r = await api<{ request_id: string; stages: string[] }>("/api/requests", {
      body: { course_id: course!.course_id, cost_eur: p.cost_eur, duration_hours: p.duration_hours === "" || p.duration_hours === undefined ? null : p.duration_hours, justification: p.justification, cost_centre: p.cost_centre || null },
    });
    onDone();
    onClose();
    return r;
  }, (r) => `Request ${r.request_id} submitted. Approval path: ${r.stages.join(", then ")}.`));
  const e = form.formState.errors;
  return (
    <Dialog open={!!course} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>Request training</DialogTitle>
            <DialogDescription>{course?.title}. Your manager decides first, then Training, then Finance when the request costs money.</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="cost">Cost (EUR)</Label><Input id="cost" type="number" step="1" {...form.register("cost_eur")} aria-invalid={!!e.cost_eur} /><FieldError>{e.cost_eur?.message}</FieldError></div>
            <div className="space-y-1"><Label htmlFor="dur">Duration (hours)</Label><Input id="dur" type="number" step="0.5" placeholder={course?.duration_hours?.toString() || ""} {...form.register("duration_hours")} /><FieldError>{e.duration_hours?.message}</FieldError></div>
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="cc">Cost centre (if known)</Label><Input id="cc" {...form.register("cost_centre")} /></div>
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="just">Business justification</Label><Textarea id="just" {...form.register("justification")} aria-invalid={!!e.justification} /><FieldError>{e.justification?.message}</FieldError></div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" loading={act.busy}>Submit request</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
