"use client";

import * as React from "react";
import {
  BaseEdge, Background, Controls, useViewport, Handle, MiniMap, Position, ReactFlow, ReactFlowProvider, getBezierPath, useReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  BookOpen, ChevronLeft, ChevronRight, Info, Landmark, Maximize2, ScrollText, Search, Target, TriangleAlert, Users, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { COL_GAP, connected, hiddenByCollapse, layerIndex, layoutColumns, NODE_H, NODE_W } from "./layout";
import { LAYER_LABEL, type DnaEdge, type DnaNode, type GraphResponse, type Layer } from "./types";

type NodeData = DnaNode & { dim: boolean; lit: boolean; order: number; collapsed: boolean; hasChildren: boolean; match: boolean; onToggle: (id: string) => void };
type EdgeData = DnaEdge & { dim: boolean; lit: boolean; order: number; drawKey: number };
type FlowNode = Node<NodeData, "dna">;
type FlowEdge = Edge<EdgeData, "dna">;

const ICON: Record<Layer, typeof Landmark> = { regulation: Landmark, obligation: ScrollText, role: Users, competency: Target, gap: TriangleAlert, resource: BookOpen };
const TONE: Record<Layer, string> = {
  regulation: "border-navy/30 bg-navy text-white",
  obligation: "border-line-strong bg-surface",
  role: "border-info/30 bg-info-50",
  competency: "border-teal/40 bg-teal-50",
  gap: "border-line-strong bg-surface",
  resource: "border-line-strong bg-surface",
};

function DnaNodeView({ data, selected }: NodeProps<FlowNode>) {
  const Icon = ICON[data.layer];
  const draft = data.status === "draft";
  const cov = data.status === "coverage_gap";
  const dark = data.layer === "regulation";
  return (
    <div
      className={cn("dna-node group relative flex items-start gap-2 rounded-[10px] border px-2.5 py-2 text-left shadow-[0_1px_2px_rgb(23_52_71/0.06)]",
        TONE[data.layer], draft && "border-dashed", cov && "border-dashed border-warn-600 bg-warn-50",
        data.layer === "gap" && data.gap && "border-crit/40",
        data.dim && "dna-dim", data.lit && "dna-lit", selected && "ring-2 ring-teal-700 ring-offset-1", data.match && "ring-2 ring-warn",
        data.layer === "competency" && data.gap && data.lit && "dna-pulse")}
      style={{ width: NODE_W, minHeight: NODE_H, ["--dna-order" as string]: data.order }}
      title={`${LAYER_LABEL[data.layer]}: ${data.label}${data.sub ? ` — ${data.sub}` : ""}`}
    >
      <Handle type="target" position={Position.Left} className="!size-1.5 !border-0 !bg-line-strong" isConnectable={false} />
      <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-md", dark ? "bg-white/15 text-cyan" : "bg-subtle text-ink-2",
        data.layer === "gap" && data.gap && "bg-crit-50 text-crit-700", cov && "bg-warn-50 text-warn-700")}>
        <Icon className="size-3.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("line-clamp-2 text-xs font-semibold leading-snug", dark ? "text-white" : "text-ink")}>{data.label}</span>
        {data.sub && <span className={cn("mt-0.5 line-clamp-1 block text-2xs", dark ? "text-white/70" : "text-ink-2")}>{data.sub}</span>}
        {draft && <span className="mt-1 inline-block rounded bg-warn-50 px-1 text-[10px] font-medium text-warn-700">Draft — not validated</span>}
      </span>
      {data.hasChildren && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); data.onToggle(data.id); }}
          className={cn("nodrag absolute -right-2.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full border bg-surface text-ink-2 shadow-sm hover:text-ink",
            "border-line-strong")}
          aria-label={data.collapsed ? `Expand ${data.label}` : `Collapse ${data.label}`}
          aria-expanded={!data.collapsed}
        >
          {data.collapsed ? <ChevronRight className="size-3" /> : <ChevronLeft className="size-3" />}
        </button>
      )}
      <Handle type="source" position={Position.Right} className="!size-1.5 !border-0 !bg-line-strong" isConnectable={false} />
    </div>
  );
}

function DnaEdgeView({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerEnd }: EdgeProps<FlowEdge>) {
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const d = data!;
  const stroke = d.learning ? "var(--color-teal)" : d.rel === "COVERAGE_GAP" ? "var(--color-warn-600)" : d.lit ? "var(--color-navy)" : "var(--color-line-strong)";
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={cn("dna-edge", d.dim && "dna-dim", d.lit && "dna-lit", d.learning && d.lit && "dna-draw")}
        style={{ stroke, strokeWidth: d.lit ? 1.8 : 1.1, strokeDasharray: d.status === "draft" ? "5 4" : undefined,
          ["--dna-order" as string]: d.order } as React.CSSProperties}
        key={d.learning ? `${id}-${d.drawKey}` : id}
      />
      <path d={path} fill="none" stroke="transparent" strokeWidth={14} className="cursor-pointer" />
    </>
  );
}

/** Column headings follow pan and zoom horizontally but keep a readable size and stay pinned to the top. */
function ColumnHeadings() {
  const { x, zoom } = useViewport();
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-7 border-b border-line bg-surface/90 backdrop-blur-sm" aria-hidden>
      {(Object.keys(LAYER_LABEL) as Layer[]).map((l) => (
        <span key={l} title={LAYER_LABEL[l]}
          className="absolute top-1.5 -translate-x-1/2 overflow-hidden text-ellipsis whitespace-nowrap text-center text-2xs font-semibold uppercase tracking-wide text-ink-2"
          style={{ left: x + (layerIndex(l) * COL_GAP + NODE_W / 2) * zoom, maxWidth: Math.max(24, COL_GAP * zoom - 12) }}>{LAYER_LABEL[l]}</span>
      ))}
    </div>
  );
}

const nodeTypes = { dna: DnaNodeView };
const edgeTypes = { dna: DnaEdgeView };

export interface Filters { bu: string; regulation: string; role: string; competency: string; drafts: boolean }

function ExplorerInner({ graph, filters, onFilters, canDrafts, selected, onSelect, focus, overlay }: {
  graph: GraphResponse;
  filters: Filters;
  onFilters: (f: Filters) => void;
  canDrafts: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  focus: number;
  /** Rendered over the right of the canvas (the impact inspector). */
  overlay?: React.ReactNode;
}) {
  const rf = useReactFlow<FlowNode, FlowEdge>();
  const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set());
  const [q, setQ] = React.useState("");
  const [edgeInfo, setEdgeInfo] = React.useState<DnaEdge | null>(null);
  const [drawKey, setDrawKey] = React.useState(0);
  const toggle = React.useCallback((id: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);

  const layerOf = React.useMemo(() => { const m = new Map(graph.nodes.map((n) => [n.id, n.layer])); return (id: string) => m.get(id); }, [graph.nodes]);
  const hidden = React.useMemo(() => hiddenByCollapse(graph.nodes, graph.edges, collapsed), [graph, collapsed]);
  const visNodes = React.useMemo(() => graph.nodes.filter((n) => !hidden.has(n.id)), [graph.nodes, hidden]);
  const visEdges = React.useMemo(() => graph.edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target)), [graph.edges, hidden]);
  const pos = React.useMemo(() => layoutColumns(visNodes, visEdges), [visNodes, visEdges]);
  const chain = React.useMemo(() => (selected && layerOf(selected) ? connected(selected, visEdges, layerOf) : null), [selected, visEdges, layerOf]);
  const ql = q.trim().toLowerCase();
  const matches = React.useMemo(() => new Set(ql.length >= 2 ? visNodes.filter((n) => `${n.label} ${n.sub || ""}`.toLowerCase().includes(ql)).map((n) => n.id) : []), [visNodes, ql]);
  const children = React.useMemo(() => new Set(graph.edges.map((e) => e.source)), [graph.edges]);

  React.useEffect(() => { setDrawKey((k) => k + 1); }, [selected]);

  // All framing uses the layout's own coordinates, so it never waits for React Flow to measure nodes.
  // With a selection, the inspector overlays the right of the canvas: frame the chain left of it.
  const wrap = React.useRef<HTMLDivElement>(null);
  const frame = React.useCallback((ids: Iterable<string> | null, reserveInspector: boolean, duration = 450) => {
    const all = ids ? [...ids] : [...pos.keys()];
    const pts = all.map((x) => pos.get(x)).filter(Boolean) as { x: number; y: number }[];
    const box = wrap.current?.getBoundingClientRect();
    if (!pts.length || !box || !box.width) return;
    const x0 = Math.min(...pts.map((q) => q.x)), y0 = Math.min(...pts.map((q) => q.y)) - 36;
    const bw = Math.max(...pts.map((q) => q.x)) + NODE_W - x0, bh = Math.max(...pts.map((q) => q.y)) + NODE_H - y0;
    const pad = 28, reserve = reserveInspector ? Math.min(400, box.width * 0.5) : 0;
    const w = box.width - reserve - 2 * pad, h = box.height - 2 * pad;
    const zoom = Math.max(0.2, Math.min(1, w / bw, h / bh));
    rf.setViewport({ x: pad + (w - bw * zoom) / 2 - x0 * zoom, y: pad + (h - bh * zoom) / 2 - y0 * zoom, zoom }, { duration });
  }, [pos, rf]);
  const frameChain = (id: string) => frame(connected(id, visEdges, layerOf), true, 500);

  const nodes: FlowNode[] = visNodes.map((n) => {
    const lit = !!chain?.has(n.id);
    return {
      id: n.id, type: "dna", position: pos.get(n.id) || { x: 0, y: 0 }, selected: n.id === selected,
      data: { ...n, lit, dim: !!chain && !lit, order: chain ? layerIndex(n.layer) : 0, collapsed: collapsed.has(n.id),
        hasChildren: children.has(n.id) && n.layer !== "gap", match: matches.has(n.id), onToggle: toggle },
      ariaLabel: `${LAYER_LABEL[n.layer]}: ${n.label}`, draggable: false,
    };
  });
  const edges: FlowEdge[] = visEdges.map((e) => {
    const lit = !!chain?.has(e.source) && !!chain?.has(e.target);
    const sl = layerOf(e.source);
    return { id: e.id, source: e.source, target: e.target, type: "dna",
      data: { ...e, lit, dim: !!chain && !lit, order: chain && sl ? layerIndex(sl) : 0, drawKey } };
  });

  React.useEffect(() => {
    const t = setTimeout(() => frame(null, false, 0), 30);
    return () => clearTimeout(t);
  }, [graph, focus]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    if (!matches.size) return;
    frame(matches, !!selected, 400);
  }, [matches]); // eslint-disable-line react-hooks/exhaustive-deps

  const opts = (xs: { id: string; label: string }[]) => xs.map((x) => ({ value: x.id, label: x.label }));

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
        <SimpleSelect label="Business unit" value={filters.bu} onChange={(v) => onFilters({ ...filters, bu: v })} allLabel="All business units" options={graph.filters.bus} />
        <SimpleSelect label="Regulation" value={filters.regulation} onChange={(v) => onFilters({ ...filters, regulation: v })} allLabel="All regulations" options={opts(graph.filters.regulations)} />
        <SimpleSelect label="Role" value={filters.role} onChange={(v) => onFilters({ ...filters, role: v })} allLabel="All roles" options={graph.filters.roles} />
        <SimpleSelect label="Competency" value={filters.competency} onChange={(v) => onFilters({ ...filters, competency: v })} allLabel="All competencies" options={opts(graph.filters.competencies)} />
        {canDrafts && (
          <label className="ml-1 inline-flex items-center gap-2 text-xs text-ink-2">
            <Switch checked={filters.drafts} onCheckedChange={(v: boolean) => onFilters({ ...filters, drafts: v })} aria-label="Include drafts" /> Include drafts
          </label>
        )}
        <div className="relative ml-auto w-52">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search nodes" className="h-8 pl-8 text-xs" aria-label="Search nodes" />
        </div>
        <Button size="sm" variant="ghost" onClick={() => { setCollapsed(new Set()); onSelect(null); frame(null, false, 400); }}>
          <Maximize2 /> Fit
        </Button>
      </div>
      <div ref={wrap} className="relative min-h-0 flex-1">
        <ReactFlow<FlowNode, FlowEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodeClick={(_, n) => { setEdgeInfo(null); const next = n.id === selected ? null : n.id; onSelect(next); if (next) frameChain(next); }}
          onEdgeClick={(_, e) => setEdgeInfo(graph.edges.find((x) => x.id === e.id) || null)}
          onPaneClick={() => { setEdgeInfo(null); onSelect(null); }}
          nodesConnectable={false}
          nodesDraggable={false}
          minZoom={0.2}
          maxZoom={1.8}
          className="dna-flow"
        >
          <ColumnHeadings />
          <Background gap={22} size={1} color="var(--color-line)" />
          <Controls showInteractive={false} position="bottom-left" />
          <MiniMap pannable zoomable position="bottom-right" className="!h-24 !w-36 !rounded-md !border !border-line"
            nodeColor={(n: FlowNode) => (n.data.layer === "regulation" ? "#173447" : n.data.gap ? "#dc2626" : "#cbd5e1")} />
        </ReactFlow>
        {edgeInfo && (
          <div role="dialog" aria-label="Relationship explanation"
            className="absolute left-14 top-10 z-10 w-96 max-w-[calc(100%-5rem)] rounded-[var(--radius-card)] border border-line bg-surface p-3.5 shadow-[var(--shadow-pop)] animate-pop">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-2xs font-semibold uppercase tracking-wide text-ink-2">{edgeInfo.rel.replaceAll("_", " ").toLowerCase()}
                  <span className={cn("ml-2 rounded px-1 normal-case", edgeInfo.status === "draft" ? "bg-warn-50 text-warn-700" : "bg-subtle text-ink-2")}>{edgeInfo.status}</span></p>
                <p className="mt-1 text-xs leading-relaxed text-ink">{edgeInfo.explanation}</p>
                {edgeInfo.evidence.filter((e) => e.ref).length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-2xs text-ink-2">
                    {edgeInfo.evidence.filter((e) => e.ref).slice(0, 4).map((e, i) => (
                      <li key={i} className="truncate">{e.kind}: {e.ref?.startsWith("http") ? <a className="text-teal-700 hover:underline" href={e.ref} target="_blank" rel="noreferrer">{e.ref}</a> : e.ref}{e.location ? ` · ${e.location}` : ""}</li>
                    ))}
                  </ul>
                )}
              </div>
              <button onClick={() => setEdgeInfo(null)} aria-label="Close explanation" className="text-ink-2 hover:text-ink"><X className="size-4" /></button>
            </div>
          </div>
        )}
        {overlay}
        <div className="pointer-events-none absolute right-3 top-10 flex flex-col items-end gap-1 rounded-md bg-surface/85 px-2 py-1.5 text-2xs text-ink-2 backdrop-blur">
          <span className="inline-flex items-center gap-1.5"><span className="h-px w-5 bg-line-strong" />validated</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-px w-5 border-t border-dashed border-ink-3" />draft</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-px w-5 bg-teal" />learning link</span>
        </div>
      </div>
    </div>
  );
}

export function DnaExplorer(props: React.ComponentProps<typeof ExplorerInner>) {
  return <ReactFlowProvider><ExplorerInner {...props} /></ReactFlowProvider>;
}

/** Accessible alternative to the graph: the same chains as rows. */
export function DnaList({ graph, onSelect }: { graph: GraphResponse; onSelect: (id: string) => void }) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const out = (id: string, rel?: string) => graph.edges.filter((e) => e.source === id && (!rel || e.rel === rel)).map((e) => byId.get(e.target)!).filter(Boolean);
  const rows = graph.nodes.filter((n) => n.layer === "obligation").map((o) => {
    const reg = graph.edges.find((e) => e.target === o.id && e.rel === "HAS_OBLIGATION");
    const roles = out(o.id);
    const comps = [...new Map(roles.flatMap((r) => out(r.id)).map((c) => [c.id, c])).values()];
    return { reg: reg ? byId.get(reg.source) : undefined, o, roles, comps };
  });
  return (
    <div className="overflow-auto p-1">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Regulatory chains</caption>
        <thead className="text-2xs uppercase tracking-wide text-ink-2">
          <tr>{["Regulation", "Obligation", "Roles", "Competencies, gaps and courses"].map((h) => <th key={h} className="border-b border-line px-3 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(({ reg, o, roles, comps }) => (
            <tr key={o.id} className="align-top">
              <td className="border-b border-line px-3 py-2"><button className="font-medium text-ink hover:underline" onClick={() => reg && onSelect(reg.id)}>{reg?.label}</button></td>
              <td className="border-b border-line px-3 py-2"><button className="text-left hover:underline" onClick={() => onSelect(o.id)}><span className="font-medium">{o.label}</span><span className="block text-2xs text-ink-2">{o.sub}</span></button></td>
              <td className="border-b border-line px-3 py-2 text-2xs text-ink-2">{roles.map((r) => r.label).join(", ") || "None in scope"}</td>
              <td className="border-b border-line px-3 py-2">
                <ul className="space-y-1.5">
                  {comps.map((c) => {
                    const gap = out(c.id)[0];
                    const res = gap ? out(gap.id) : [];
                    return (
                      <li key={c.id}>
                        <button className="font-medium hover:underline" onClick={() => onSelect(c.id)}>{c.label}</button>
                        <span className="text-2xs text-ink-2"> — {gap?.label}, {gap?.sub}. Courses: {res.map((r) => r.label).join("; ") || "none"}</span>
                      </li>
                    );
                  })}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

