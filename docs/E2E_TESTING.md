# End-to-end tests (Playwright)

The E2E suite drives the real app in a real browser: the Next.js **production build** talking to the real FastAPI
backend, which runs on its own **throwaway SQLite database**. It complements the backend acceptance suite
(`backend/tests`, AT01–AT17), which calls the API directly.

```
frontend/
  playwright.config.ts        projects (desktop, mobile), web servers, reporters
  e2e/
    support/env.ts            ports, paths, the isolated backend environment
    support/backend.ts        resetBackend(): restores the 'baseline' snapshot
    support/test.ts           fixtures (reset, signIn, apiAs, uiMode) and small UI helpers
    support/data.ts           typed access to the JSON samples
    fixtures/                 test data (JSON) and upload files (fixtures/uploads/)
    tests/*.spec.ts           the journeys
```

## Prerequisites

- **Participant datasets**, as for the backend: `data/` in the project, the participant folder next to it, or
  `KLX_DATA_DIR`. The datasets are not in git (pseudonymized, not anonymous).
- **Python 3.10+** with the backend requirements. By default the suite uses `backend/.venv/bin/python`; set
  `E2E_PYTHON` to use another interpreter.
  ```bash
  cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
  ```
  (On Debian/Ubuntu, `python3 -m venv` needs the `python3.X-venv` package.)
- **Node 20.9+** (Next.js 16) and the frontend dependencies, then the Playwright browser:
  ```bash
  cd frontend && npm ci && npx playwright install chromium
  ```
  On a bare Linux machine or CI runner use `npx playwright install --with-deps chromium` to add system libraries.

## Commands

Run from `frontend/`:

| Command | What it does |
|---|---|
| `npm run test:e2e` | Whole suite: desktop project plus the mobile journeys. Builds the frontend first. |
| `npm run test:e2e:desktop` | Desktop project only (1440×900 Chrome) |
| `npm run test:e2e:mobile` | Mobile project only (Pixel 7: touch, 412 px wide) |
| `npx playwright test e2e/tests/auth.spec.ts` | One file. Add `-g "setup link"` to filter by title. |
| `E2E_SKIP_BUILD=1 npm run test:e2e` | Reuse the last `next build`. Only safe when the last build used the E2E `BACKEND_URL`. |
| `npx playwright test --ui` / `--debug` | Interactive runner / step debugger |
| `npm run test:e2e:report` | Open the HTML report from the last run (`playwright-report/`) |

A run starts two servers and stops them at the end:

1. **backend** on `127.0.0.1:8765`: `python -m app.cli init` (fresh database from the datasets, about 6 s, which also
   saves the `baseline` snapshot), then `python -m app.cli serve`.
2. **frontend** on `127.0.0.1:3765`: `npm run build` with `BACKEND_URL` pointing at that backend (the `/api` rewrite
   is fixed at build time), then `next start`.

These ports never collide with the usual 3000/8000 stack. Locally, a server already listening on one of these ports
is reused. Set `E2E_FRESH=1` to fail instead of reusing (CI always starts fresh).

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `KLX_DATA_DIR` | auto-detected | Participant datasets (same rule as the backend) |
| `E2E_PYTHON` | `backend/.venv/bin/python`, else `python3` | Interpreter for the backend |
| `E2E_BACKEND_PORT` / `E2E_FRONTEND_PORT` | `8765` / `3765` | Ports of the two servers |
| `E2E_STATE_DIR` | `backend/var/e2e` | Throwaway database, generated outputs and the snapshot (git-ignored) |
| `E2E_SKIP_BUILD` | unset | Skip `next build` and serve the existing `.next` |
| `E2E_FRESH` | unset | Never reuse a running server |
| `E2E_SECRET_KEY` | test-only value | Session signing key of the E2E backend |
| `CI` | set by CI | Retries once, forbids `test.only`, adds the GitHub reporter, never reuses servers |

The suite sets the backend environment itself (`e2e/support/env.ts`). Explicit values win over `backend/.env`, so a
run never touches the developer database or `outputs/`, never calls an LLM provider (`LLM_PROVIDER=none`), allows the
one-click demo sessions and lifts the per-minute rate limits.

## Isolation and repeatability

- **One database per run**, under `E2E_STATE_DIR`, rebuilt by `app.cli init` at start-up.
- **Reset before every test.** An automatic fixture runs `python -m app.cli restore baseline` (about 1.4 s). This clears
  sessions, requests, approvals, notifications, audit rows, uploads, IFCAM runs and parameter changes left by the
  previous test. The API keys its cache on a version stored in the database, so it serves the restored data at once.
- **Serial execution** (`workers: 1`) because all tests share that database.
- **Generated files** (IFCAM CSVs, baseline outputs) go to `E2E_STATE_DIR/outputs`, never to the repository's `outputs/`.
  Browser downloads go to Playwright's temporary folder. Test artefacts go to `frontend/test-results/` and
  `frontend/playwright-report/` (both git-ignored, replaced by every run).

## Fixtures and conventions

- **Data lives in `e2e/fixtures/`, never inline in a test.** Tests import it through `support/data.ts`:
  - `users.json`: the demo identity per role, start page and heading, sidebar links each role must and must not see,
    pages each role must not open, a manager's non-report, a first-run employee with no history, the multi-role
    account and an unknown email.
  - `training-requests.json`: valid paid and free requests, invalid inputs with the expected messages, the
    justification boundary (exactly 10 characters), and rejection and approval comments.
  - `catalogue.json`: search terms with and without a match, a free course to enrol in, a valid new course and an
    invalid one.
  - `settings.json`: a rule change, the 0 and -1 boundary of a warning window, and invalid JSON.
  - `passwords.json`: test-only passwords: valid, exactly the minimum length, one character short, repetitive,
    containing the person's name, wrong.
  - `uploads.json` with `uploads/`: a valid Supplementary file (2 known people and 1 unknown), a file with missing
    headers, a file with headers only, and a file that is not CSV/Excel, each with its expected preview result.
- Identities come from the pseudonymized participant data (`@example.invalid`). Do not add real names, emails or
  passwords.
- **Locators** are role and label based (`getByRole`, `getByLabel`), the way a user or a screen reader finds things.
  Avoid CSS classes. The one id used is the upload wizard's hidden file input.
- **Assert outcomes, not internals**: what the user sees (headings, toasts, table rows, notices) and, where it
  matters, the server state through `apiAs(role)` (request state and decisions, assignments, audit events, import
  batches, settings values, account lists).
- **Signing in**: tests about the sign-in form use the form; every other test calls `signIn(role)`, which opens the same
  cookie session through the API and skips UI steps that are not under test. After a form sign-in the app opens the
  ReturnZero companion. `uiMode` (default `"classic"`) pins the classic layout for page-level tests, and
  `switchToClassic(page)` switches the way a user does.
- **Tags**: `@mobile` runs a test in both projects; `@mobile-only` runs it only on the phone viewport.

## Journeys covered

| Spec | Journeys |
|---|---|
| `auth.spec.ts` | Redirect to sign-in and back to the deep link. 401 without a session. Demo sign-in for each of the 4 roles. Companion-to-Classic switch kept after reload. "Demo as someone else" (first run). Empty-field, malformed-email and unknown-account validation. Setup link to password to sign-in to role choice, with password rule boundaries, the other sessions revoked and the link usable once. Invalid or missing link. Lockout after the 5th wrong password. Sign-out. |
| `requests.spec.ts` | Request form validation (negative cost, short or blank justification, zero duration; nothing posted). API refuses negative cost. Free request at the 10-character boundary takes the Manager then Training path. Paid request approved by Manager, Training and Finance in the UI, with Finance blocked out of turn, the final state, decisions, assignment and notification checked. Rejection needs a comment and blocks later stages. Empty Finance queue. First-run employee with no requests or notifications. |
| `catalogue.spec.ts` | Search, no-match empty state and clearing. Shareable course link. Free enrolment with no request created. Course editor shown only to Training. Course validation, then creation that is searchable, audited and visible to employees. |
| `settings.spec.ts` | A rule change is saved, kept after reload, audited, then restored to defaults. Boundary: 0 accepted, -1 refused. Invalid JSON and an unchanged form are not saved. Employee read-only access and API 403. |
| `data-import.spec.ts` | Preview (dry run, nothing written), then import: history, batch and audit checked. Re-import is idempotent. Missing headers refused. Headers-only file has nothing to import. Wrong file type refused by the browser and the API. |
| `ifcam.spec.ts` | Synchronisation is reproducible (same counts). The run summary updates. The directory CSV download has 28 columns and the exported row count. Sync is refused for other roles. |
| `navigation.spec.ts` | Sidebar per role. A menu link opens the page and marks it current. Another role's page shows a notice and the API returns 403. A manager reaches a direct report but not a non-report (UI and API). The team list has exactly 56 rows, drills into a profile and shows an empty search result. API page-size boundary (2000 / 2001). Phone navigation drawer. No sideways scrolling on phone pages. |

## CI

`ci/github-actions-ci.yml` (the template to copy into `.github/workflows/`) has an `e2e` job. Like the acceptance tests,
it needs the participant datasets, which are not in git: provide them to the runner and set the `KLX_DATA_DIR` secret,
or the job is skipped. The job installs the backend requirements and the frontend dependencies, installs Chromium
with its system libraries, runs `npm run test:e2e` and uploads `playwright-report/` (and traces of failures) as an
artefact. On CI the suite retries a failed test once and never reuses servers.

## Accessibility

The project has no automated accessibility tooling (no axe or eslint-plugin-jsx-a11y), so the suite adds none. It
does rely on the accessibility tree throughout: every control is found by role and accessible name, and dialogs,
radio groups, alerts and `aria-current` are asserted. A test therefore fails when a control loses its label or role.
