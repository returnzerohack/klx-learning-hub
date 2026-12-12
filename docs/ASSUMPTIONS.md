# Functional assumptions, interpretations and data findings

This file is part of the AT16 deliverable. It records every point where the Functional Design (FD V4.0) left a choice open, the decision taken, and where it lives in the code. Business rules are deterministic and configurable where the FD calls for it (`backend/app/engine/params.py`).

## 1. Identity and population (FD 3.3)

| # | Decision | Code |
|---|---|---|
| I1 | The KLx360 workbook has no employee ID. Each HR row is a person (`HR<row>`), and a movement New Joiner becomes `MV-<MovementID>`. | `engine/population.py` |
| I2 | Cross-source matching uses **email only**, compared trimmed and case-insensitively against `Email K Lx`, `Email` and `Client Email`. Historical aliases come only from `Employee_Contract_History.PersonReference`, and email changes from movement before/after values. An address matching two people is left unresolved. Names and provider IDs are never keys. | `engine/identity.py` |
| I3 | Movements are applied once per `MovementID`, in (EffectiveDate, MovementID) order, only when `EffectiveDate <= reference date`. `BeforeJSON` is verified against the current record; a mismatch is reported as a diagnostic and the movement is still applied. | `population.build_population` |
| I4 | Active = `Is Active` true, entry date absent or <= reference date, and leave date absent or > reference date. This is evaluated after movements. | `Person.active_on` |
| I5 | Primary BU = first value of `Business Unit` in source order, after the three FD aliases. It is "supported" when listed in `Referencial_IFCAM_Structure_2026.xlsx`. `Other BU` never replaces a missing primary BU. | `population.derive` |
| I6 | Category = `KLx_Int` / `KLx_Ext` from `Employee Type`, falling back to whichever code exists. Code = Internal KLx if non-empty, else External KLx. | `population._category` |
| I7 | RBAC direct reports: a person whose HR `Manager Email` resolves to an HR person. External or unresolved manager references grant no access, and self-links and cycles are removed (none exist in the data). Manager dashboards show **active** direct reports only. | `population._build_hierarchy` |

## 2. IFCAM directory (FD 2.3, 3.5, 3.10)

| # | Decision |
|---|---|
| D1 | A previous-directory row is linked to a person by `Mail`/`Login` email, including aliases. `EmployeeExternalIDBefore` in a movement corroborates the link; a conflict leaves the row unresolved. |
| D2 | For an existing active person, the export updates Login/Mail, First/Last name (first token / remaining tokens), structure, PositionTitle (only if HR Job Title is non-empty), JobStartedOn# (Internalization Date, else Entry Date), Category, Code, ManagerExternalId# and PIFOR. Every other field is preserved. |
| D3 | An existing person whose primary BU is missing or unsupported keeps their row, structure and PIFOR value, and an exception `UNKNOWN_BU_EXISTING` is raised. Other fields still update. 1 row is affected. |
| D4 | Previous rows with no HR identity and no departure evidence (13 rows) are preserved unchanged after normalization, with exception `ABSENT_FROM_HR`. Their manager reference is kept only if it exists in the final export. |
| D5 | A linked person who is not active on the reference date is removed (`Removed`, with reason). This covers 24 dated departures plus movement M001. |
| D6 | New joiners are active people with no previous row. They are quarantined (not exported) when the BU is unknown, the code or email is missing, or the generated `NEW-<code>` conflicts with another ID. 1 person is quarantined: `vera.teixeira.01057`, BU missing. |
| D7 | **Manager:** the active HR manager's ExternalId if that manager is in the final export. Otherwise, for supported BUs, the PRM fallback `I9000035`. This also applies when the person has no HR manager at all, reading the FD 3.5 "otherwise" literally; parameter `prm_fallback_when_no_hr_manager` switches it. If the fallback would be the person themself (Pedro), the field is left blank and exception `MANAGER_BLANK` is raised. Impact: 761 fallbacks. |
| D8 | Valid `Language!` values are 1 and 2 (FD rule "keep existing 1/2"); anything else becomes 2. The trailing empty CSV header is dropped. PIFOR tokens are trimmed, deduplicated and sorted on both sides, so normalization alone never creates a `Modified` row. |
| D9 | Change Report rows follow previous-directory order (Removed, or Modified field by field in column order), then Added rows sorted by ExternalId. Added/Removed carry the full canonical row as JSON. |
| D10 | Every run compares against the *supplied* previous directory, so repeated runs give byte-identical files (checked by SHA-256 in AT03). |

Control fixtures confirmed: M008 Clara (I9000036) gives **0 diffs**, and M007 Mariana (I9000037) changes **only structure and PIFOR**.

## 3. Compliance (FD 2.4, 2.8, 3.6)

| # | Decision |
|---|---|
| C1 | PIFOR obligations use the same rule engine as the directory, for every active person with a supported BU. Target date = earliest IFCAM `End of registration` for that person and course (IFCAM `Grouping code` = catalogue `ProviderContentID`); otherwise Internalization Date (else Entry Date) + `InitialDeadlineDays`. |
| C2 | Mandatory assignments (not cancelled) add obligations. Repeated person/course obligations merge, keeping the earliest target date. Recommendations, voluntary enrolments and approved-request enrolments never create obligations. |
| C3 | Completion evidence is any evidence dated on or before the reference date: IFCAM first completion (`Date de la première complétude`, then `1ère complétude`); LinkedIn `Completed At` or 100 %, dated by Completed At or Last Viewed; Pluralsight raw 1, dated by LastViewDate; Supplementary `CompletionDate` or 100 %, dated by ActivityDate. |
| C4 | Duration comes from catalogue `DurationHours`. Above 20 h uses the long window (30 days); 20 h or less, or a missing duration, uses the short window (15 days). Both windows are inclusive. Due today = At Risk, and the TrainingStatus is not "Not Completed". |
| C5 | Certifications form one obligation per renewal chain: the latest validated, role-relevant certificate validated on or before the reference date. Seeded validations carry no date and count from the baseline. Application validations take the current reference date as the validation date. |
| C6 | Employee and training-level rates exclude Unresolved and Not Applicable employees. Obligation rates include every known obligation, including those of Unresolved employees. At Risk counts as compliant. Company figures are sums over BUs, never averages. |
| C7 | Business dates for application actions (assignment, request, decision, validation) are the current **reference date**. Audit timestamps are real UTC time. |

## 4. KPIs (FD 2.13, 3.7)

| # | Decision |
|---|---|
| K1 | Activity KPIs count records resolved to **active** employees in the selected scope. 33 unmatched IFCAM rows stay in diagnostics and provider history. |
| K2 | Distinct course = provider + content identity (IFCAM grouping code, LinkedIn Content ID, Pluralsight ContentId). Participation = person + course. |
| K3 | TrainingStatus of an activity record uses IFCAM `End of registration` as its target date. The other providers have none. |
| K4 | Training requests count requests by in-scope active employees whose `RequestDate` falls in the interval. Implemented = approved, with linked Supplementary `RequestID` evidence showing progress, completion or hours above 0. |
| K5 | Coverage is reported per provider, and no annual or monthly trend is inferred. |

## 5. Workflows, notifications, roles

| # | Decision |
|---|---|
| W1 | Approval stages are fixed: Manager (the requester's direct HR manager), then Training, then Finance (paid only). Training configures the Training and Finance identities (default: Pedro Almeida Luar, in separate sessions). Free requests still pass Manager and Training; free self-enrolment bypasses approval. |
| W2 | The baseline stores a snapshot of obligation statuses **without notifications**. After that, each new At Risk or Non-Compliant transition notifies the employee and their direct manager once, using a unique event key. Reprocessing unchanged data creates nothing. |
| W3 | A Manager session sees active direct reports only. A Finance session sees paid requests at or after the Finance stage, and no learning data. Each session holds exactly one role. |
| W4 | Learning-path module completion = any completion evidence for the module's CourseID, counted once. A path may have zero modules; its progress is then N/A with a validation error. |
| W5 | Platform association = provider activity (IFCAM, LinkedIn, Pluralsight). Entitlement = `Platform_Access.csv`, otherwise Unknown. Activity never grants access. |

## 6. AI

Values always come from deterministic tools bound to the session scope. Without `OPENROUTER_API_KEY`, answers are deterministic templates. With a key, the OpenRouter model (default `meta/muse-ember-1.1:free`, routed only to the `meta` provider) writes the narrative and may call tools, and every number in its answer must appear in the tool results, otherwise the template is used. Instruction-like text inside source data is neutralised before it reaches the model.

## 7. Data findings (baseline, reference date 10/12/2026)

- 2,360 HR records plus 1 movement joiner; **1,246 active** after movements (378 internal, 868 external); 2 active people have no BU (Unresolved).
- 50 HR manager emails do not exist in HR; these external managers are covered by the PRM fallback in the directory and give no RBAC access.
- IFCAM extract: 3,870 rows for 195 people. 33 rows from 3 addresses are unmatched. 5 rows have Success = Yes with no first-completion date, and are not counted as complete.
- Baseline compliance is low (**9.77 %** obligation rate, 4.18 % employee rate). Most PIFOR targets fall back to entry/internalization + 30 days because IFCAM evidence covers only 195 people. This is a faithful application of the FD rules on the supplied data, not a calculation error.
