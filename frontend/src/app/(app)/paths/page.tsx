"use client";

import { useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Empty, ErrorText, Loading, PageHeader, Panel } from "@/components/ui";

interface Def { path_id: string; name: string; mandatory_modules: number; valid: boolean; validation_error: string | null; modules: { module_id: string; course_id: string; mandatory: boolean; sequence: number; title: string | null }[] }
interface Prog { path_assignment_id: string; name?: string; email: string; path_id: string; path_name: string; completed_mandatory: number; total_mandatory: number; progress: number | null; progress_display: string; status: string; validation_error: string | null; target_date: string | null; modules: { module_id: string; status: string; mandatory: boolean; evidence: { provider: string; source_file: string; source_row: number } | null }[] }

export default function Paths() {
  const { user } = useShell();
  const defs = useApi<Def[]>("/api/paths");
  const prog = useApi<Prog[]>("/api/paths/progress");
  return (
    <>
      <PageHeader title="Learning paths" intro="Progress = completed mandatory modules divided by all mandatory modules. A module counts once whatever the number of attempts; optional modules never change the denominator; a path without mandatory modules shows N/A." />
      <ErrorText error={defs.error || prog.error} />
      {!defs.data ? <Loading /> : (
        <div className="mb-5 grid gap-5 md:grid-cols-2">
          {defs.data.map((d) => (
            <Panel key={d.path_id} title={`${d.name} (${d.path_id})`}>
              {d.validation_error && <p className="mb-2 text-sm text-crit">{d.validation_error}</p>}
              <ol className="list-decimal pl-5 text-sm">
                {d.modules.map((m) => <li key={m.module_id}>{m.title || m.course_id} <span className="text-xs text-muted">{m.course_id}{m.mandatory ? "" : ", optional"}</span></li>)}
              </ol>
            </Panel>
          ))}
        </div>
      )}
      {prog.data && (
        prog.data.length ? (
          <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
            <table className="ledger">
              <thead><tr>{user.role !== "Employee" && <th>Employee</th>}<th>Path</th><th>Modules</th><th className="num">Mandatory done</th><th className="num">Progress</th><th>Status</th></tr></thead>
              <tbody>
                {prog.data.map((r) => (
                  <tr key={r.path_assignment_id}>
                    {user.role !== "Employee" && <td>{r.name || r.email}</td>}
                    <td>{r.path_name}<div className="text-xs text-muted">{r.path_assignment_id}</div></td>
                    <td>
                      <div className="flex gap-1" aria-label="Module status">
                        {r.modules.map((m) => (
                          <span key={m.module_id} title={`${m.module_id}: ${m.status}${m.evidence ? ` (${m.evidence.provider}, ${m.evidence.source_file} row ${m.evidence.source_row})` : ""}${m.mandatory ? "" : ", optional"}`}
                            className={`h-2.5 w-6 rounded-[3px] ${m.status === "Completed" ? "bg-mark" : m.status === "In Progress" ? "bg-mark/40" : "bg-rule"} ${m.mandatory ? "" : "opacity-50"}`} />
                        ))}
                      </div>
                    </td>
                    <td className="num">{r.completed_mandatory} of {r.total_mandatory}</td>
                    <td className="num font-semibold">{r.progress_display}</td>
                    <td>{r.status}{r.validation_error && <div className="text-xs text-crit">{r.validation_error}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No learning path assigned in your scope.</Empty>
      )}
    </>
  );
}
