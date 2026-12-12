"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Textarea, FieldError } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorState, LoadingBlock } from "@/components/data/states";
import { StatusBadge } from "@/components/data/status";
import { KeyValue } from "@/components/data/metric";
import { fmtDate, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Course } from "@/types/api";

export interface CatalogueInsights {
  skills: Record<string, string[]>;
  mandatory: Record<string, string[]>;
  my_obligations: Record<string, { compliance: string; training_status: string | null; target_date: string | null }>;
}

/** Fired after a course changes in the drawer (activated, deactivated), so lists can reload. */
export const COURSE_CHANGED = "klx:course-changed";

interface DrawerCtx {
  /** Open the course details drawer, by course id or with a course already loaded. */
  openCourse: (course: string | Course) => void;
  /** The catalogue registers its edit dialog here; elsewhere Edit opens the catalogue. */
  setEditHandler: (fn: ((c: Course) => void) | null) => void;
}

const Ctx = React.createContext<DrawerCtx | null>(null);

export function useCourseDrawer(): DrawerCtx {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useCourseDrawer outside CourseDrawerProvider");
  return c;
}

/** A course title that opens the course drawer. Renders plain text when there is no course id. */
export function CourseLink({ id, children, className, title }: { id: string | null | undefined; children: React.ReactNode; className?: string; title?: string }) {
  const ctx = React.useContext(Ctx);
  if (!id || !ctx) return <span className={className} title={title}>{children}</span>;
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => { e.stopPropagation(); ctx.openCourse(id); }}
      className={cn("max-w-full cursor-pointer text-left underline-offset-2 hover:text-teal-700 hover:underline focus-visible:text-teal-700 focus-visible:underline focus-visible:outline-none", className)}
    >
      {children}
    </button>
  );
}

export function CourseDrawerProvider({ children }: { children: React.ReactNode }) {
  const { user, refreshNotifications } = useShell();
  const router = useRouter();
  const [course, setCourse] = React.useState<Course | null>(null);
  const [open, setOpen] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [requesting, setRequesting] = React.useState<Course | null>(null);
  const [everOpened, setEverOpened] = React.useState(false);
  const editRef = React.useRef<((c: Course) => void) | null>(null);
  const seq = React.useRef(0);
  const ins = useApi<CatalogueInsights>(everOpened ? "/api/catalogue/insights" : null);
  const act = useAction();

  const openCourse = React.useCallback((c: string | Course) => {
    const n = ++seq.current;
    setEverOpened(true);
    setOpen(true);
    setLoadError(null);
    if (typeof c !== "string") {
      setCourse(c);
      return;
    }
    setCourse((prev) => (prev?.course_id === c ? prev : null));
    api<Course>(`/api/courses/${encodeURIComponent(c)}`)
      .then((r) => n === seq.current && setCourse(r))
      .catch((e: Error) => n === seq.current && setLoadError(e.message));
  }, []);

  const value = React.useMemo<DrawerCtx>(() => ({
    openCourse,
    setEditHandler: (fn) => { editRef.current = fn; },
  }), [openCourse]);

  const enrol = (c: Course) => act.run(() => api("/api/enrolments", { body: { course_id: c.course_id } }).then((r) => { refreshNotifications(); return r; }),
    `Added ${c.title} to your learning plan. Voluntary enrolment needs no approval and does not change compliance.`);
  const toggle = (c: Course) => act.run(async () => {
    const r = await api<Course>(`/api/catalogue/${c.course_id}/${c.active ? "deactivate" : "activate"}`, { method: "POST" });
    setCourse(r);
    window.dispatchEvent(new CustomEvent(COURSE_CHANGED, { detail: r }));
    return r;
  }, (r) => (r.active ? `${r.course_id} reactivated.` : `${r.course_id} deactivated. Existing mandatory obligations keep their target dates.`));
  const edit = (c: Course) => {
    setOpen(false);
    if (editRef.current) editRef.current(c);
    else router.push(`/catalogue?course=${encodeURIComponent(c.course_id)}&edit=1`);
  };

  const mine = course ? ins.data?.my_obligations[course.course_id] : undefined;
  const mandatory = course ? ins.data?.mandatory[course.course_id] || [] : [];
  const skills = course ? ins.data?.skills[course.course_id] || [] : [];

  return (
    <Ctx.Provider value={value}>
      {children}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent aria-describedby={undefined}>
          {!course ? (
            <>
              <SheetHeader><SheetTitle>Course details</SheetTitle></SheetHeader>
              <SheetBody>{loadError ? <ErrorState error={loadError} /> : <LoadingBlock rows={5} />}</SheetBody>
            </>
          ) : (
            <>
              <SheetHeader>
                <SheetTitle>{course.title}</SheetTitle>
                <SheetDescription>{course.provider}, {course.course_id}</SheetDescription>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Badge tone="neutral">{course.category}</Badge>
                  {mine ? <Badge tone="crit">Mandatory for you</Badge> : mandatory.length ? <Badge tone="warn">Mandatory ({mandatory.join(", ")})</Badge> : <Badge tone="neutral">Optional</Badge>}
                  {!course.active && <Badge tone="crit">Inactive</Badge>}
                </div>
              </SheetHeader>
              <SheetBody className="space-y-4">
                {course.description && <p className="text-sm text-ink">{course.description}</p>}
                {mine && (
                  <p className="rounded-[var(--radius-control)] border border-line bg-subtle/60 p-3 text-xs text-ink-2">
                    Your status: <StatusBadge status={mine.compliance} /> {mine.target_date ? `deadline ${fmtDate(mine.target_date)}` : ""}
                  </p>
                )}
                <KeyValue items={[
                  ["Category", course.category],
                  ["Duration", course.duration_hours === null ? "Unavailable" : `${fmtNum(course.duration_hours, 2)} hours`],
                  ["Cost", course.cost_eur ? `${fmtNum(course.cost_eur, 2)} EUR` : "Free"],
                  ["Provider content id", course.provider_content_id || "–"],
                  ["Mandatory basis", ins.data ? mandatory.join(", ") || "Optional" : "…"],
                  ["Skills", ins.data ? skills.join(", ") || "Not supplied" : "…"],
                  ["State", course.active ? "Active" : "Inactive"],
                ]} />
                <div className="flex flex-wrap gap-2">
                  {course.external_url && <Button asChild variant="secondary"><a href={course.external_url} target="_blank" rel="noreferrer"><ExternalLink /> Open at provider</a></Button>}
                  {user.role === "Employee" && course.active && <Button variant="primary" onClick={() => { setRequesting(course); setOpen(false); }}>Request training</Button>}
                  {user.role === "Employee" && course.active && !course.cost_eur && <Button variant="subtle" onClick={() => enrol(course)} disabled={act.busy}><Plus /> Add to plan</Button>}
                  {user.role === "Training" && (
                    <>
                      <Button variant="secondary" onClick={() => edit(course)}><Pencil /> Edit</Button>
                      <Button variant={course.active ? "danger" : "secondary"} onClick={() => toggle(course)} loading={act.busy}>{course.active ? "Deactivate" : "Activate"}</Button>
                    </>
                  )}
                </div>
              </SheetBody>
            </>
          )}
        </SheetContent>
      </Sheet>
      <RequestDialog course={requesting} onClose={() => setRequesting(null)} onDone={refreshNotifications} />
    </Ctx.Provider>
  );
}

const requestSchema = z.object({
  cost_eur: z.coerce.number().min(0, "Cost cannot be negative"),
  duration_hours: z.union([z.literal(""), z.coerce.number().positive("Duration must be positive")]).optional(),
  cost_centre: z.string().max(60).optional(),
  justification: z.string().trim().min(10, "Explain the business need in at least 10 characters").max(1000),
});
type RequestForm = z.input<typeof requestSchema>;

export function RequestDialog({ course, onClose, onDone }: { course: Course | null; onClose: () => void; onDone: () => void }) {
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
