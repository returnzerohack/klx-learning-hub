# KLX Learning Hub: UI design brief v2

This is the team's original UI prompt, revised against the Functional Design (FD V4.0), the supplied datasets and the running backend. Where the original and the FD disagree, the FD wins, because AT01–AT17 are judged against it. Section 0 lists what changed and why. The rest is the brief the UI is built from.

## 0. What changed from v1, and why

| v1 asked for | v2 does | Why |
|---|---|---|
| Six roles (Employee, Manager, Training Administrator, Finance, Executive, System Administrator) | The four FD roles: Employee, Manager, Training, Finance. Each session has exactly one role. Executive views belong to Training (company) and Manager (team). Admin functions belong to Training. Finance sees only the paid approvals that concern it. | FD 2.15, 3.9 and AT15. Extra roles would mean inventing permissions. |
| Separate "AI Intelligence", "Risk Prediction", "Compliance Overview", "User Management" pages | Merged into a single Compliance center and Executive insights. "User Management" becomes **Access & approvers**, where Training sets the Training/Finance approver identities. | No duplicate destinations, and no pages without data. Approver identities are the only user administration in the FD (2.9). |
| KPI "trend vs previous period", "Compliance evolution", "Training completion trends" | Compliance history is **recomputed**: the FD rules are evaluated at each earlier month-end for the current workforce, using only the completion evidence dated up to then. The future part is a no-action projection. Completion trends are counted only inside each provider's dated coverage, and the coverage is shown. | The data has no historical status snapshots. FD 2.13 and AT13 forbid trends invented from incomplete periods. |
| "Predictive" risk without a method | Two separate layers that are never merged into one number. (1) **Deadline alerts**: deterministic, using the obligation status and days to deadline. (2) **On-time estimate**: statistical, the share of comparable past obligations completed on time when they were still open at the same distance from their deadline, shown with its sample size. | The brief asked for this differentiation. Both layers can be reproduced from the data. |
| Course difficulty and skills | No difficulty field, because the catalogue has none. Skills appear only where LinkedIn activity provides them. | Never fabricate data. |
| "Add to learning plan" / "Request training" | Every catalogue course is free and active, so "Add to plan" is voluntary enrolment (FD 2.10). "Request training" starts the Manager → Training → Finance workflow, with a cost entered by the employee. | FD 2.1, 2.9, 2.10. |
| Import "column mapping" | **Header validation and a dry-run preview** run with the same parser as the import. They report missing headers, duplicates already loaded, identity matches and diagnostics before anything is written. | FD 3.1 requires the literal headers, so remapping columns would break traceability. |
| Palette as given | Kept, with contrast fixes: KLX Teal #008A98 is 4.13:1 on white, so text, links and button fills use **Teal 700 #007582** (5.43:1). Bright Cyan (2.41:1) is decorative only, or sits on navy (5.37:1). Success, warning and danger text use #15803D, #B45309 and #B91C1C. The amber fill #F59E0B never carries meaning alone. | WCAG 2.2 AA 1.4.3 and 1.4.11. |
| "Use anonymized or synthetic data for demos" | The supplied package is pseudonymized, not anonymized (FD glossary), so no extra synthetic data is added. Screens show only name, BU, role and job title. Exports and prompts avoid email addresses. | FD 3.2 and 2.14. |
| Framer Motion | Not used. CSS transitions cover the collapsible sidebar, dialogs and the progress of each run step. `prefers-reduced-motion` is respected. | v1 itself said "only when useful". |
| AI execution visualization | The trace shows guardrail check → supervisor routing → specialists → tool calls (name, arguments, status, timing) → grounding check → response. It never shows reasoning text. An LLM narrative whose numbers are absent from tool results is replaced by the deterministic template, and the UI says so. | Grounding rule (FD 2.12, AT12). |

## 1. Information architecture

Navigation is grouped and filtered by role. Hiding a link is a convenience only: every endpoint enforces the session scope again.

| Group | Item (route) | Employee | Manager | Training | Finance |
|---|---|---|---|---|---|
| Overview | Dashboard (`/dashboard`) | My overview | Team overview | Learning intelligence overview | – |
| Learning | Catalogue (`/catalogue`) | ✓ | ✓ | ✓ manage | – |
| | My learning (`/my-learning`) | ✓ | – | – | – |
| | Learning paths (`/paths`) | own | team | all + create | – |
| | Training requests (`/requests`) | own + new | – | – | – |
| Compliance | Compliance center (`/compliance`) | own outlook | team | company | – |
| | Assignments (`/assignments`) | – | team | bulk | – |
| | Certifications (`/certifications`) | register | team | validate | – |
| Team | Team / Employees (`/people`) | – | direct reports | everyone | – |
| | Approvals (`/requests`) | – | stage: Manager | stage: Training | paid, stage: Finance |
| Intelligence | Assistant (`/assistant`) | ✓ | ✓ | ✓ | limited |
| | Executive insights (`/insights`) | – | team | company | – |
| | IFCAM center (`/ifcam`) | – | – | ✓ | – |
| Administration | Data sources (`/data-sources`) | – | – | ✓ | – |
| | Access & approvers (`/access`) | – | – | ✓ | – |
| | Audit log (`/audit`) | own | own + reports | all | own |
| | Settings (`/settings`) | read | read | edit | read |

Old routes (`/overview`, `/assistant`, `/imports`) redirect to the new ones.

Header: breadcrumb, global search (⌘K: pages, people in scope, courses), Assistant shortcut, notifications (unread count and the latest items), role chip showing the session identity, and a switch-role action that returns to role selection. The sidebar footer always shows the reference date, because every status depends on it.

## 2. Design system

**Color tokens**

| Token | Hex | Use |
|---|---|---|
| navy | #173447 | Sidebar, primary emphasis, reference-date marker |
| teal | #008A98 | Brand marks, primary chart series, large figures |
| teal-700 / teal-800 | #007582 / #006E7A | Links, primary buttons / hover |
| teal-50 | #E8F5F6 | Selected rows, AI surfaces |
| cyan | #16B8C5 | Active-nav indicator and AI glyph on navy only |
| canvas / surface | #F7F9FC / #FFFFFF | App background / panels |
| line / line-strong | #E5EAF0 / #CBD5E1 | Dividers / input borders (focus ring carries the 3:1) |
| ink / ink-2 / ink-3 | #183247 / #64748B / #94A3B8 | Text: primary / secondary / disabled only |
| ok · warn · crit · info | #16A34A · #F59E0B · #DC2626 · #2563EB | Status marks (with icon and label) |
| ok-700 · warn-700 · crit-700 | #15803D · #B45309 · #B91C1C | Status text |
| unresolved · n/a | #64748B · #CBD5E1 | Unresolved / Not Applicable |

**Status language.** Compliant (check), At Risk (clock), Non-Compliant (alert), Unresolved (help), Not Applicable (minus). Every status is shown as an icon plus a label, never as color alone. Risk tiers get their own words (Critical, High, Medium, Low) so they are not confused with compliance states.

**Type.** Geist (variable). Sizes: 12 caption, 13 meta, 14 body and UI, 16 lead, 18/20 section, 24 page title, 32 metric, 40 hero metric. Weights: 400, 500 and 600. Tabular figures in tables and metrics. Sentence case everywhere, with no all-caps labels.

**Space and shape.** 8 px grid (4 px half-steps inside dense controls). Radius: cards and dialogs 12, buttons and inputs 8, badges 6. Borders come first. Shadows are only `0 1px 2px` on cards and `0 8px 24px` on popovers. Content max width is 1600 px on a 12-column grid with a 24 px gutter.

**Charts** (Recharts and a custom SVG for the horizon).
- 2 px lines and thin bars with 4 px rounded data ends.
- Horizontal gridlines only.
- A single y-axis per chart.
- A hover tooltip on every chart.
- A reference-date marker on every time axis.
- Projections are dashed; statistical estimates are dotted and labelled "est.".
- Two-series palette: teal and navy, checked with the palette validator.
- Every chart has a text alternative: a table view or summary sentence.

## 3. Page layouts

**Dashboard (Training).** The page header has the title, a one-line purpose and the BU / internal-external filters.
- KPI strip: one panel with four cells.
  - Overall compliance, Employees at risk and Mandatory training completion each show a value, the difference vs 30 days earlier (recomputed), a 12-month sparkline and a status word.
  - Certification expirations shows the next 60 days, plus months as mini bars.
- Compliance evolution (8 columns) beside AI executive insights (4 columns). Each insight carries its evidence numbers, plus **Investigate** (opens Assistant with the question) and **Remediation plan** (opens the Compliance center plan).
- Compliance by BU (horizontal bars, lowest first, click to filter) beside Risk distribution (employees and obligations as segmented bars).
- Training completion trends (monthly, with coverage per provider) beside Most-overdue mandatory trainings.

The Manager and Employee dashboards use the same grid with team or personal content: a team horizon and reminders for the Manager; deadlines, recommendations and requests for the Employee.

**Assistant (flagship).** Three panes.
- Left: new chat, history and saved analyses, stored on this device per user and role.
- Centre: messages. Each answer shows the participating agents, the narrative, typed blocks built from the tool facts (rate tiles, risk tables, BU bars, course cards, IFCAM stats), next actions, and a collapsible execution trace.
- Right: session scope, agent roster with availability for the role, data coverage, and evidence for the selected answer (tools, sources, grounding check, guardrails, timings).
- Empty state: role-specific prompts that the router actually supports.
- Under 1280 px the right pane becomes a sheet; under 768 px the history does too.

**Compliance center (flagship).**
- Forecast tiles: current compliance, expirations, projected compliance (30, 60 or 90 days; deterministic, with the statistical estimate beside it) and high-priority risks.
- Compliance outlook chart: recomputed past, dashed projection, dotted estimate.
- Deadline horizon: open obligations by deadline week around the reference date, colored by risk tier.
- AI recommended actions: counts and proposals. Review plan opens a dialog listing every action and recipient. Approve actions executes it after an explicit confirmation and audits it. Export report downloads the scoped CSV.
- Employee risk register: filters for department, manager, status, risk, deadline window and type. Columns: Employee, Department, Mandatory training, Deadline, Status, Risk, On-time estimate, Recommended action.

**Catalogue.** Search and filters (category, provider, mandatory, free) in one row. Course cards show title, provider, category, duration, a mandatory badge (PIFOR mapping or an assignment), and skills where LinkedIn supplies them. Each card has View details, Request training and Add to plan. The Employee's "Recommended for you" row explains every suggestion with its grounded reason (an open obligation, recent activity, or a manager recommendation).

**IFCAM center.**
- Run summary cards: exported, added, removed, modified, unchanged, preserved, quarantined, exceptions.
- Explanation generated from the run results, with "Ask the IFCAM agent".
- Modified fields breakdown.
- Change explorer: filter by action or field, search, and a per-record Before → After diff.
- Exceptions with examples.
- Run history with SHA-256 and an "identical to previous run" check.
- Actions: Download directory CSV, Download Change Report, View audit history.

**Approvals and requests.**
- Tabs: Awaiting me, Pending, Approved, Rejected and All.
- The request detail shows employee, training, provider, cost, justification, a stage timeline (Request → Manager → Training → Finance if paid → Assignment), the decision history with actor and comment, and explicit Approve / Reject. A comment is required to reject.
- Employees get a validated new-request form.

**Data sources.**
- Source cards for HR, IFCAM, LinkedIn, Pluralsight and the complementary files, each with status, records, last load, validation issues and freshness vs the reference date.
- Upload wizard: choose provider → file → dry-run preview (header check, duplicates, identity matches, sample) → import, with progress.
- Import history and a diagnostics table.

## 4. Reusable components

- `components/ui`: shadcn-style primitives on Radix — Button, Card, Badge, Input, Textarea, Label, Select, Checkbox, Switch, Tabs, Dialog, Sheet, Tooltip, DropdownMenu, Popover, Command, Separator, Skeleton, Progress, Table, Toaster.
- `components/data`: StatusBadge, RiskBadge, Metric, DeltaChip, DataTable (TanStack: sort, paginate, column visibility), FilterBar, EmptyState, ErrorState, LoadingBlock, KeyValue.
- `components/charts`: TrendChart, BarListChart, SegmentedBar, Sparkline, MonthlyBars, DeadlineHorizon.
- `layouts`: AppShell, Sidebar, Header, CommandPalette, NotificationsMenu, PageHeader, `nav.ts` (role config).
- `features/*`: dashboard, assistant, compliance, catalogue, ifcam, approvals, data-sources, people, paths, assignments, certifications, audit, settings, access.
- `hooks`, `lib`, `services` (one module per API area) and `types`.

## 5. Grounding rules for every screen

1. Every number comes from an API that uses the shared World. The UI never computes a business metric itself.
2. A missing value is shown as "Unavailable" or "N/A" with its reason, never as 0.
3. Recomputed history, projections and estimates are labelled with their method next to the figure.
4. AI text shows its mode (deterministic, or LLM with numbers verified) and its sources.
5. Actions that change data or send notifications need an explicit confirmation that lists the exact effect. They are audited with the approving user.

## 6. Accessibility and responsive behaviour

- WCAG 2.2 AA target.
- Semantic landmarks, a skip link, and keyboard paths for everything: ⌘K, arrow keys in menus, Esc to close.
- A visible 2 px focus ring.
- Radix primitives provide the focus management.
- Targets are at least 24 px (40 px on touch).
- Tables scroll inside their own container, so the page never overflows horizontally.
- Charts have a table or summary alternative.
- Reduced motion is respected.
- Breakpoints: ≥1280 full; 768–1279 collapsed rail and Assistant context in a sheet; <768 drawer navigation and stacked cards.

## 7. Implementation sequence

1. Additive backend endpoints for the new data (recomputed trend, forecast and risk register, remediation, agent roster, import preview, recommendations), with tests. Business rules stay untouched and AT01–AT17 must stay green.
2. Tokens, fonts and primitives.
3. Shell: sidebar, header, command palette and notifications.
4. Dashboard.
5. Assistant.
6. Compliance center.
7. Remaining modules.
8. Loading, empty, error and success states.
9. Type check, lint, build, pytest and Playwright screenshots on desktop and mobile.
