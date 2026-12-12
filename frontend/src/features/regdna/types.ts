export type Layer = "regulation" | "obligation" | "role" | "competency" | "gap" | "resource";
export type ReviewStatus = "draft" | "validated" | "rejected" | "derived" | "coverage_gap";
export type GapState = "satisfied" | "verified_gap" | "missing_evidence";

export type DnaNode = {
  id: string;
  layer: Layer;
  label: string;
  sub?: string;
  status: ReviewStatus;
  confidence?: string;
  provenance?: string;
  people?: number;
  counts?: Record<GapState, number>;
  gap?: boolean;
  course_id?: string;
};

export interface Evidence { kind: string; ref: string | null; location: string | null }

export type DnaEdge = {
  id: string;
  source: string;
  target: string;
  rel: string;
  status: ReviewStatus;
  explanation: string;
  evidence: Evidence[];
  people?: number;
  learning?: boolean;
};

export interface Metrics {
  active_obligations: number;
  roles_impacted: number;
  competency_gaps: number;
  employees_requiring_training: number;
  employees_missing_evidence: number;
  employees_in_scope_affected: number;
  coverage_gaps: number;
  pathways_generated?: number;
  pending_review?: number;
  scope?: string;
}

export interface GraphResponse {
  layers: Layer[];
  nodes: DnaNode[];
  edges: DnaEdge[];
  metrics: Metrics;
  drafts_included: boolean;
  filters: {
    regulations: { id: string; label: string; status: ReviewStatus }[];
    roles: string[];
    competencies: { id: string; label: string }[];
    bus: string[];
  };
}

export interface Resource {
  course_id: string; title: string; provider: string; level: number; duration_hours: number | null; active: boolean;
  url: string | null; covers_requirement: boolean; mapping_status: string; confidence: string; rationale: string | null;
}

export interface PathwayStep { seq: number; kind: "course" | "assessment" | "validation"; course_id?: string; title: string; provider?: string; hours?: number | null; competency?: string; level?: number; why: string }

export interface Pathway {
  id: string; title: string; objective: string; regulation_id: string | null; competency_ids: string[]; steps: PathwayStep[];
  coverage_gaps: { competency_id: string; name: string }[]; effort_hours: number | null; priority: "High" | "Medium" | "Low";
  scope: { bu?: string | null; role?: string | null; priority_basis?: string }; status: string; created_by: string | null;
  created_at: string | null; published_path_id: string | null; manager_approvals: number;
  tracking?: { assigned: number; completed: number; in_progress: number };
}

export interface ReviewItem {
  entity: "regulation" | "obligation" | "mapping" | "competency" | "requirement" | "resource";
  id: string; title: string; regulation_id?: string | null; regulation?: string | null;
  detail: Record<string, unknown>; review_status: ReviewStatus; provenance: string; confidence: string; confidence_label: string;
  version: number; created_at: string | null; reviewed_by: string | null; review_comment: string | null;
}

export interface TraceStep { agent: string; key: string; action: string; mode: string; ms: number; [k: string]: unknown }

export const LEVELS: Record<number, string> = { 0: "No evidence", 1: "Awareness", 2: "Working knowledge", 3: "Proficient", 4: "Advanced" };

export const LAYER_LABEL: Record<Layer, string> = {
  regulation: "Regulations", obligation: "Obligations", role: "Roles", competency: "Competencies", gap: "Employee gaps", resource: "Learning resources",
};

export const STATE_META: Record<GapState, { label: string; tone: "crit" | "warn" | "ok"; text: string }> = {
  verified_gap: { label: "Verified gap", tone: "crit", text: "Evidence below the required level, or the linked mandatory training is overdue" },
  missing_evidence: { label: "Missing evidence", tone: "warn", text: "No evidence yet and nothing overdue. Not the same as no competency" },
  satisfied: { label: "Satisfied", tone: "ok", text: "Completed courses show the required level" },
};
