"use client";

import { useMemo, useState } from "react";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useShell } from "@/components/Shell";
import { Button, Empty, ErrorText, Input, LinkText, Loading, PageHeader, Select, StatusPill } from "@/components/ui";

interface Person { person_id: string; name: string; email: string; code: string; bu: string; category: string; job_title: string; status: string; next_deadline: string | null; counts: Record<string, number> | null }

export default function People() {
  const { user } = useShell();
  const [q, setQ] = useState("");
  const [bu, setBu] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [offset, setOffset] = useState(0);
  const lookups = useApi<{ bus: string[] }>("/api/lookups");
  const url = useMemo(() => {
    const p = new URLSearchParams({ limit: "50", offset: String(offset) });
    if (q) p.set("q", q);
    if (bu) p.set("bu", bu);
    if (status) p.set("status", status);
    if (category) p.set("category", category);
    return `/api/compliance/employees?${p}`;
  }, [q, bu, status, category, offset]);
  const { data, error, loading } = useApi<{ total: number; items: Person[]; status_counts: Record<string, number> }>(url);
  return (
    <>
      <PageHeader title={user.role === "Manager" ? "Direct reports" : "Employees"} intro="Active employees on the reference date, with their compliance status. Select a name to open the full profile." />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input placeholder="Search name, email or code" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} className="w-64" />
        <Select value={bu} onChange={(e) => { setBu(e.target.value); setOffset(0); }} aria-label="Business unit">
          <option value="">All business units</option>
          {lookups.data?.bus.map((b) => <option key={b}>{b}</option>)}
        </Select>
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }} aria-label="Status">
          <option value="">All statuses</option>
          {["Compliant", "At Risk", "Non-Compliant", "Unresolved", "Not Applicable"].map((s) => <option key={s}>{s}</option>)}
        </Select>
        <Select value={category} onChange={(e) => { setCategory(e.target.value); setOffset(0); }} aria-label="Category">
          <option value="">Internal and external</option>
          <option value="KLx_Int">Internal</option>
          <option value="KLx_Ext">External</option>
        </Select>
      </div>
      <ErrorText error={error} />
      {loading && !data ? <Loading what="employees" /> : data && (
        <div className="overflow-x-auto rounded-[10px] border border-rule bg-surface">
          <table className="ledger">
            <thead><tr><th>Employee</th><th>Business unit</th><th>Status</th><th className="num">Overdue</th><th className="num">At risk</th><th>Next deadline</th></tr></thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.person_id}>
                  <td><LinkText href={`/people/${p.person_id}`}>{p.name}</LinkText><div className="text-xs text-muted">{p.code}, {p.job_title || "–"}</div></td>
                  <td>{p.bu}<div className="text-xs text-muted">{p.category === "KLx_Int" ? "Internal" : "External"}</div></td>
                  <td><StatusPill status={p.status} /></td>
                  <td className="num">{p.counts?.["Non-Compliant"] ?? 0}</td>
                  <td className="num">{p.counts?.["At Risk"] ?? 0}</td>
                  <td className="tnum whitespace-nowrap">{p.next_deadline ? fmtDate(p.next_deadline) : "None upcoming"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && <Empty>No employee matches these filters.</Empty>}
          <div className="flex items-center justify-between border-t border-rule px-3 py-2 text-xs text-muted">
            <span className="tnum">{data.total.toLocaleString("en-GB")} employees, showing {Math.min(offset + 1, data.total)} to {Math.min(offset + 50, data.total)}</span>
            <span className="flex gap-2">
              <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</Button>
              <Button size="sm" disabled={offset + 50 >= data.total} onClick={() => setOffset(offset + 50)}>Next</Button>
            </span>
          </div>
        </div>
      )}
    </>
  );
}
