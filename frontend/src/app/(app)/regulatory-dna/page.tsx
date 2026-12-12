"use client";

import * as React from "react";
import { AnimatePresence } from "motion/react";
import { ClipboardCheck, Download, FileUp, GitBranch, ListTree, Network, Route, Tag } from "lucide-react";
import { api, download } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { KpiStrip } from "@/features/dashboard/shared";
import { EmptyState, ErrorState, LoadingBlock, Notice } from "@/components/data/states";
import { qs } from "@/lib/utils";
import { DnaExplorer, DnaList, type Filters } from "@/features/regdna/DnaExplorer";
import { ImpactInspector, WhyDialog } from "@/features/regdna/ImpactInspector";
import { ImportDialog, PublishDialog, ReviewQueue } from "@/features/regdna/ReviewQueue";
import { ManagerView, TrainingView } from "@/features/regdna/Views";
import type { GraphResponse, Metrics } from "@/features/regdna/types";

const fmt = (n: number | undefined) => (n ?? 0).toLocaleString("en-GB");

export default function RegulatoryDnaPage() {
  const { user } = useShell();
  const role = user.role;
  const training = role === "Training";
  const [tab, setTab] = React.useState("explorer");
  const [view, setView] = React.useState<"graph" | "list">("graph");
  const [filters, setFilters] = React.useState<Filters>({ bu: "", regulation: "", role: "", competency: "", drafts: false });
  const [selected, setSelected] = React.useState<string | null>(null);
  const [focus, setFocus] = React.useState(0);
  const [why, setWhy] = React.useState<{ personId: string; competencyId: string } | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const [publishOpen, setPublishOpen] = React.useState(false);
  const [reviewReg, setReviewReg] = React.useState<string | null>(null);
  const [refresh, setRefresh] = React.useState(0);
  const act = useAction();

  const summary = useApi<Metrics>(`/api/regdna/summary?r=${refresh}`);
  const graph = useApi<GraphResponse>(`/api/regdna/graph${qs({ bu: filters.bu, regulation: filters.regulation, role: filters.role, competency: filters.competency, drafts: filters.drafts ? "true" : "", r: refresh })}`);
  const changed = () => setRefresh((n) => n + 1);

  // A filter change can remove the selected node from the graph.
  React.useEffect(() => {
    if (selected && graph.data && !graph.data.nodes.some((n) => n.id === selected)) setSelected(null);
  }, [graph.data, selected]);

  const m = summary.data;
  const drafts = m?.pending_review ?? 0;
  const generate = (regulationId: string) => act.run(async () => {
    const r = await api<{ title: string }>("/api/regdna/pathways/generate", { body: { regulation_id: regulationId, bu: filters.bu || null, role: filters.role || null } });
    changed();
    setTab("pathways");
    return r;
  }, (r) => `${r.title} proposed. Approve it to publish.`);

  const exportCsv = () => act.run(() => download("/api/regdna/export.csv", "regulatory-impact.csv"));
  const inspector = (
    <AnimatePresence mode="wait">
      {selected && (
        <ImpactInspector key={selected} nodeId={selected} drafts={filters.drafts} role={role} onClose={() => setSelected(null)}
          onReview={(id) => openReview(id)} onGenerate={generate} onExport={exportCsv}
          onWhy={(personId, competencyId) => setWhy({ personId, competencyId })} />
      )}
    </AnimatePresence>
  );
  const openReview = (regulationId?: string) => { setReviewReg(regulationId || null); setTab("review"); };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Regulatory DNA"
        meta={m?.scope && <span>{m.scope}{drafts > 0 && training ? ` · ${fmt(drafts)} draft item${drafts === 1 ? "" : "s"} awaiting validation` : ""}</span>}
        actions={
          <>
            <Button variant="secondary" onClick={() => { setTab("explorer"); setSelected(null); setFocus((n) => n + 1); }}><Network /> Explore regulations</Button>
            <Button variant="secondary" onClick={() => { setTab("explorer"); const r = graph.data?.nodes.find((n) => n.layer === "regulation"); if (r) setSelected(r.id); }}><GitBranch /> Analyze impact</Button>
            {training && <Button variant="secondary" onClick={() => setTab("pathways")}><Route /> Generate pathways</Button>}
            {training && <Button variant="primary" onClick={() => setImportOpen(true)}><FileUp /> Import regulation</Button>}
          </>
        }
      />

      <KpiStrip
        cols={5}
        loading={!m}
        cells={[
          { label: "Active regulatory obligations", value: fmt(m?.active_obligations), sub: training && drafts ? `+${fmt(drafts)} draft items not counted` : "Validated only" },
          { label: "Roles impacted", value: fmt(m?.roles_impacted), sub: "PIFOR target groups with people in scope" },
          { label: "Competency gaps", value: fmt(m?.competency_gaps), sub: "Verified gaps, person × competency" },
          { label: "Employees requiring training", value: fmt(m?.employees_requiring_training), sub: `${fmt(m?.employees_missing_evidence)} more with missing evidence only` },
          { label: "Learning coverage gaps", value: fmt(m?.coverage_gaps), sub: "Required competencies no course covers" },
        ]}
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="explorer"><Network className="size-4" /> DNA Explorer</TabsTrigger>
          <TabsTrigger value="pathways"><Route className="size-4" /> {training ? "Learning intelligence" : "My team readiness"}</TabsTrigger>
          {training && <TabsTrigger value="review"><ClipboardCheck className="size-4" /> Review queue{drafts ? ` (${fmt(drafts)})` : ""}</TabsTrigger>}
        </TabsList>

        <TabsContent value="explorer" className="mt-4">
          {graph.error ? <ErrorState error={graph.error} onRetry={graph.reload} /> : !graph.data ? <LoadingBlock rows={10} /> : !graph.data.nodes.length && !filters.drafts ? (
            <Card>
              <EmptyState icon={Network} title="No validated regulatory mapping yet" className="py-16"
                action={training ? <div className="flex gap-2">
                  {drafts > 0 && <Button variant="secondary" onClick={() => setFilters({ ...filters, drafts: true })}>Show {fmt(drafts)} draft items</Button>}
                  <Button variant="primary" onClick={() => setImportOpen(true)}><FileUp /> Import regulation</Button></div> : undefined}>
                {training ? "Import or research regulations, then validate the mapping in the review queue." : "Training has not validated any regulatory mapping yet."}
              </EmptyState>
            </Card>
          ) : (
            <>
              {filters.drafts && <Notice tone="warn" className="mb-3">Draft items are shown with dashed outlines. They are AI or imported interpretations, not legally validated, and are excluded from the indicators above.</Notice>}
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs text-ink-2">{graph.data.nodes.length} nodes · select a node to trace its chain; select a link to see why it exists.</p>
                <div className="flex items-center gap-2">
                  {training && <Button size="sm" variant="ghost" onClick={() => setPublishOpen(true)}><Tag /> Publish version</Button>}
                  <Button size="sm" variant="ghost" onClick={exportCsv}><Download /> Export</Button>
                  <Segmented label="View" size="sm" value={view} onChange={setView}
                    options={[{ value: "graph", label: <span className="inline-flex items-center gap-1"><Network className="size-3.5" /> Graph</span> }, { value: "list", label: <span className="inline-flex items-center gap-1"><ListTree className="size-3.5" /> List</span> }]} />
                </div>
              </div>
              <Card className="relative h-[calc(100vh-15rem)] min-h-[560px] overflow-hidden">
                {view === "graph"
                  ? <DnaExplorer graph={graph.data} filters={filters} onFilters={setFilters} canDrafts={training} selected={selected} onSelect={setSelected} focus={focus} overlay={inspector} />
                  : <><div className="h-full overflow-auto"><DnaList graph={graph.data} onSelect={setSelected} /></div>{inspector}</>}
              </Card>
            </>
          )}
        </TabsContent>

        <TabsContent value="pathways" className="mt-4">
          {training ? <TrainingView onReview={() => openReview()} onChanged={changed} refreshKey={refresh} onGenerate={generate} generating={act.busy} /> : <ManagerView refreshKey={refresh} onChanged={changed} />}
        </TabsContent>

        {training && (
          <TabsContent value="review" className="mt-4">
            <ReviewQueue focusRegulation={reviewReg} onChanged={changed} />
          </TabsContent>
        )}
      </Tabs>

      <WhyDialog target={why} onClose={() => setWhy(null)} />
      {training && <ImportDialog open={importOpen} onOpenChange={setImportOpen} onDone={changed} />}
      {training && <PublishDialog open={publishOpen} onOpenChange={setPublishOpen} onDone={changed} />}
    </div>
  );
}
