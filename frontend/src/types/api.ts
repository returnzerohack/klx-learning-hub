export type Role = "Employee" | "Manager" | "Training" | "Finance";

export interface SessionUser {
  email: string;
  role: Role;
  person_id: string;
  name: string;
  /** Every role this person may switch to (from /api/auth/me). */
  roles?: Role[];
  /** One-click demo session (development only). */
  demo?: boolean;
  has_password?: boolean;
  expires_at?: string;
  session_id?: string;
}

export interface AuthConfig {
  demo_login: boolean;
  password_min: number;
  session_hours: number;
  idle_minutes: number;
}

export interface RoleChoice {
  role: Role;
  scope: string;
}

export type LoginResult =
  | { status: "choose_role"; name: string; roles: RoleChoice[] }
  | { user: SessionUser; expires_at: string; session_id: string; status?: undefined };

export interface AuthSessionInfo {
  id: string;
  role: Role;
  client: "web" | "api";
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  ip: string;
  user_agent: string;
  current: boolean;
}

export interface RateBlock {
  numerator: number;
  denominator: number;
  rate: number | null;
  display: string;
}

export type Status = "Compliant" | "At Risk" | "Non-Compliant" | "Unresolved" | "Not Applicable";
export type RiskTier = "Critical" | "High" | "Medium" | "Low";

export const STATUS_ORDER: Status[] = ["Compliant", "At Risk", "Non-Compliant", "Unresolved", "Not Applicable"];
export const RISK_ORDER: RiskTier[] = ["Critical", "High", "Medium", "Low"];

export interface Meta {
  reference_date: string;
  interval_start: string;
  interval_end: string;
  active_employees: number;
  llm: { enabled: boolean; provider?: string; model?: string };
  sources: { key: string; file: string | null; records: number; status: string }[];
}

export interface Rates {
  active_employees: number;
  obligation_rate: RateBlock;
  training_obligation_rate: RateBlock;
  certification_obligation_rate: RateBlock;
  employee_rate: RateBlock;
  employee_status: Record<string, number>;
  obligation_status: Record<string, number>;
  obligation_training_status: Record<string, number>;
}

export interface PersonBrief {
  person_id: string;
  name: string;
  email: string;
  code: string;
  category: string | null;
  primary_bu: string | null;
  bu: string;
  role: string | null;
  job_title: string | null;
  team: string | null;
  active: boolean;
  status: Status | null;
  counts: Record<string, number> | null;
  next_deadline: string | null;
  eligibility_diagnostic: string | null;
}

export interface Obligation {
  key: string;
  person_id: string;
  kind: "training" | "certification";
  course_id: string | null;
  cert_id: string | null;
  title: string;
  sources: string[];
  target_date: string | null;
  target_basis: string;
  duration_hours: number | null;
  window_days: number;
  compliance: "Compliant" | "At Risk" | "Non-Compliant";
  training_status: string | null;
  completion_date: string | null;
  evidence: { provider: string; source_file: string; source_row: number; completion_date: string }[];
  progress: number | null;
  late: boolean;
  at_risk_from: string | null;
}

export interface Snapshot {
  date: string;
  projection: boolean;
  obligation_rate: RateBlock;
  employee_rate: RateBlock;
  training_completion: RateBlock;
  obligation_status: Record<string, number>;
  employee_status: Record<string, number>;
}

export interface Coverage {
  provider: string;
  records: number;
  undated: number;
  first_activity: string | null;
  last_activity: string | null;
  note: string;
}

export interface Trend {
  reference_date: string;
  points: Snapshot[];
  current: Snapshot;
  previous: Snapshot;
  compare_days: number;
  method: { history: string; projection: string };
  completions: { months: { month: string; total: number; by_provider: Record<string, number> }[]; coverage: Coverage[]; note: string };
  scope: { role: Role; employees: number; company: boolean };
}

export interface Estimate {
  probability: number | null;
  completed_on_time: number;
  sample: number;
  days_left: number;
  label?: string;
}

export interface Projection {
  horizon_days: number;
  date: string;
  deterministic: Snapshot;
  obligations_reaching_deadline: number;
  expected_on_time_completions: number;
  estimate: { obligation_rate: number | null; display: string; method: string };
}

export interface HorizonBucket {
  week: number;
  start: string;
  end: string;
  Critical: number;
  High: number;
  Medium: number;
  Low: number;
}

export interface Forecast {
  reference_date: string;
  current: Snapshot;
  projections: Projection[];
  certifications: { expiring_within: Record<string, number>; expired: number };
  risk_tiers: Record<RiskTier, number>;
  high_priority: number;
  employees_with_high_priority: number;
  due_within: Record<string, number>;
  base_rates: Estimate[];
  horizon: HorizonBucket[];
  definitions: Record<RiskTier, string>;
  method: { history: string; projection: string; estimate: string };
  scope: { role: Role; employees: number; company: boolean };
}

export interface RiskRow {
  key: string;
  person_id: string;
  name: string;
  bu: string;
  team: string | null;
  job_title: string | null;
  manager_id: string | null;
  manager: string | null;
  title: string;
  course_id: string | null;
  kind: "training" | "certification";
  source_type: string;
  target_date: string;
  days_to_deadline: number;
  compliance: "Compliant" | "At Risk" | "Non-Compliant";
  training_status: string | null;
  progress: number | null;
  risk: RiskTier;
  on_time_estimate: Estimate | null;
  action: string;
  action_code: "renew" | "escalate" | "follow_up" | "remind" | "monitor";
}

export interface Page<T> {
  total: number;
  limit: number;
  offset: number;
  items: T[];
}

export interface PlanRecipient {
  person_id: string;
  name: string;
  bu: string;
  manager: string | null;
  manager_id: string | null;
  items: number;
  next_deadline: string;
}

export interface PlanAction {
  id: "remind_reports" | "notify_managers" | "notify_cert_holders";
  label: string;
  detail: string;
  effect: string;
  recipients: PlanRecipient[];
  recipient_count: number;
  manager_count?: number;
  recipients_truncated?: boolean;
}

export interface Plan {
  reference_date: string;
  horizon_days: number;
  findings: { tone: "warning" | "critical" | "info"; count: number; text: string }[];
  actions: PlanAction[];
  approval_note: string;
}

export interface Highlight {
  id: string;
  tone: "critical" | "warning" | "info" | "ok";
  text: string;
  evidence: string[];
  prompt: string;
  href: string;
}

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  status: string;
  agent?: string;
}

export interface TraceStep {
  id: string;
  label: string;
  status: "done" | "passed" | "flagged" | "fallback";
  detail: string;
  ms?: number;
  mode?: string;
  tools?: ToolCall[];
}

export interface ChatResponse {
  trace_id: string;
  answer: string;
  orchestrator: string;
  agents: string[];
  intents: string[];
  tools: ToolCall[];
  facts: Record<string, Record<string, Record<string, unknown>>>;
  mode: string;
  grounding: { agent: string; ok: boolean; unverified_numbers: string[]; checked_numbers: number }[];
  guardrails: { prompt_injection_detected: boolean; source_data_instructions_neutralised: string[]; scope: Role; llm: boolean };
  timings_ms: Record<string, number>;
  reference_date: string;
  generated_at: string;
  sources: { key: string; file: string | null; records: number | null }[];
  steps: TraceStep[];
  /** Actions the assistant prepared (assign, approve, remind…); each runs only when the user confirms it. */
  actions?: AssistantAction[];
  /** Set when the answer is about an attached CSV / Excel file. */
  attachment?: { name: string; rows: number; columns: number; provider_export: string | null };
  preview?: { headers: string[]; rows: string[][] };
}

export type AssistantActionKind = "assign" | "decide" | "remind" | "plan" | "enrol";

export interface AssistantAction {
  kind: AssistantActionKind;
  title: string;
  detail: string;
  params: Record<string, unknown>;
  tone: "default" | "danger";
  /** Params the user may change before confirming. */
  editable: ("type" | "target_date" | "comment" | "note")[];
}

export interface ActionResult {
  ok: boolean;
  message: string;
  href?: string;
}

export interface AgentInfo {
  key: string;
  name: string;
  available: boolean;
  limited?: boolean;
  description: string;
  intents: string[];
}

export interface AgentRoster {
  role: Role;
  agents: AgentInfo[];
  examples: string[];
  llm: boolean;
  orchestrator: string;
}

export interface Course {
  course_id: string;
  provider: string;
  provider_content_id: string | null;
  title: string;
  description: string;
  category: string;
  duration_hours: number | null;
  cost_eur: number;
  active: boolean;
  external_url: string;
  url_provenance?: string;
  source?: string;
}

export interface Notification {
  id: number;
  kind: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  created_at: string;
  read: boolean;
}
