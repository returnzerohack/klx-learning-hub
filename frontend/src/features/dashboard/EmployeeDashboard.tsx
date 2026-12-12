"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, CalendarClock, Sparkles } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/data/status";
import { EmptyState, ErrorState, LoadingBlock, MethodNote } from "@/components/data/states";
import { daysBetween, fmtDate, relDays } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Forecast } from "@/types/api";
import { CourseLink } from "@/features/catalogue/CourseDrawer";
import type { Profile } from "@/features/people/PersonProfile";
import { assistantHref } from "@/features/assistant/copy";
import { SplitRow } from "@/components/ui/split-row";

interface Recs {
  manager_recommendations: { course_id: string; title: string | null; provider: string | null; url: string | null; status: string }[];
  grounded_suggestions: { course_id: string; title: string; provider: string; url: string; reason: string }[];
}

export function EmployeeDashboard() {
  const router = useRouter();
  const { user, meta } = useShell();
  const prof = useApi<Profile>(`/api/people/${user.person_id}`);
  const fc = useApi<Forecast>("/api/compliance/forecast");
  const recs = useApi<Recs>("/api/recommendations/me");
  const ref = meta?.reference_date || "";
  const p = prof.data;

  const due = (p?.obligations || [])
    .filter((o) => o.training_status !== "Completed" && o.compliance !== "Non-Compliant" && o.target_date && ref && o.target_date >= ref)
    .sort((a, b) => (a.target_date || "").localeCompare(b.target_date || ""));
  const overdue = (p?.obligations || []).filter((o) => o.compliance === "Non-Compliant");
  const next = due[0];
  const est = fc.data?.projections[0];

  return (
    <>
      <PageHeader title={`Hello, ${user.name.split(" ")[0]}`} description={ref ? `Data as of ${fmtDate(ref)}` : undefined}
        actions={<Button variant="subtle" onClick={() => router.push(assistantHref("Which of my trainings will become non-compliant in the next 30 days?"))}><Sparkles /> What is due next?</Button>} />
      <ErrorState error={prof.error} onRetry={prof.reload} className="mb-4" />

      <div className="grid gap-6 xl:grid-cols-12">
        <SplitRow id="dashboard.employee.outlook" label="Outlook" mainSpan={7} main={<Card>
          <CardContent className="grid gap-6 pt-5 sm:grid-cols-[1.2fr_1fr]">
            {!p ? <LoadingBlock rows={6} /> : (
              <>
                <div>
                  <p className="text-xs text-ink-2">Your compliance status</p>
                  <div className="mt-2"><StatusBadge status={p.person.status} className="px-2 py-1 text-sm [&_svg]:size-4" /></div>
                  <p className="tnum mt-4 text-4xl font-semibold tracking-tight">{p.rates.obligation_rate.display}</p>
                  <p className="text-xs text-ink-2">of your {p.rates.obligation_rate.denominator} obligations are compliant (At Risk included)</p>
                  {p.person.eligibility_diagnostic && <p className="mt-2 text-2xs text-warn-700">{p.person.eligibility_diagnostic}</p>}
                </div>
                <div className="rounded-[var(--radius-control)] border border-line bg-subtle/60 p-4">
                  <p className="flex items-center gap-1.5 text-xs text-ink-2"><CalendarClock className="size-3.5" aria-hidden /> Next deadline</p>
                  {next ? (
                    <>
                      <p className="tnum mt-2 text-2xl font-semibold">{relDays(daysBetween(ref, next.target_date!))}</p>
                      <p className="mt-1 line-clamp-2 text-xs text-ink"><CourseLink id={next.course_id}>{next.title}</CourseLink></p>
                      <p className="tnum mt-1 text-2xs text-ink-2">{fmtDate(next.target_date)}</p>
                    </>
                  ) : <p className="mt-2 text-sm text-ink-2">No upcoming deadline. Overdue items count as Non-Compliant.</p>}
                  <p className="mt-3 text-2xs text-ink-2">{overdue.length} overdue, {due.length} due later</p>
                </div>
              </>
            )}
          </CardContent>
        </Card>} aside={<Card>
          <CardHeader><CardTitle>Outlook</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {!fc.data || !est ? <LoadingBlock rows={4} /> : (
              <>
                <p className="text-sm text-ink">
                  If nothing more is completed, your obligation compliance will be <strong className="tnum">{est.deterministic.obligation_rate.display}</strong> on {fmtDate(est.date)}.
                </p>
                <p className="text-xs text-ink-2">{fc.data.due_within["30"]} of your obligations fall due in the next 30 days. Historically, {((fc.data.base_rates[2]?.probability ?? 0) * 100).toFixed(1)}% of obligations still open 30 days before their deadline were completed on time.</p>
                <MethodNote>Projection: deterministic, from deadlines. The historical share is a statistical estimate computed across {fc.data.base_rates[2]?.sample.toLocaleString("en-GB")} past obligations.</MethodNote>
                <Link href="/compliance" className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline">Open my compliance outlook <ArrowRight className="size-3" /></Link>
              </>
            )}
          </CardContent>
        </Card>} />

        <SplitRow id="dashboard.employee.recommended" label="Recommended for you" mainSpan={7} main={<Card>
          <CardHeader>
            <CardTitle>Due next</CardTitle>
            <Link href="/my-learning" className="text-xs font-medium text-teal-700 hover:underline">All obligations</Link>
          </CardHeader>
          <CardContent>
            {!p ? <LoadingBlock rows={5} /> : due.length + overdue.length === 0 ? (
              <EmptyState icon={CalendarClock} title="Nothing to do right now" className="py-6">No open obligation has a deadline.</EmptyState>
            ) : (
              <ol className="divide-y divide-line">
                {[...due.slice(0, 5), ...overdue.slice(0, 3)].map((o) => {
                  const d = o.target_date ? daysBetween(ref, o.target_date) : null;
                  return (
                    <li key={o.key} className="flex items-center gap-3 py-2.5">
                      <span className={cn("tnum w-20 shrink-0 text-xs font-medium", d !== null && d < 0 ? "text-crit-700" : d !== null && d <= 15 ? "text-warn-700" : "text-ink-2")}>
                        {d === null ? "No date" : d < 0 ? `${-d} days late` : d === 0 ? "Today" : `In ${d} days`}
                      </span>
                      <span className="min-w-0 flex-1">
                        <CourseLink id={o.course_id} className="block w-full truncate text-sm text-ink">{o.title}</CourseLink>
                        <span className="block text-2xs text-ink-2">{o.kind === "certification" ? "Certification renewal" : o.sources.join(", ")}</span>
                      </span>
                      <StatusBadge status={o.compliance} />
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>} aside={<Card>
          <CardHeader>
            <CardTitle>Recommended for you</CardTitle>
            <Link href="/catalogue" className="text-xs font-medium text-teal-700 hover:underline">Catalogue</Link>
          </CardHeader>
          <CardContent>
            {!recs.data ? <LoadingBlock rows={4} /> : (
              <ul className="space-y-3">
                {recs.data.manager_recommendations.map((r) => (
                  <li key={`m-${r.course_id}`} className="flex gap-3">
                    <BookOpen className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden />
                    <div className="min-w-0">
                      <CourseLink id={r.course_id} className="block w-full truncate text-sm font-medium text-ink">{r.title || r.course_id}</CourseLink>
                      <p className="text-2xs text-ink-2">Recommended by your manager, {r.status === "Accepted" ? "accepted" : "awaiting your answer"}</p>
                    </div>
                  </li>
                ))}
                {recs.data.grounded_suggestions.map((r) => (
                  <li key={`s-${r.course_id}`} className="flex gap-3">
                    <Sparkles className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden />
                    <div className="min-w-0">
                      <CourseLink id={r.course_id} className="block w-full truncate text-sm font-medium text-ink">{r.title}</CourseLink>
                      <p className="text-2xs text-ink-2"><Badge tone="neutral" className="mr-1">{r.provider}</Badge>Because of {r.reason}</p>
                    </div>
                  </li>
                ))}
                {!recs.data.manager_recommendations.length && !recs.data.grounded_suggestions.length && <li className="text-xs text-ink-2">No suggestion: you have no open training gap and no recent activity to build on.</li>}
              </ul>
            )}
          </CardContent>
        </Card>} />
      </div>
    </>
  );
}
