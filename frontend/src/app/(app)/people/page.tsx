"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { useApi, useDebounced } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/select";
import { Segmented } from "@/components/ui/misc";
import { DataTable, type ColumnDef } from "@/components/data/data-table";
import { StatusBadge } from "@/components/data/status";
import { ErrorState } from "@/components/data/states";
import { fmtDate } from "@/lib/format";
import { qs } from "@/lib/utils";
import type { PersonBrief } from "@/types/api";

const STATUSES = ["Compliant", "At Risk", "Non-Compliant", "Unresolved", "Not Applicable"];

export default function PeoplePage() {
  const router = useRouter();
  const { user } = useShell();
  const [q, setQ] = React.useState("");
  const dq = useDebounced(q, 300);
  const [bu, setBu] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [offset, setOffset] = React.useState(0);
  React.useEffect(() => setOffset(0), [dq, bu, status, category]);
  const lookups = useApi<{ bus: string[] }>("/api/lookups");
  const list = useApi<{ total: number; items: PersonBrief[]; status_counts: Record<string, number> }>(`/api/compliance/employees${qs({ q: dq, bu, status, category, limit: 25, offset })}`);
  const columns: ColumnDef<PersonBrief, unknown>[] = [
    { header: "Employee", accessorKey: "name", enableSorting: false, cell: ({ row: { original: p } }) => <div><p className="font-medium text-ink">{p.name}</p><p className="text-2xs text-ink-2">{p.code}, {p.job_title || "–"}</p></div> },
    { header: "Business unit", accessorKey: "bu", enableSorting: false, cell: ({ row: { original: p } }) => <div>{p.bu}<p className="text-2xs text-ink-2">{p.category === "KLx_Int" ? "Internal" : "External"}</p></div> },
    { header: "Status", accessorKey: "status", enableSorting: false, cell: ({ getValue }) => <StatusBadge status={getValue() as string} /> },
    { header: "Overdue", id: "o", enableSorting: false, meta: { align: "right" }, cell: ({ row: { original: p } }) => p.counts?.["Non-Compliant"] ?? 0 },
    { header: "At risk", id: "r", enableSorting: false, meta: { align: "right" }, cell: ({ row: { original: p } }) => p.counts?.["At Risk"] ?? 0 },
    { header: "Next deadline", accessorKey: "next_deadline", enableSorting: false, cell: ({ getValue }) => <span className="tnum whitespace-nowrap">{getValue() ? fmtDate(getValue() as string) : "None upcoming"}</span> },
  ];
  return (
    <>
      <PageHeader title={user.role === "Manager" ? "My team" : "Employees"} description="Active employees on the reference date and their compliance status. Select a row to open the profile." />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or code" className="w-60 pl-8" aria-label="Search employees" /></div>
          {user.role === "Training" && <SimpleSelect label="Business unit" value={bu} onChange={setBu} allLabel="All business units" options={lookups.data?.bus || []} />}
          <SimpleSelect label="Internal or external" value={category} onChange={setCategory} allLabel="Internal and external" options={[{ value: "KLx_Int", label: "Internal" }, { value: "KLx_Ext", label: "External" }]} className="w-48" />
          <Segmented className="ml-auto" size="sm" label="Status" value={status || "all"} onChange={(v) => setStatus(v === "all" ? "" : v)}
            options={[{ value: "all", label: "All" }, ...STATUSES.slice(0, 4).map((s) => ({ value: s, label: s, count: list.data?.status_counts?.[s] }))]} />
        </div>
        <ErrorState error={list.error} className="mx-5 mb-3" />
        <DataTable columns={columns} data={list.data?.items || []} loading={list.loading} rowKey={(p) => p.person_id} onRowClick={(p) => router.push(`/people/${p.person_id}`)}
          paging={list.data ? { total: list.data.total, limit: 25, offset, onOffset: setOffset } : undefined} caption="Employees" />
      </Card>
    </>
  );
}
