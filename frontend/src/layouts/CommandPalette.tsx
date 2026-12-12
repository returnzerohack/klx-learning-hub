"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Dialog as D } from "radix-ui";
import { BookOpen, CornerDownLeft, Search, Sparkles, User } from "lucide-react";
import { api } from "@/services/http";
import { useDebounced } from "@/hooks/use-api";
import { StatusBadge } from "@/components/data/status";
import type { Course, Page, PersonBrief } from "@/types/api";
import { navFor } from "./nav";
import { useCourseDrawer } from "@/features/catalogue/CourseDrawer";
import { useShell } from "./AppShell";
import { ASSISTANT_COPY, assistantHref } from "@/features/assistant/copy";

const item = "flex cursor-default select-none items-center gap-3 rounded-md px-3 py-2 text-sm text-ink data-[selected=true]:bg-subtle [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-2";
const group = "px-2 pb-1 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-2";

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const { user } = useShell();
  const [q, setQ] = React.useState("");
  const dq = useDebounced(q.trim(), 200);
  const [people, setPeople] = React.useState<PersonBrief[]>([]);
  const [courses, setCourses] = React.useState<Course[]>([]);
  const canPeople = user.role === "Manager" || user.role === "Training";
  const canCourses = user.role !== "Finance";

  React.useEffect(() => {
    if (!open) setQ("");
  }, [open]);

  React.useEffect(() => {
    if (dq.length < 2) {
      setPeople([]);
      setCourses([]);
      return;
    }
    let alive = true;
    if (canPeople) api<Page<PersonBrief>>(`/api/people?q=${encodeURIComponent(dq)}&limit=6`).then((r) => alive && setPeople(r.items)).catch(() => undefined);
    if (canCourses) api<Page<Course>>(`/api/catalogue?q=${encodeURIComponent(dq)}&limit=6`).then((r) => alive && setCourses(r.items)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [dq, canPeople, canCourses]);

  const { openCourse } = useCourseDrawer();
  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-navy-900/40 data-[state=open]:animate-fade" />
        <D.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-pop)] data-[state=open]:animate-pop" aria-describedby={undefined}>
          <D.Title className="sr-only">Search</D.Title>
          <Command shouldFilter={false} label="Search people, courses and pages" loop>
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search className="size-4 text-ink-2" aria-hidden />
              <Command.Input value={q} onValueChange={setQ} placeholder="Search people, courses, pages, or ask a question" className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3" />
            </div>
            <Command.List className="max-h-[60vh] overflow-y-auto pb-2">
              <Command.Empty className="px-4 py-8 text-center text-xs text-ink-2">No match in your scope.</Command.Empty>
              {q.trim().length > 2 && user.role !== "Finance" && (
                <Command.Group heading={ASSISTANT_COPY.paletteGroup} className={group}>
                  <Command.Item className={item} value={`ask:${q}`} onSelect={() => go(assistantHref(q))}>
                    <Sparkles className="!text-teal-700" />
                    <span className="truncate">{ASSISTANT_COPY.paletteAsk(q.trim())}</span>
                    <CornerDownLeft className="ml-auto" />
                  </Command.Item>
                </Command.Group>
              )}
              {people.length > 0 && (
                <Command.Group heading="People in your scope" className={group}>
                  {people.map((p) => (
                    <Command.Item key={p.person_id} className={item} value={`person:${p.person_id}`} onSelect={() => go(`/people/${p.person_id}`)}>
                      <User />
                      <span className="min-w-0 flex-1 truncate">{p.name}<span className="ml-2 text-2xs text-ink-2">{p.bu}{p.job_title ? `, ${p.job_title}` : ""}</span></span>
                      <StatusBadge status={p.status} />
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {courses.length > 0 && (
                <Command.Group heading="Courses" className={group}>
                  {courses.map((c) => (
                    <Command.Item key={c.course_id} className={item} value={`course:${c.course_id}`} onSelect={() => { onOpenChange(false); openCourse(c.course_id); }}>
                      <BookOpen />
                      <span className="min-w-0 flex-1 truncate">{c.title}</span>
                      <span className="text-2xs text-ink-2">{c.provider}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Pages" className={group}>
                {navFor(user.role)
                  .flatMap((g) => g.items)
                  .filter((i) => !q || i.label.toLowerCase().includes(q.toLowerCase()) || (i.description || "").toLowerCase().includes(q.toLowerCase()))
                  .map((i) => {
                    const Icon = i.icon;
                    return (
                      <Command.Item key={i.href + i.label} className={item} value={`page:${i.href}:${i.label}`} onSelect={() => go(i.href)}>
                        <Icon />
                        <span>{i.label}</span>
                        <span className="ml-auto truncate text-2xs text-ink-2">{i.description}</span>
                      </Command.Item>
                    );
                  })}
              </Command.Group>
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
