# KLX Learning Hub — Architecture

Training management, deterministic compliance, IFCAM directory automation, a role-aware AI assistant
and Regulatory DNA (regulation → role → competency → learning), for four roles: Employee, Manager,
Training and Finance.

Contents: [1 Principles](#1-principles) · [2 System context](#2-system-context) · [3 Deployment](#3-deployment)
· [4 Backend](#4-backend) · [5 Data pipeline and the World](#5-data-pipeline-and-the-world)
· [6 Persistence](#6-persistence) · [7 Security](#7-security) · [8 AI assistant](#8-ai-assistant)
· [9 Regulatory DNA](#9-regulatory-dna) · [10 Other channels](#10-other-channels) · [11 Frontend](#11-frontend)
· [12 Testing and CI](#12-testing-and-ci) · [13 Configuration](#13-configuration)
· [14 Acceptance case map](#14-acceptance-case-map) · [15 Extending safely](#15-extending-safely)
· [16 Known limits and risks](#16-known-limits-and-risks)

---

## 1. Principles

1. **Rules decide, AI explains.** Every status, rate, KPI, gap and IFCAM change is computed by deterministic
   Python (`backend/app/engine`, `backend/app/regdna/engine.py`). Models only choose tools, phrase answers and
   propose drafts; a grounding check rejects narratives with numbers absent from tool results.
2. **One World per state.** `engine/world.py` builds an immutable `World` (population after movements, resolved
   activity, obligations, statuses) for one combination of source files, workflow data and parameters. It is cached
   per database state version, a token bumped on every mutation, so dashboards, exports, AI, IFCAM and Regulatory DNA
   always show the same figures.
3. **Scope is enforced on the server.** `security.learning_scope()` returns the person IDs a session may read
   (Training: all; Manager: direct reports; Employee: self; Finance: none). Every route and every AI tool applies it;
   the model can never widen it through arguments.
4. **Humans approve.** The assistant prepares action cards that run only on Confirm. Regulatory DNA items stay
   drafts until a Training administrator validates them, and drafts never count in metrics or assignments.
5. **Append-only history.** Recalculation never deletes audit events, approvals, reviews or notifications.
6. **Reproducible baseline.** `cli init` → snapshot → tests on isolated copies → `cli restore` / `cli verify`.

---

## 2. System context

```mermaid
flowchart LR
  subgraph Users
    E[Employee]:::u
    M[Manager]:::u
    T[Training admin]:::u
    F[Finance]:::u
  end
  subgraph Clients
    WEB[Web app<br/>Next.js 16]
    EXT[Chrome extension<br/>side panel]
    WA[WhatsApp]
  end
  API[KLX API<br/>FastAPI]
  DB[(PostgreSQL 16)]
  DATA[/Participant datasets<br/>20 CSV + XLSX, read-only/]
  OUT[/outputs/<br/>exports, snapshots/]
  OR[OpenRouter<br/>chat + web search]
  AN[Anthropic<br/>optional]
  META[Meta WhatsApp<br/>Cloud API]

  E & M & T & F --> WEB & EXT & WA
  WEB -- "/api via Next proxy" --> API
  EXT -- "Bearer token" --> API
  WA --> META -- "signed webhook" --> API
  API --> DB
  API --> DATA
  API --> OUT
  API -. "optional" .-> OR
  API -. "optional" .-> AN
  API --> META
  classDef u fill:#e8f5f6,stroke:#008a98
```

The app works with no model key at all: every AI feature has a deterministic fallback, except Regulatory DNA web
research, which needs OpenRouter (document import still works without it).

---

## 3. Deployment

`docker-compose.yml` runs three containers on one host.

```mermaid
flowchart TB
  subgraph host[Docker host]
    FE["frontend :3000<br/>node:22-alpine, user node<br/>next start"]
    BE["backend 127.0.0.1:8000<br/>python:3.12-slim, uid 10001<br/>read-only rootfs, tmpfs /tmp"]
    PG["db 127.0.0.1:5432<br/>pgvector/pgvector:pg16<br/>volume pgdata"]
    FE -- "BACKEND_URL=http://backend:8000" --> BE
    BE -- "postgresql+psycopg" --> PG
  end
  Browser -- ":3000" --> FE
  DATA["KLX_DATA_HOST_DIR → /data (ro)"] --> BE
  OUTV["./outputs → /outputs"] --> BE
```

| Container | Image / build | Notes |
|---|---|---|
| `frontend` | `frontend/Dockerfile`: two-stage, `npm ci` + `next build`, runs as `node` | Only public port. Proxies `/api/*` to the backend (`next.config.mjs` rewrites, proxy timeout 240 s). Sets CSP and security headers on pages. |
| `backend` | `backend/Dockerfile`: `pip install -r requirements.txt`, runs as uid 10001 | `cli bootstrap` (initialize on first start only) then `cli serve` (uvicorn). Read-only root filesystem, `no-new-privileges`. Bound to localhost. |
| `db` | `pgvector/pgvector:pg16` | Bound to localhost; healthcheck gates the backend start. The pgvector extension is available but not used by the code today. |

Local development without Docker uses SQLite (`DATABASE_URL` default) and `python -m app.cli serve`.
Deployment details: [DEPLOYMENT.md](DEPLOYMENT.md).

---

## 4. Backend

FastAPI app in `backend/app` (about 12,000 lines of Python), layered so that only the engine knows business rules.

```mermaid
flowchart TB
  subgraph API["api/ (routers, ~116 routes)"]
    auth & people & workflow & admin & intelligence & ai & regdna & whatsapp
  end
  subgraph SVC["services/ (side effects)"]
    workflows & imports & ifcam_service & exports & forecast & notify & audit & accounts & seed & state & svcwa[whatsapp]
  end
  subgraph AIL["ai/"]
    agents & tools & guardrails & llm & actions & files
  end
  subgraph RD["regdna/"]
    rengine[engine] & extract & ragents[agents] & rservice[service]
  end
  subgraph ENG["engine/ (pure, deterministic)"]
    sources & population & identity & pifor & activity & compliance & kpis & paths & access & ifcam & world
  end
  DBL["db/ models, regdna_models, session, migrations"]
  SEC["security.py · hardening.py · settings.py"]

  API --> SVC & AIL & RD
  SVC --> ENG & DBL
  AIL --> ENG
  RD --> ENG & DBL & AIL
  API --> SEC
```

### 4.1 Modules

| Layer | Module | Responsibility |
|---|---|---|
| Entry | `main.py` | App, CORS, `SecurityHeaders`, routers, `create_all()` at startup, `/api/health`. Refuses to start an unsafe production config. |
| | `cli.py` | `init`, `bootstrap`, `restore`, `snapshot`, `verify`, `files-only`, `serve`, `setup-link`, `set-password`. |
| | `settings.py` | Environment and `.env` loading, data/output directories. |
| Engine | `sources.py` | Finds the 8 reference + 12 complementary datasets by filename pattern; keeps literal headers and row numbers for traceability. |
| | `population.py`, `identity.py` | HR register, movements applied once per MovementID, active rule, primary BU, hierarchy; email-only identity resolution with aliases. |
| | `pifor.py` | PIFOR target-group rules (category × BU × role → group → mandatory codes). |
| | `activity.py` | Normalizes LinkedIn, Pluralsight, IFCAM and supplementary activity into `ActivityRecord`s. |
| | `compliance.py` | Obligations and statuses: Compliant / At Risk / Non-Compliant (+ Unresolved, Not Applicable at employee level); certification chains. |
| | `kpis.py`, `paths.py`, `access.py` | Executive KPIs and request states, learning-path progress, platform access. |
| | `ifcam.py` | Directory reconciliation: linking, updates, joiners, departures, quarantine, manager fallback, Change Report with traces. |
| | `world.py`, `params.py`, `inputs.py` | The immutable `World` and the editable `EngineParams`. |
| Services | `workflows.py` | Assignments, enrolment, requests and approvals, certifications, catalogue, parameters, reminders. |
| | `imports.py` | Provider re-import and upload, diagnostics. |
| | `forecast.py` | Recomputed compliance history, projection, risk register, action plan. |
| | `ifcam_service.py`, `exports.py` | IFCAM runs and files; CSV/XLSX exports. |
| | `notify.py`, `audit.py` | Notifications (deduplicated by event key); append-only audit events. |
| | `accounts.py` | Password hashing, sessions (hashed tokens), setup links, revocation. |
| | `state.py` | `system_state` key-value store, state version (`bump`), World cache, ID sequences. |
| | `seed.py` | Initialization and logical snapshots portable between SQLite and PostgreSQL. |

### 4.2 API surface

| Router | Prefix / examples | Who |
|---|---|---|
| `auth` (17) | `/api/auth/login`, `/logout`, `/me`, `/config`, `/setup`, `/password`, sessions | All |
| `people` (14) | `/api/people`, `/api/people/{id}`, `/api/dashboard/{team,company}`, `/api/kpis` | Scoped |
| `workflow` (23) | `/api/assignments`, `/api/enrolments`, `/api/requests`, `/api/certifications`, `/api/catalogue`, `/api/paths` | Role-dependent |
| `admin` (16) | `/api/settings`, `/api/imports/*`, `/api/ifcam/*`, `/api/audit`, `/api/exports/*`, `/api/approvers` | Mostly Training |
| `intelligence` (10) | `/api/compliance/{trend,forecast,risks,plan}`, `/api/data/sources`, `/api/imports/preview`, `/api/recommendations/me` | Scoped |
| `ai` (7) | `/api/ai/chat`, `/actions/execute`, `/analyze-file`, `/insights`, `/catalogue-suggest`, `/agents`, `/status` | All, scoped |
| `regdna` (24) | `/api/regdna/*` (see §9) | Training, Manager |
| `whatsapp` (5) | `/api/whatsapp/{status,link-code,links,webhook}` | All; webhook is signed |

Interactive docs at `http://localhost:8000/docs` outside production.

### 4.3 Request lifecycle

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js (proxy)
  participant A as FastAPI
  participant S as security.current_user
  participant W as state.get_world
  participant E as engine / service
  participant D as Database
  B->>N: fetch /api/... (cookie klx_session, X-KLX-CSRF: 1)
  N->>A: rewrite to backend:8000
  A->>S: resolve token (hashed lookup in auth_sessions)
  S->>S: unsafe method via cookie? require CSRF header
  S->>W: World for current state version (cached)
  S->>S: re-check role against today's HR / approver data
  A->>E: route handler with UserSession + scope
  E->>D: read / write
  E->>D: audit_user(...) and notify(...) on mutations
  E->>W: state.bump() → next request rebuilds the World
  A-->>B: JSON (Cache-Control: no-store, CSP none)
```

---

## 5. Data pipeline and the World

```mermaid
flowchart LR
  subgraph files[Source files, read-only]
    HR[KLx360 HR] & MOV[Movements] & IFX[IFCAM extract] & LI[LinkedIn] & PS[Pluralsight] & SUP[Supplementary] & PL[PIFOR list] & MAP[PIFOR mapping] & CAT[Catalogue] & PREV[Previous directory] & OTH[Assignments, requests,<br/>approvals, certs, paths, access]
  end
  subgraph db[Workflow data in DB]
    WF[catalogue, assignments, requests, approvals,<br/>certifications, paths, imported activity]
    P[settings → EngineParams]
  end
  files --> SRC[sources.py]
  SRC --> POP[population + identity]
  SRC --> ACT[activity normalization]
  WF --> ACT
  POP --> PIF[pifor rules]
  PIF & ACT & WF & P --> CMP[compliance]
  CMP --> WORLD{{World<br/>immutable, cached per state version}}
  WORLD --> K[kpis] & PA[paths] & IF[ifcam reconcile] & EV[evidence] & AC[access]
  WORLD --> UI[Dashboards, exports,<br/>assistant, Regulatory DNA]
```

- Source files are never modified by the app; imports and workflow actions are stored in the database and merged
  when the World is built.
- `World` exposes lazy, cached views: `ifcam`, `request_states`, `evidence` (earliest completion per person and course),
  `kpis()`, `paths()`, `platform()`.
- Cache key: `(database URL, state version)`. Any mutation calls `state.bump()`; the next request rebuilds the World.
  A full rebuild takes several seconds on the real datasets, which is why the first request after a restart is slow.
- Key datasets: HR register (`KLx360_Employee*.xlsx`), IFCAM extract (`*Extract_IFCAM*.csv`, `;`-separated),
  PIFOR training list and course mapping (13 codes → courses C00001–C00013, synthetic PoC mapping).

---

## 6. Persistence

SQLAlchemy 2 models; `db/session.py create_all()` creates tables, then `db/migrations.py run_migrations()` applies
numbered migrations and records `system_state.schema_version`.

| Group | Tables |
|---|---|
| State | `settings`, `system_state`, `status_snapshot`, `movements_applied` |
| Activity and imports | `import_batches`, `learning_activity`, `import_diagnostics` |
| Workflows | `catalogue`, `assignments`, `training_requests`, `approvals`, `approver_identities`, `certifications`, `platform_access`, `pifor_mapping` |
| Learning paths | `learning_paths`, `learning_path_modules`, `learning_path_assignments` |
| IFCAM | `ifcam_runs`, `ifcam_changes` |
| Communication and audit | `notifications`, `audit_events` |
| Accounts | `user_accounts`, `auth_sessions` (hashed tokens), `password_setup_tokens` |
| WhatsApp | `whatsapp_links`, `whatsapp_link_codes`, `whatsapp_messages_seen` |
| Regulatory DNA (migration 1) | `regulations`, `regulatory_documents`, `regulatory_obligations`, `obligation_role_mappings`, `competencies`, `role_competency_requirements`, `learning_resource_competencies`, `recommended_learning_pathways`, `regulatory_versions`, `regulatory_impact_assessments`, `competency_gap_assessments`, `regulatory_mapping_reviews` |

Employees, roles and courses are not copied into Regulatory DNA tables: they are referenced by ID and resolved
from the World.

---

## 7. Security

| Concern | Implementation |
|---|---|
| Authentication | Password accounts (`accounts.py`, hashed) with setup links; sessions are random tokens stored hashed in `auth_sessions`. Web app: httpOnly cookie `klx_session`. Extension and scripts: `Authorization: Bearer`. One-click demo sign-in only when `KLX_DEMO_LOGIN` is on (never in production). |
| Revalidation | Every request re-derives the role from current HR and approver data; leaving the company or losing direct reports ends the session. |
| Authorization | `security.require(*roles)` per route; `learning_scope()` for data; `assert_can_view()` for single people. AI tools are bound to the scope server-side. |
| CSRF | Cookie-authenticated unsafe requests must carry `X-KLX-CSRF: 1`; CORS refuses cross-site preflights. |
| Headers | Backend: `nosniff`, `DENY`, referrer and permissions policy, `no-store` and `default-src 'none'` CSP on `/api`, HSTS in production. Frontend: page CSP (`script-src 'self' 'unsafe-inline'`), same headers. |
| Abuse | In-memory rate limiter (login, AI); upload size cap; workbook decompression check (`check_workbook`); allowed extensions. |
| AI safety | Injection detection on questions, files and web pages; tool results sanitized before reaching the model; grounding verifier; source text wrapped as data. |
| Production guard | `production_problems()` refuses weak `KLX_SECRET_KEY`, demo login, or `*` CORS. |
| Page gate | `frontend/src/proxy.ts` redirects to `/login` when the session cookie is absent (the API still validates it). |
| Audit | `audit_user()` on every mutation, including AI-confirmed actions, Regulatory DNA reviews, research and exports. |

---

## 8. AI assistant

```mermaid
flowchart LR
  Q[Question] --> G[guard<br/>injection check]
  G --> SUP[supervisor<br/>intent classification]
  SUP -->|fan-out| C[Compliance<br/>Intelligence]
  SUP --> R[Learning<br/>Recommendation]
  SUP --> I[IFCAM<br/>Reconciliation]
  SUP --> X[Executive<br/>Insights]
  C & R & I & X --> CON[consolidate]
  CON --> ANS[Answer + sources + action cards]
  C & R & I & X -. "scope-bound" .-> TB[(Toolbox<br/>my_compliance, team_compliance,<br/>company_compliance, overdue_training,<br/>risk_forecast, kpis, ifcam_changes,<br/>catalogue_search, suggest_for_person…)]
```

- `ai/agents.py`: LangGraph graph (guard → supervisor → parallel specialists → consolidate). With a model, each
  specialist runs a tool loop and writes the narrative; `verify_grounding` rejects numbers not present in tool results
  and falls back to the deterministic template. Without a model, templates answer directly.
- `ai/llm.py`: provider adapter. Default OpenRouter (OpenAI-compatible chat completions, tool calls, optional
  `web` plugin for research); Anthropic optional; `none` disables models.
- `ai/actions.py`: assign, approve/reject, remind, approve plan actions, enrol. `propose` builds cards; `execute`
  runs the same service functions as the screens on Confirm.
- `ai/files.py`: deterministic profile of an attached CSV/XLSX, matched against hub data in scope; only the profile
  reaches the model.

---

## 9. Regulatory DNA

Links regulations to obligations, PIFOR target groups (roles), competencies, observed employee gaps and catalogue
courses. Plan and usage: [REGULATORY_DNA_PLAN.md](REGULATORY_DNA_PLAN.md).

```mermaid
flowchart LR
  REG[Regulation] -- HAS_OBLIGATION --> OBL[Obligation<br/>exact quote + source]
  OBL -- APPLIES_TO_ROLE<br/>via PIFOR code --> ROLE[PIFOR target group]
  ROLE -- REQUIRES_COMPETENCY<br/>level 1–4 --> COMP[Competency]
  COMP -- OBSERVED_GAP --> GAP[Employee gaps<br/>verified · missing evidence · satisfied]
  GAP -- DEVELOPS_COMPETENCY --> RES[Catalogue course]
  COMP -. COVERAGE_GAP .-> COV[No course at level]
```

**Ingestion (agents, `regdna/agents.py`)** — a second LangGraph chain behind a Supervisor:

```mermaid
flowchart LR
  IN[PIFOR code → web research<br/>or uploaded document] --> RI[Regulatory Intelligence<br/>regulation + quoted obligations]
  RI --> OI[Organizational Impact<br/>obligation → PIFOR codes → roles]
  OI --> CI[Competency Intelligence<br/>required competencies, levels]
  CI --> LP[Learning Pathway<br/>real catalogue courses only]
  LP --> RV[Regulatory Validation<br/>verbatim quote check, flags,<br/>drops unknown codes and courses]
  RV --> DRAFT[(Drafts in DB)]
  DRAFT --> HUMAN{Training review queue}
  HUMAN -->|validated| LIVE[Counts in metrics, graph, pathways]
  HUMAN -->|rejected| X[Kept for audit]
```

- **Extraction** (`regdna/extract.py`): PDF (pypdf), DOCX, TXT, structured JSON/CSV; sections with locations;
  candidate obligations are normative sentences quoted exactly. Any quote not found in the source is marked
  unsupported and auto-rejected with a reason.
- **Gap engine** (`regdna/engine.py`, deterministic): for each person in a role that an obligation applies to and each
  required competency: *satisfied* if completed linked courses reach the level; *verified gap* if evidence is below
  the level or the linked mandatory training is officially Non-Compliant; otherwise *missing evidence* (absence of
  evidence is not treated as absence of competency).
- **Workflow** (`regdna/service.py`): review (validate / reject / edit / back to draft, comments required for
  unverified or unsupported items), versions with impact snapshots and a manager-scoped diff, pathway generation from
  validated items only, Training publishes (creates learning path `RDNA-NNN`), Manager approves for the team
  (assigned only to members with an open gap), reassessment requests notify Training.
- **API** (`api/regdna.py`): `summary`, `graph`, `node/{id}`, `gaps`, `why/{person}/{competency}`, `pifor-codes`,
  `research`, `documents`, `reviews`, `reviews/bulk`, `regulations`, `versions`, `versions/diff`,
  `pathways/{generate,publish,reject,approve}`, `reassessment`, `coverage`, `training`, `team`, `export.csv`.
  Managers never see drafts or people outside their direct reports.

---

## 10. Other channels

| Channel | How it works |
|---|---|
| WhatsApp (`services/whatsapp.py`, `api/whatsapp.py`) | People link a number from Settings with a one-time `LINK 123456` code. Messages reach the same assistant with the role and scope of the session that created the code. Actions are numbered and run only on `confirm N`. Webhook signature (`X-Hub-Signature-256`) is checked on every call; message IDs are deduplicated. See [WHATSAPP.md](WHATSAPP.md). |
| Chrome extension (`extension/`, MV3) | Side panel companion (`sidepanel.*`), background service worker, floating launcher, options page for the hub URL and sign-in. Calls the API with a Bearer token; same assistant, action cards and file analysis. Shortcut Alt+Shift+K. |

---

## 11. Frontend

Next.js 16 (App Router), React 19, Tailwind CSS 4, Radix UI primitives, `motion`, Recharts, `@xyflow/react`
(Regulatory DNA graph), `sonner` toasts, `lucide-react` icons. About 11,000 lines of TypeScript.

```text
frontend/src/
├── app/
│   ├── login/, setup-password/          public pages
│   └── (app)/                           signed-in pages, wrapped by AppShell
│       ├── dashboard/  overview/  my-learning/  catalogue/  paths/  requests/
│       ├── compliance/  assignments/  certifications/  people/[id]/
│       ├── assistant/  copilot/  insights/  regulatory-dna/  ifcam/
│       └── data-sources/  imports/  access/  audit/  notifications/  settings/
├── layouts/      AppShell (sidebar, header, notification polling + chime), Sidebar, Header,
│                 CommandPalette, PageHeader, nav.ts (role-filtered navigation)
├── features/     assistant/, mascot/ (Companion mode), ui-mode/, dashboard/, compliance/,
│                 people/, assignments/, regdna/, whatsapp/, auth/
├── components/   ui/ (button, card, dialog, sheet, select, menu, misc…), data/ (data-table,
│                 metric, states, status), charts/, Markdown
├── hooks/        use-api.ts (useApi, useAction, useDebounced)
├── services/     http.ts (api(), upload(), download(); CSRF header; 401 → login)
├── lib/          format, utils, sound (Web Audio chime)
└── proxy.ts      page gate: no session cookie → /login
```

- **Data access:** all calls go through `services/http.ts` to same-origin `/api/*`; Next rewrites them to the
  backend, so the browser never needs CORS.
- **Shell:** `AppShell` provides the signed-in user (`useShell()`), role-filtered navigation, a collapsible sidebar
  (collapsed by default after sign-in), notification polling every 20 s with a chime on new alerts, and two UI modes
  (`ui-mode`): **Companion** (mascot, chat-first, default after sign-in) and **Classic**.
- **Design system:** one set of tokens in `app/globals.css` (navy/teal palette, status colours ok/warn/crit/info/unres)
  and the shared `components/ui` + `components/data` primitives. Status is always icon + label, not colour alone.
- **Regulatory DNA UI** (`features/regdna`): six-column layered graph with a custom barycentre layout, chain
  highlighting, Impact Inspector overlay, Why dialog, review queue, import and publish dialogs, Training and Manager
  views. Motion is disabled under `prefers-reduced-motion`; a table view is available.

---

## 12. Testing and CI

| Suite | What it covers |
|---|---|
| `tests/test_acceptance.py` | AT01–AT17 acceptance cases on isolated copies of the initialized baseline; writes `docs/TEST_EXECUTION_REPORT.md` and `.json` (override with `KLX_TEST_REPORT_DIR`). |
| `tests/test_intelligence.py`, `test_assistant_actions.py`, `test_whatsapp.py` | Forecast and risk, assistant action cards, WhatsApp flows. |
| `tests/test_regdna.py` | Extraction, quote verification, AI evaluation with a stubbed model (groundedness, unsupported obligations, invented courses, wrong role mappings, injection), gap maths, graph integrity, RBAC and manager isolation, approval states, versions and diff. |

Tests run on SQLite with `LLM_PROVIDER=none` by default and never call the network. 50 cases pass (2026-12-12).
`ci/github-actions-ci.yml` defines three jobs: backend (compile check + pytest), frontend (`npm run typecheck` + `next build`) and Docker image builds (copy it to
`.github/workflows/` to enable).

---

## 13. Configuration

| Variable | Default | Purpose |
|---|---|---|
| `KLX_DATA_HOST_DIR` | team folder path | Host folder mounted read-only at `/data` (set to `./data` in the root `.env`). |
| `DATABASE_URL` | SQLite file (local), PostgreSQL (Docker) | Database. |
| `KLX_ENV` | `development` | `production` enables secure cookies, HSTS, hides API docs, enforces startup checks. |
| `KLX_SECRET_KEY` | `change-me` | Must be ≥ 32 random characters in production. |
| `KLX_DEMO_LOGIN` | off in production | One-click role sign-in for demos and tests. |
| `KLX_PUBLIC_URL`, `KLX_CORS_ORIGINS` | localhost:3000 | Links in messages; allowed origins. |
| `LLM_PROVIDER` | `auto` | `openrouter`, `anthropic` or `none`. |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_PROVIDER_ONLY`, `OPENROUTER_REASONING_EFFORT`, `OPENROUTER_MAX_TOKENS` | model `meta/muse-ember-1.1:free`, provider `meta` | Model access. Keys belong in `backend/.env` or the root `.env`, never in tracked files. |
| `ANTHROPIC_API_KEY` | empty | Optional provider. |
| WhatsApp variables | see [WHATSAPP.md](WHATSAPP.md) | Meta app secret, token, phone number ID, verify token. |
| `BACKEND_URL` (frontend) | `http://127.0.0.1:8000` | Target of the `/api` rewrite. |

---

## 14. Acceptance case map

| Case | Main endpoints | Engine / service |
|---|---|---|
| AT01 Training management | `POST /api/assignments/bulk`, `POST /api/assignments`, `POST /api/recommendations/accept`, `POST /api/enrolments` | `workflows.bulk_assign/manager_assign/accept_recommendations/self_enrol` |
| AT02 Provider integration | `POST /api/imports/reimport`, `POST /api/imports/upload`, `GET /api/imports/diagnostics` | `services/imports.py`, `engine/activity.py`, `world.resolve_activities` |
| AT03 IFCAM | `POST /api/ifcam/sync`, `GET /api/ifcam/runs/{id}/files/*`, `GET /api/ifcam/trace` | `engine/ifcam.py`, `services/ifcam_service.py` |
| AT04 Compliance | `GET /api/people/{id}`, `GET /api/dashboard/company` | `engine/compliance.py` |
| AT05 Parameters | `GET/PUT /api/settings`, `POST /api/settings/restore-defaults` | `engine/params.py`, `workflows.update_params` |
| AT06 Notifications | `GET /api/notifications`, `POST /api/reminders` | `services/notify.py` |
| AT07 Dashboards | `GET /api/dashboard/team`, `GET /api/dashboard/company`, `GET /api/people/{id}` | `api/people.py` |
| AT08 Certifications | `POST /api/certifications`, `POST /api/certifications/{id}/validate` | `workflows.register/validate_certification`, `compliance._cert_chains` |
| AT09 Budget approval | `POST /api/requests`, `POST /api/requests/{id}/decision`, `PUT /api/approvers` | `kpis.derive_request_states`, `workflows.decide_request` |
| AT10 Catalogue | `GET/POST/PATCH /api/catalogue`, `.../deactivate`, `GET /api/ai/catalogue-suggest` | `workflows.create/update_course`, `ai/tools.catalogue_search` |
| AT11 Platform access | `GET /api/platform-access` | `engine/access.py` |
| AT12 AI assistant | `POST /api/ai/chat` | `ai/agents.py`, `ai/tools.py`, `ai/guardrails.py` |
| AT13 Executive KPIs | `GET /api/kpis`, `GET /api/ai/insights` | `engine/kpis.py`, `agents.executive_insights` |
| AT14 Audit and exports | `GET /api/audit`, `GET /api/exports/{kind}.csv`, `GET /api/kpis/trace` | `services/audit.py`, `services/exports.py` |
| AT15 Roles and access | all routes | `security.py` |
| AT16 Deliverables | `cli init/verify/restore` | `services/seed.py`, `services/exports.py` |
| AT17 Learning paths | `GET /api/paths/progress`, `POST /api/paths` | `engine/paths.py` |

---

## 15. Extending safely

- **New rule:** add a parameter to `EngineParams` (and `EDITABLE_PARAMS` if Training must edit it), use it in the
  engine, add a test.
- **New AI capability:** add a scope-bound method to `Toolbox`, register it in `Toolbox.registry()`, route an intent in
  `agents.INTENTS`, render a template. Never let the model compute a number.
- **New table:** add the model, then a numbered entry in `db/migrations.py` (and its tables to `MIGRATED_TABLES`) so
  existing databases are upgraded in place.
- **New page:** add the route under `app/(app)/`, the entry in `layouts/nav.ts` with its roles, reuse `useApi` /
  `useAction`, `PageHeader` and the `components/ui` + `components/data` primitives. Enforce the role on the API too.
- **New mutation:** call `audit_user()`, `notify()` where someone must act, and `state.bump()` when the World changes.

---

## 16. Known limits and risks

- **Single process state:** the World cache and rate limiter live in memory, so the backend runs as one process.
  Scaling out would need a shared cache (or rebuilds per instance) and a shared rate limiter.
- **World rebuild cost:** several seconds after each mutation or restart on the full datasets.
- **pgvector unused:** catalogue search is token-based; embeddings would need the extension enabled and a migration.
- **Regulatory DNA research quality:** web results vary (several trainings were attributed to the same ACPR article);
  everything stays a draft until reviewed. Each research call is billed by OpenRouter.
- **Secrets:** model keys must come from `.env` files. A literal key in `docker-compose.yml` is a leak once committed.
