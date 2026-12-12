import type { DnaEdge, DnaNode, Layer } from "./types";

export const NODE_W = 216;
export const NODE_H = 62;
export const COL_GAP = 300;
const ROW_GAP = 82;
const ORDER: Layer[] = ["regulation", "obligation", "role", "competency", "gap", "resource"];

export const layerIndex = (l: Layer) => ORDER.indexOf(l);

/**
 * Layered left-to-right layout. The graph is strictly six columns, so a general-purpose engine
 * (ELK, Dagre) would only add weight: columns are fixed and rows are ordered by the barycentre of
 * each node's neighbours, swept forwards then backwards to reduce edge crossings.
 */
export function layoutColumns(nodes: DnaNode[], edges: DnaEdge[]): Map<string, { x: number; y: number }> {
  const cols: DnaNode[][] = ORDER.map((l) => nodes.filter((n) => n.layer === l));
  const nbr = new Map<string, string[]>();
  for (const e of edges) {
    nbr.set(e.source, [...(nbr.get(e.source) || []), e.target]);
    nbr.set(e.target, [...(nbr.get(e.target) || []), e.source]);
  }
  const rank = new Map<string, number>();
  cols.forEach((c) => c.forEach((n, i) => rank.set(n.id, i)));
  const sweep = (from: number, to: number, step: number) => {
    for (let ci = from; ci !== to; ci += step) {
      const col = cols[ci];
      const prev = new Set(cols[ci - step]?.map((n) => n.id) || []);
      const bary = (n: DnaNode) => {
        const r = (nbr.get(n.id) || []).filter((id) => prev.has(id)).map((id) => rank.get(id) ?? 0);
        return r.length ? r.reduce((a, b) => a + b, 0) / r.length : rank.get(n.id) ?? 0;
      };
      col.sort((a, b) => bary(a) - bary(b) || a.label.localeCompare(b.label));
      col.forEach((n, i) => rank.set(n.id, i));
    }
  };
  sweep(1, ORDER.length, 1);
  sweep(ORDER.length - 2, -1, -1);
  sweep(1, ORDER.length, 1);
  const tallest = Math.max(1, ...cols.map((c) => c.length));
  const pos = new Map<string, { x: number; y: number }>();
  cols.forEach((col, ci) => {
    const offset = ((tallest - col.length) * ROW_GAP) / 2;
    col.forEach((n, i) => pos.set(n.id, { x: ci * COL_GAP, y: offset + i * ROW_GAP }));
  });
  return pos;
}

/** Nodes connected to `id`. For a regulation, its downstream chain; otherwise upstream and downstream. */
export function connected(id: string, edges: DnaEdge[], layerOf: (id: string) => Layer | undefined): Set<string> {
  const out = new Map<string, string[]>();
  const inn = new Map<string, string[]>();
  for (const e of edges) {
    out.set(e.source, [...(out.get(e.source) || []), e.target]);
    inn.set(e.target, [...(inn.get(e.target) || []), e.source]);
  }
  const seen = new Set([id]);
  const walk = (start: string, adj: Map<string, string[]>) => {
    const stack = [start];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const nxt of adj.get(cur) || []) if (!seen.has(nxt)) { seen.add(nxt); stack.push(nxt); }
    }
  };
  walk(id, out);
  if (layerOf(id) !== "regulation") walk(id, inn);
  return seen;
}

/** Nodes hidden because every path to them from a regulation goes through a collapsed node. */
export function hiddenByCollapse(nodes: DnaNode[], edges: DnaEdge[], collapsed: Set<string>): Set<string> {
  if (!collapsed.size) return new Set();
  const out = new Map<string, string[]>();
  for (const e of edges) out.set(e.source, [...(out.get(e.source) || []), e.target]);
  const reach = new Set<string>();
  const stack = nodes.filter((n) => n.layer === "regulation").map((n) => n.id);
  stack.forEach((id) => reach.add(id));
  while (stack.length) {
    const cur = stack.pop()!;
    if (collapsed.has(cur)) continue;
    for (const nxt of out.get(cur) || []) if (!reach.has(nxt)) { reach.add(nxt); stack.push(nxt); }
  }
  return new Set(nodes.filter((n) => !reach.has(n.id)).map((n) => n.id));
}
