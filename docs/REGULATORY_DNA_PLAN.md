# Regulatory DNA — integration plan

Status: **proposal, awaiting approval**. Nothing below is implemented yet.

From regulation to employee impact:
`Regulation → Obligation → Role → Competency → Employee gap → Learning pathway → Readiness`

---

## 1. What exists today, and how Regulatory DNA uses it

| Area | Existing | How Regulatory DNA uses it |
|---|---|---|
| Frontend | Next.js 16, React 19, Tailwind 4, Radix UI, `motion`, Recharts, own `components/ui` + `components/data` | Same design system, no new styles. Adds **@xyflow/react** for the graph |
| Backend | FastAPI, SQLAlchemy 2 (Postgres in Docker), tables created with `create_all` | New tables, plus a small versioned migration runner (section 4) |
| Calculation model | Immutable `World`: population, PIFOR engine, workflow, `ComplianceResult` (obligations per person, evidence, statuses) | **Reused as is.** Regulatory DNA reads `World` and never recalculates official compliance |
| Roles | PIFOR rules map *category + BU + role regex* to a **target group** (9 groups, e.g. "CS - Risk (HeadOf)") that lists PIFOR codes | Target groups are the **Organizational Role** layer; `pifor.compute()` gives each employee's role |
| Obligations | 13 PIFOR codes; `PIFOR_Course_Mapping` links each code to a catalogue course; per-person obligations with deadlines and evidence | A regulatory obligation is **covered by** one or more PIFOR codes. That link is how regulations reach real people |
| Catalogue | 376 courses (IFCAM, LinkedIn, Pluralsight), learning paths, assignments | Learning resources and pathways. Only real course IDs can be recommended |
| RBAC | Session roles; `learning_scope()`: Training sees everyone, a Manager sees direct reports only | Every endpoint uses `require()` and `learning_scope()` |
| AI | LangGraph Supervisor + 4 specialists, typed `Toolbox`, injection detection, grounding verifier, OpenRouter (key set) or Anthropic | A second LangGraph workflow with 5 specialists that reuses `llm.py` and `guardrails.py` |
| Audit | `audit_user()` writes `AuditEvent` | Every review, publish, approval and assignment is audited |

### Data that does not exist, and where it will come from

- **Regulations** and **competencies** are not in the supplied data. They come from three sources. Each item records its source and confidence and starts as **Draft**:
  1. **Web research**, using the existing OpenRouter key with its `web` plugin. Only course titles and PIFOR codes are sent, never employee data. Results come back with source URLs.
  2. **Document ingestion**: upload of a PDF, DOCX, TXT or structured JSON/CSV file.
  3. **Manual entry** by a Training administrator.
- **Competency evidence**: no assessments exist. Evidence comes from completed courses that a *validated* mapping says develop a competency, and from validated certifications. Because there are no assessments, the app shows **"Missing assessment evidence"** as its own state instead of pretending to know someone's level.

## 2. Ground rules (from the brief, made concrete)

1. **Deterministic services compute every number**: who has which role, employee scope, completions, competency levels, gaps, and official compliance status. Language models only read documents, match meanings, explain and rank recommendations.
2. **Draft vs. validated.** Draft (AI-made or unreviewed) mappings appear in the Explorer with dashed lines and a "Draft — not validated" label. **Only validated mappings count in the headline metrics, manager views and pathways.** A separate counter shows how many drafts are waiting.
3. **Every obligation must quote its source exactly.** The validator checks that each quoted passage appears word for word in the source document or web page. If it doesn't, the obligation is rejected as *unsupported*.
4. **Course recommendations must use real catalogue IDs.** Any ID not in the catalogue is dropped. If no course covers a competency, that is reported as a **coverage gap**.
5. **No numeric confidence scores.** Confidence is shown as categories: *Stated in source*, *Inferred*, *Unsupported*.
6. **Nothing becomes mandatory from an unreviewed AI interpretation.** Publishing a mapping needs a Training administrator. Pathways go out as **recommendations**. Mandatory assignments still go through the existing assignment flow, done by a person.

## 3. Knowledge graph (PostgreSQL, no Neo4j)

Entities and how they relate:

```
Regulation ─HAS_OBLIGATION→ RegulatoryObligation ─COVERED_BY→ PIFOR code ─(PIFOR list)→ OrganizationalRole (target group)
RegulatoryObligation ─REQUIRES_COMPETENCY(level)→ Competency        (a role requires every competency of the obligations that apply to it)
Employee ─HAS_ROLE→ OrganizationalRole                              (deterministic, pifor.compute)
Employee ─HAS_COMPETENCY_EVIDENCE→ Evidence                         (completions × DEVELOPS_COMPETENCY level, validated certifications)
LearningResource ─DEVELOPS_COMPETENCY(level)→ Competency            (seeded from PIFOR_Course_Mapping, extended by the Learning Pathway agent)
LearningPathway ─CONTAINS_RESOURCE→ LearningResource
```

Each mapping stores **who or what made it** (seed, web, document, manual, agent), **confidence** (stated / inferred), **version** and **review status** (draft / validated / rejected), with reviewer and date.

Competency scale (shown in the UI): 0 no evidence, 1 awareness, 2 working knowledge, 3 proficient, 4 advanced.

Each employee's result for a required competency is exactly one of:
- **Requirement satisfied**: evidence level is at or above the required level.
- **Verified gap**: there is evidence below the required level, *or* the linked mandatory training is officially Non-Compliant.
- **Missing assessment evidence**: no evidence and nothing overdue.

## 4. Database extensions

New tables only; existing tables are never changed. Names follow the brief:

| Table | Holds |
|---|---|
| `regulations` | id, code, title, authority, jurisdiction, effective_date, source (URL or document), version, review_status, provenance |
| `regulatory_versions` | Published versions of the regulatory mapping (number, published by, date, notes) |
| `regulatory_documents` | Uploaded file metadata, SHA-256, extracted text, detected sections (for citations) |
| `regulatory_obligations` | regulation, article or section reference, description, applicability, required controls, **exact quote and source location**, confidence, review_status |
| `obligation_role_mappings` | obligation ↔ PIFOR code (roles follow from the PIFOR list), with review fields |
| `competencies` | name, description, review fields |
| `role_competency_requirements` | obligation → competency with required level and rationale (roles inherit these) |
| `learning_resource_competencies` | course → competency with level developed and rationale |
| `employee_competency_evidence` | Calculated on demand from `World`. Kept only as a view model, never as stored truth that can go stale |
| `competency_gap_assessments` | Saved results per version (used for "What changed") |
| `recommended_learning_pathways` | title, objective, target competencies, ordered steps (course ID plus reason), effort, priority, status (proposed / approved / published), scope |
| `regulatory_impact_assessments` | Impact snapshot per published version: obligations, roles, competencies and per-team counts, for the version comparison |
| `regulatory_mapping_reviews` | Review queue and decision history (who, when, decision, comment) |

**Migrations:** the project uses `create_all` and has no Alembic. Instead of adding Alembic, I'll add a small migration runner (`db/migrations.py`). It applies numbered, additive-only steps once, records the schema version in `system_state`, and never drops or changes existing data.

## 5. Agents (second LangGraph workflow, coordinated by a Supervisor)

`supervisor` routes by task (*ingest*, *research*, *analyze impact*, *generate pathways*, *validate*) to five specialists. Each specialist can only call its own typed tools, and every output goes through a pydantic schema and then the validator.

| Specialist | Uses AI for | Deterministic tools |
|---|---|---|
| Regulatory Intelligence | Reading documents and web pages; proposing obligations with quotes | Section splitter, verbatim quote locator, "shall/must/doit" sentence finder (also the fallback without a model) |
| Organizational Impact | Proposing obligation → PIFOR code links, with an explanation | PIFOR target groups, role membership, affected employees in scope |
| Competency Intelligence | Turning obligations into competencies and required levels | Evidence levels, gap classification |
| Learning Pathway | Ranking and ordering courses and explaining relevance | Catalogue search over IFCAM, LinkedIn and Pluralsight; real IDs only; coverage-gap detection |
| Regulatory Validation | Flagging ambiguous wording | Quote verification, citation completeness, ID checks, consistency checks, sending items to human review |

Untrusted text (documents, web pages) goes through the existing `detect_injection` and `sanitize_payload`, and is always passed to the model as data, never as instructions.

## 6. API (new router `/api/regdna`, role checks on every endpoint)

| Endpoint | Roles |
|---|---|
| `GET /summary` (the five headline metrics) | Training, Manager (scoped) |
| `GET /graph?bu&regulation&role&competency&status` (nodes and edges with evidence) | Training, Manager (scoped) |
| `GET /node/{type}/{id}` (Impact Inspector data) | Training, Manager (scoped) |
| `GET /gaps?…`, `GET /why/{person_id}/{competency_id}` (explanation chain) | Training, Manager (scoped) |
| `POST /research` (web), `POST /documents` (upload and extract) | Training |
| `GET /reviews`, `POST /reviews/{kind}/{id}` (validate, reject or edit) | Training |
| `POST /versions` (publish and snapshot), `GET /versions/diff?from&to` | Training publishes; Manager reads the diff for their team |
| `POST /pathways/generate`, `POST /pathways/{id}/approve`, `POST /pathways/{id}/publish` | Training generates and publishes; a Manager approves for their team (creates **recommendation** assignments) |
| `POST /reassessment` (manager asks Training to re-check) | Manager |
| `GET /coverage` (competencies with no course, plus catalogue suggestions) | Training |
| `GET /export.csv` (impact report) | Training, Manager (scoped) |

## 7. Page structure (`/regulatory-dna`, under Intelligence)

Navigation: **Intelligence → AI assistant · Executive insights · Regulatory DNA** (Training and Manager). The existing labels stay as they are.

```
Regulatory DNA                         [Explore regulations] [Analyze impact] [Generate pathways] [Import regulation]
Translate regulatory obligations into organizational capabilities and personalized learning pathways.
┌ Active obligations ┬ Roles impacted ┬ Competency gaps ┬ Employees needing training ┬ Pathways generated ┐  (validated data only; "+ N drafts")
Tabs:  Explorer | Regulatory Learning Intelligence (Training) / My Team Regulatory Readiness (Manager) | Review queue (Training) | Sources (Training)

Explorer:
┌ filters: BU · regulation · role · competency · draft/validated · search ┐
│  Regulations → Obligations → Roles → Competencies → Gaps → Resources   │  [Impact Inspector slides in on the right]
│  (six columns; pan, zoom, fit view, minimap; gap nodes are grouped    │
│   per competency, e.g. "GDPR awareness: 312 employees")               │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Layout:** six fixed columns, ordered within each column to reduce crossing lines. The graph is strictly left to right, so a full ELK or Dagre layout engine would add weight without changing the result. I'll add one only if the custom layout falls short.
- **Interactions:** click to inspect, expand or collapse a node's links, highlight the connected chain, the four filters, search, fit to view, and a relationship explanation on hover or click of an edge.
- **Animations** (all switched off when the user's system asks for reduced motion): the selected chain is highlighted and everything else dims; the chain reveals left to right; a short amber pulse (2 cycles) on gap nodes; an edge draws from a gap to its course; the inspector slides in with `motion`.
- **Impact Inspector:** regulation details, obligations with quotes, organizational impact, learning impact, actions (Explore impact, Review mapping, Generate learning path, Export impact report). Uncertainty is labelled clearly: *"Inferred interpretation — not legally validated"*.
- **Accessibility:** all nodes can be reached with the keyboard, and a "List view" table shows the same chain for screen readers.

Components (in `features/regdna/`): `RegDnaPage`, `DnaExplorer`, `DnaNode`, `DnaEdge`, `layout.ts`, `ImpactInspector`, `WhyChain`, `ReviewQueue`, `IngestDialog`, `TrainingView`, `ManagerReadiness`, `VersionDiff`, `PathwayCard`. They reuse `Card`, `Badge`, `Tabs`, `Sheet`, `DataTable`, `Metric`, `StatusBadge` and `MethodNote`.

## 8. Delivery phases

1. **Done:** inspection and this plan.
2. Data model, migrations, seed (PIFOR obligations, roles, course links), deterministic engine (roles, evidence, gaps, impact).
3. Ingestion: TXT, DOCX (already possible), PDF (**adds `pypdf`**, the only new backend dependency), JSON/CSV. Plus web research, review workflow, publishing and versions.
4. Agent workflow (5 specialists, Supervisor, validator).
5. API with RBAC and audit.
6. Page, metrics, DNA Explorer, Inspector, Why chain.
7. Training view (coverage analysis), Manager view (readiness, "What changed", approvals, reassessment).
8. Tests (pytest: extraction structure, citation preservation, role applicability, gap maths, missing evidence, catalogue matching, RBAC, manager isolation, graph integrity, approval states; AI evaluation cases for groundedness, unsupported obligations, wrong role mapping, relevance and injection, using a stubbed model). Then type-check, production build, a browser check as Training and as Manager, and a keyboard and accessibility pass. The project has no linter set up, so I won't add one.

## 9. Known limits

- Regulation and competency content depends on web research or uploaded documents, and must be validated in the app before it affects any figure.
- The configured model is `meta/muse-ember-1.1:free`. If it returns poor JSON, items are dropped and logged, never guessed. The deterministic extractor still produces quoted candidate obligations.
- Web research charges the OpenRouter account a small amount per search, so the account needs credits.

## 10. Status (implemented 2026-12-12)

All phases are built. Where things live:

| Area | Files |
|---|---|
| Tables and migration 1 | `backend/app/db/regdna_models.py`, `backend/app/db/migrations.py` |
| Deterministic engine (gaps, metrics, graph) | `backend/app/regdna/engine.py` |
| Document parsing and quote checks | `backend/app/regdna/extract.py` |
| Agents (LangGraph, 5 specialists + Supervisor) | `backend/app/regdna/agents.py` |
| Review, versions, diff, pathways, views | `backend/app/regdna/service.py` |
| API | `backend/app/api/regdna.py` |
| Page | `frontend/src/app/(app)/regulatory-dna/page.tsx`, `frontend/src/features/regdna/*` |
| Tests | `backend/tests/test_regdna.py` (15 cases, model stubbed) |

How to use it:

1. Training: **Import regulation** → *Research the web* (one call per PIFOR training, about 30 s, billed by OpenRouter)
   or *Upload a document* (PDF, DOCX, TXT, or structured JSON/CSV).
2. Training: **Review queue** — validate or reject each regulation, obligation, role mapping, competency, requirement
   and course link. Nothing counts until validated. An unverified quote needs a comment to be validated.
3. **DNA Explorer** — select a node to trace its chain and open the Impact Inspector; select a link to see why it
   exists; *Why?* next to an employee shows the full explanation chain. *List* is the accessible table view.
4. Training: **Generate pathway** (Learning intelligence tab, or the Inspector on a validated regulation) →
   *Approve and publish* creates a learning path `RDNA-NNN`. **Publish version** snapshots the validated mapping.
5. Manager: **My team readiness** — approve a published pathway for the team (assigned only to people with an open gap),
   compare versions (*What changed for my team?*), request a reassessment.

Notes:

- `next.config.mjs` raises the `/api` proxy timeout to 240 s because web research takes longer than the 30 s default.
- Web research quality varies: several trainings (ethics, conflicts of interest, sanctions) were attributed to the
  ACPR internal-control arrêté (art. 270-3), which is plausible for some and wrong for others. This is exactly what
  the review queue is for.
- Running the tests: the backend image has pytest; mount the project and run `python -m pytest tests` from
  `backend/` with `KLX_TEST_REPORT_DIR` pointing outside the repository.
