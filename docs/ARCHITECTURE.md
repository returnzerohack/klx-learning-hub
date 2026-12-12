# Architecture and acceptance-case map

## Principles

1. **Rules decide, AI explains.** Every status, rate, KPI and IFCAM change is computed by `backend/app/engine` (pure Python, no I/O except reading the supplied files). Agents only call tools that read those results.
2. **One World per state.** `engine/world.py` builds an immutable `World` (population after movements, resolved activity, obligations and statuses) for one combination of data, workflow state and parameters. The API caches it per database state version (a random token bumped on every mutation). Dashboards, exports, AI and IFCAM all read the same object, so their figures always agree (AT07, AT12, AT13).
3. **Scope is enforced on the server.** `security.learning_scope()` returns the person IDs a session may read. API routes and every AI tool apply it; the model can never widen it through arguments (AT15, AT12).
4. **Append-only history.** Recalculation never deletes audit events, approvals or notifications. The first load records a status snapshot without notifications; later transitions notify once (AT06, AT14).
5. **Reproducible baseline.** `cli init` → snapshot → tests run on isolated copies → `cli restore` / `cli verify` (FD 4.1, AT16).

## Components

| Layer | Modules |
|---|---|
| Sources | `engine/sources.py` locates the 20 datasets by pattern and keeps literal headers and row numbers |
| Population | `engine/population.py` (HR register, movements once per MovementID, active rule, primary BU, hierarchy), `engine/identity.py` (email-only resolution with aliases) |
| Rules | `engine/pifor.py`, `engine/activity.py` (provider normalization), `engine/compliance.py`, `engine/kpis.py`, `engine/paths.py`, `engine/access.py` |
| IFCAM | `engine/ifcam.py`: normalization of the previous directory, linking, updates, joiners, departures, quarantine, managers with PRM fallback, graph validation, Change Report with traces |
| Persistence | `db/models.py` (SQLite by default, PostgreSQL in Docker), `services/seed.py` (init, logical snapshots portable across both databases) |
| Workflows | `services/workflows.py` (assignments, enrolment, requests and approvals, certifications, catalogue, parameters, reminders), `services/notify.py`, `services/audit.py`, `services/imports.py` |
| API | `api/auth.py`, `api/people.py`, `api/workflow.py`, `api/admin.py`, `api/ai.py` |
| AI | `ai/agents.py` (LangGraph: guard → supervisor → parallel specialists → consolidate), `ai/tools.py`, `ai/guardrails.py` (injection detection, source-data neutralisation, grounding verifier), `ai/llm.py` (OpenRouter chat-completions tool loop by default, optional Anthropic, deterministic fallback) |
| UI | `frontend/src/app/(app)/*` pages, `components/charts.tsx` (status bar, BU bars, deadline rail), `components/PersonProfile.tsx` |

## Acceptance case → implementation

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

## Extending safely

- New rule → add a parameter to `EngineParams` (and `EDITABLE_PARAMS` if Training must edit it), use it in the engine, add a test.
- New AI capability → add a scope-bound method to `Toolbox`, register it in `Toolbox.registry()`, route an intent in `agents.INTENTS`, render a template. Never let the model compute a number.
- New page → reuse `useApi` / `useAction` and the `ui.tsx` components. Status colours only with `StatusPill` / `StatusIcon` (icon + label).
