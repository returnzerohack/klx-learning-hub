"use client";

import * as React from "react";
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/data/states";
import { Skeleton } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

export type { ColumnDef };

export interface ServerPaging {
  total: number;
  limit: number;
  offset: number;
  onOffset: (offset: number) => void;
}

/** TanStack table with sortable headers and pagination (client-side, or server-side via `paging`).
 *  Column meta: { align: "right" } for numbers, { className } for cell classes. */
export function DataTable<T>({
  columns,
  data,
  loading,
  empty = "Nothing to show for these filters.",
  pageSize = 15,
  paging,
  onRowClick,
  rowKey,
  className,
  initialSort,
  caption,
  stickyHeader,
}: {
  columns: ColumnDef<T, unknown>[];
  data: T[];
  loading?: boolean;
  empty?: React.ReactNode;
  pageSize?: number;
  paging?: ServerPaging;
  onRowClick?: (row: T) => void;
  rowKey?: (row: T, i: number) => string;
  className?: string;
  initialSort?: SortingState;
  caption?: string;
  stickyHeader?: boolean;
}) {
  const [sorting, setSorting] = React.useState<SortingState>(initialSort || []);
  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: paging ? undefined : getSortedRowModel(),
    manualSorting: !!paging,
    getPaginationRowModel: paging ? undefined : getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
    getRowId: rowKey ? (r, i) => rowKey(r, i) : undefined,
  });
  const rows = paging ? table.getCoreRowModel().rows : table.getRowModel().rows;
  const total = paging ? paging.total : data.length;
  const from = paging ? paging.offset : table.getState().pagination.pageIndex * table.getState().pagination.pageSize;
  const size = paging ? paging.limit : table.getState().pagination.pageSize;
  const canPrev = from > 0;
  const canNext = from + size < total;

  return (
    <div className={className}>
      <TableWrap className={cn(stickyHeader && "max-h-[36rem] overflow-y-auto")}>
        <Table>
          {caption && <caption className="sr-only">{caption}</caption>}
          <THead className={cn(stickyHeader && "sticky top-0 z-10")}>
            {table.getHeaderGroups().map((hg) => (
              <TR key={hg.id}>
                {hg.headers.map((h) => {
                  const meta = h.column.columnDef.meta as { align?: string; className?: string } | undefined;
                  const sortable = h.column.getCanSort() && !paging;
                  const dir = h.column.getIsSorted();
                  return (
                    <TH key={h.id} className={cn(meta?.align === "right" && "num", meta?.className)} aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}>
                      {h.isPlaceholder ? null : sortable ? (
                        <button
                          type="button"
                          onClick={h.column.getToggleSortingHandler()}
                          className={cn("inline-flex items-center gap-1 hover:text-ink", meta?.align === "right" && "flex-row-reverse")}
                        >
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : dir === "desc" ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUpDown className="size-3 opacity-40" aria-hidden />}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </TH>
                  );
                })}
              </TR>
            ))}
          </THead>
          <TBody>
            {loading && !data.length
              ? Array.from({ length: 5 }).map((_, i) => (
                  <TR key={i}>
                    {columns.map((_, j) => (
                      <TD key={j}>
                        <Skeleton className="h-4 w-full max-w-40" />
                      </TD>
                    ))}
                  </TR>
                ))
              : rows.map((r) => (
                  <TR
                    key={r.id}
                    onClick={onRowClick ? () => onRowClick(r.original) : undefined}
                    className={cn(onRowClick && "cursor-pointer hover:bg-subtle/70", loading && "opacity-60")}
                  >
                    {r.getVisibleCells().map((c) => {
                      const meta = c.column.columnDef.meta as { align?: string; className?: string } | undefined;
                      return (
                        <TD key={c.id} className={cn(meta?.align === "right" && "num", meta?.className)}>
                          {flexRender(c.column.columnDef.cell, c.getContext())}
                        </TD>
                      );
                    })}
                  </TR>
                ))}
          </TBody>
        </Table>
        {!loading && !rows.length && <EmptyState title="No results" className="py-8">{empty}</EmptyState>}
      </TableWrap>
      {total > size && (
        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-2.5 text-xs text-ink-2">
          <span className="tnum">
            {(from + 1).toLocaleString("en-GB")}–{Math.min(from + size, total).toLocaleString("en-GB")} of {total.toLocaleString("en-GB")}
          </span>
          <div className="flex gap-1">
            <Button size="icon-sm" variant="ghost" disabled={!canPrev} aria-label="Previous page"
              onClick={() => (paging ? paging.onOffset(Math.max(0, from - size)) : table.previousPage())}>
              <ChevronLeft />
            </Button>
            <Button size="icon-sm" variant="ghost" disabled={!canNext} aria-label="Next page"
              onClick={() => (paging ? paging.onOffset(from + size) : table.nextPage())}>
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
