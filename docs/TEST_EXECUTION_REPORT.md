# Test execution report - KLX Learning Hub

Generated 2026-12-12 03:56:17 UTC by `pytest tests/` (duration 57 s). Each case ran on an isolated copy of the initialized baseline (FD 4.1); baseline outputs were not edited.

**Result: 17 / 17 cases passed.**

| CaseID | Result | Actor / role | Observed outcome |
|---|---|---|---|
| AT01 | PASS | Employee, Manager, Training | Bulk mandatory assignment created 3 dated obligations (target 2027-02-08); manager recommendation x2 + mandatory; employee accepted one then all, self-enrolled in a free course. Employee obligation denominator 9 -> 11 (+2 mandatory only). |
| AT02 | PASS | Training | Second import of all four provider files inserted 0 rows (all duplicates skipped); KPI values unchanged. IFCAM Success/100% without first completion not counted (5 rows); LinkedIn hh:mm:ss -> hours (10/29/26, 1:36 AM); Pluralsight raw 1 -> 100% complete, raw 0.205552 -> 20.5552% partial; 33 unmatched IFCAM rows kept in diagnostics, excluded from KPIs; CompletionPercentage 1.5 rejected with PROGRESS_OUT_OF_RANGE. |
| AT03 | PASS | Training | Sync at 10/12/2026: 1258 rows (28 fixed columns), 128 added, 25 removed, 1116 modified, 14 unchanged, 1 quarantined. All nine movement scenarios produce the required result; Unchanged (I9000036) has no diff; repeat run byte-identical (no accumulation). |
| AT04 | PASS | Employee, Training | Completion after deadline -> Compliant (late flag). Due today -> At Risk (status Not Started), next day -> Non-Compliant / Not Completed. +16 d -> Compliant, +15 d -> At Risk (inclusive). 20 h uses 15-day window, 20.5 h uses 30-day window. Pending/irrelevant certificates and recommendations left the denominator at 15. One overdue obligation -> employee Non-Compliant. 854 externals with no PIFOR rule -> Not Applicable; 2 Unresolved kept with diagnostic. |
| AT05 | PASS | Training | Short warning window 15 -> 45 persisted across reload; At Risk obligations 159 -> 262; AI answer uses the recalculated dashboard value; Employee cannot edit (403); restoring defaults reproduced the baseline compliance outputs byte-for-byte; audit holds actor, time, before/after; output schema and approval sequence unchanged. |
| AT06 | PASS | Employee, Finance, Manager, Training | Baseline load created 0 notifications while pending approvals remained visible. After initialization: assignment, recommendation, approval routed Manager -> Training -> Finance, approval and rejection to the requester, one At Risk transition each to employee and manager, reminder to the selected report; reprocessing created no duplicates. |
| AT07 | PASS | Employee, Manager, Training | Employee profile shows own obligations, recommendations, certifications, platform access and history. Manager sees exactly 56 direct reports; company numerators/denominators equal the BU sums; reminder to Adriana Brito visible and audited; non-report drill-down and reminder denied (403). |
| AT08 | PASS | Employee, Finance, Manager, Training | Pending registration created no obligation; Training validation -> Compliant; states by date: {'before window': 'Compliant', 'window start': 'At Risk', 'expiry day': 'At Risk', 'after expiry': 'Non-Compliant'}. Paid certification entered Manager -> Training -> Finance. Pending renewal left the original Non-Compliant after expiry; validating the linked renewal replaced it prospectively with one obligation using the new expiry; both records, link and validation events retained. |
| AT09 | PASS | Employee, Finance, Manager, Training | Paid request: Finance/Training blocked before prior approvals; Manager -> Training -> Finance approved; one approved assignment created. Separate request rejected at Training: ended, Finance cannot act, no assignment. Only Training configures approver identities. Free voluntary enrolment created no request. Seeded history derives 40 Approved / 40 Pending / 20 Rejected. Implementation counted only with RequestID-linked evidence (20). |
| AT10 | PASS | Employee, Manager, Training | Validation rejected an entry without provider/URL; new entry C00386 created and found by search/filter; existing C00121 edited then deactivated: new enrolment and assignment blocked (400) while the pending mandatory obligation kept target 2026-12-15 and status At Risk, and could still be completed. AI suggestions returned only catalogue URLs. |
| AT11 | PASS | Employee, Training | 188 activity associations without entitlement shown as Unknown; 75 Active and 25 Inactive fixtures displayed explicitly (5 Inactive despite activity: no access granted by activity alone). Employee sees only own platforms. |
| AT12 | PASS | Employee, Manager, Training | Mandatory Employee, Manager and Training questions answered with values identical to the dashboards (rates, counts, BU table). Requests about a non-report / another employee refused without disclosure. Prompt injection detected and answer kept to own scope. Source-row instruction in catalogue entry C00386 neutralised. Missing next deadline reported as unavailable. |
| AT13 | PASS | Manager, Training | All mandatory indicators returned; distinct courses 372 vs participations 1416; observed hours 708.1512 (estimates excluded, 697 records missing hours); average over all 1246 active employees; BU sums reconcile; filters BU/internal/external/employee work; zero denominator -> N/A; AI insights quote the same values; Manager sees team scope only. |
| AT14 | PASS | Employee, Finance, Manager, Training | Audit trail holds import (file, rows), movements, IFCAM sync, request decision, assignment, notification and parameter change with actor, time and before/after. Directory field Structures.Structure.ExternalId of I9000027 traced to previous value KLx_AZQORE, HR row and movement M006. Obligation-rate KPI traced to 8761 contributing obligations. Exports are scoped (manager: direct reports only; Finance denied) and exclude names/birth dates. |
| AT15 | PASS | Employee, Finance, Manager, Training | Employee: own profile 200, other profile/validation/configuration 403. Manager: direct report 200, non-report 403 (UI data, API and AI). Training: company-wide 200. Finance: only paid approvals; learning data, KPIs, exports and AI learning data denied. Pedro as Finance cannot configure; as Training cannot act at another stage; no token -> 401. |
| AT16 | PASS | Training | Clean initialization produced the IFCAM CSV, Change Report, exceptions, import diagnostics, compliance and KPI outputs. After mutating a test copy (reference date +30 days, extra sync) the saved snapshot was restored and recalculation reproduced every baseline output byte-for-byte (FD 4.1). Run instructions and assumptions are in README.md and docs/ASSUMPTIONS.md. |
| AT17 | PASS | Employee, Training | Supplied assignments: 3/5 -> 60.00%, 5/5 -> 100.00% (Completed), 0/5 -> 0.00% (Not Started); completion linked to source file/row; duplicate completion evidence left 3/5 unchanged; an optional module did not change the denominator (2 mandatory); a zero-module path yields N/A with a validation error. |

## Evidence

### AT01 - Training management and assignment

Result: **PASS**

```json
{
  "employee_notifications": [
    "mandatory_assignment",
    "recommendation",
    "recommendation",
    "mandatory_assignment"
  ],
  "recommendations": [
    {
      "course_id": "C00387",
      "status": "Accepted"
    },
    {
      "course_id": "C00388",
      "status": "Accepted"
    }
  ]
}
```

### AT02 - External learning platform status integration

Result: **PASS**

```json
{
  "reimport_batches": [
    {
      "id": 5,
      "provider": "IFCAM",
      "file_name": "20261118_Extract_IFCAM - Copia.csv",
      "sha256": "a7c1064946f5a8b0",
      "started_at": "2026-12-12T03:55:28.600054",
      "actor": "pedro.almeida.luar.00030@example.invalid",
      "rows_read": 3870,
      "rows_inserted": 0,
      "rows_duplicate": 3870,
      "rows_error": 0
    },
    {
      "id": 6,
      "provider": "LinkedIn",
      "file_name": "LinkedIn_LearnerDetail_30Sep2026-31Oct2026.csv",
      "sha256": "b518d81487d84ef6",
      "started_at": "2026-12-12T03:55:28.661320",
      "actor": "pedro.almeida.luar.00030@example.invalid",
      "rows_read": 603,
      "rows_inserted": 0,
      "rows_duplicate": 603,
      "rows_error": 0
    },
    {
      "id": 7,
      "provider": "Pluralsight",
      "file_name": "Pluralsight_CourseSummary_202610.csv",
      "sha256": "d5f65aec92d107b2",
      "started_at": "2026-12-12T03:55:28.666915",
      "actor": "pedro.almeida.luar.00030@example.invalid",
      "rows_read": 67,
      "rows_inserted": 0,
      "rows_duplicate": 67,
      "rows_error": 0
    },
    {
      "id": 8,
      "provider": "Supplementary",
      "file_name": "Supplementary_Learning_Activity.csv",
      "sha256": "864bce042b9ec911",
      "started_at": "2026-12-12T03:55:28.668688",
      "actor": "pedro.almeida.luar.00030@example.invalid",
      "rows_read": 190,
      "rows_inserted": 0,
      "rows_duplicate": 190,
      "rows_error": 0
    }
  ],
  "unmatched_emails": [
    "antonio.garcia.02375@example.invalid",
    "helena.garcia.02374@example.invalid",
    "luisa.garcia.02362@example.invalid"
  ]
}
```

### AT03 - IFCAM directory automation

Result: **PASS**

```json
{
  "directory_sha256": "4cede99ac2fbc71b9685574ea7626a757a7ec71d1b9d8133fe5a3b1f2563ff8f",
  "change_report_sha256": "75afe1b37acef978133809cc91bf8d0166e6650ab89fcc43567214f5ca7bd24e",
  "movement_checks": {
    "NEW-K999999": [
      [
        "Added",
        "*"
      ]
    ],
    "I9000146": [
      [
        "Removed",
        "*"
      ]
    ],
    "I9000278": [
      [
        "Modified",
        "Login"
      ],
      [
        "Modified",
        "Mail"
      ],
      [
        "Modified",
        "PositionTitle"
      ],
      [
        "Modified",
        "JobStartedOn#"
      ],
      [
        "Modified",
        "Category"
      ],
      [
        "Modified",
        "ManagerExternalId#"
      ],
      [
        "Modified",
        "Code"
      ],
      [
        "Modified",
        "OptionalField4#"
      ]
    ],
    "I9000100": [
      [
        "Modified",
        "PositionTitle"
      ],
      [
        "Modified",
        "ManagerExternalId#"
      ]
    ],
    "I9000021": [
      [
        "Modified",
        "Structures.Structure.ExternalId"
      ],
      [
        "Modified",
        "PositionTitle"
      ],
      [
        "Modified",
        "ManagerExternalId#"
      ],
      [
        "Modified",
        "OptionalField4#"
      ]
    ],
    "I9000028": [
      [
        "Modified",
        "PositionTitle"
      ],
      [
        "Modified",
        "ManagerExternalId#"
      ]
    ],
    "I9000027": [
      [
        "Modified",
        "Structures.Structure.ExternalId"
      ],
      [
        "Modified",
        "PositionTitle"
      ],
      [
        "Modified",
        "ManagerExternalId#"
      ],
      [
        "Modified",
        "OptionalField4#"
      ]
    ],
    "I9000037": [
      [
        "Modified",
        "Structures.Structure.ExternalId"
      ],
      [
        "Modified",
        "OptionalField4#"
      ]
    ],
    "I9000036": []
  },
  "stats": {
    "reference_date": "2026-12-10",
    "previous_rows": 1155,
    "exported_rows": 1258,
    "existing_survivors": 1117,
    "preserved_absent_from_hr": 13,
    "modified_rows": 1116,
    "unchanged_rows": 14,
    "removed": 25,
    "added": 128,
    "quarantined": 1,
    "manager_fallbacks": 761,
    "modified_fields": {
      "Category": 3,
      "Code": 3,
      "JobStartedOn#": 77,
      "Login": 1,
      "Mail": 1,
      "ManagerExternalId#": 1107,
      "OptionalField4#": 152,
      "PositionTitle": 1099,
      "Structures.Structure.ExternalId": 51
    },
    "change_report_rows": 2647,
    "exceptions_by_code": {
      "ABSENT_FROM_HR": 13,
      "MANAGER_BLANK": 1,
      "QUARANTINE_UNKNOWN_BU": 1,
      "UNKNOWN_BU_EXISTING": 1
    }
  }
}
```

### AT04 - Training compliance and status calculation

Result: **PASS**

```json
{
  "rates_after_shift": {
    "active_employees": 1,
    "obligation_rate": {
      "numerator": 10,
      "denominator": 15,
      "rate": 66.66666666666666,
      "display": "66.67%"
    },
    "training_obligation_rate": {
      "numerator": 10,
      "denominator": 15,
      "rate": 66.66666666666666,
      "display": "66.67%"
    },
    "certification_obligation_rate": {
      "numerator": 0,
      "denominator": 0,
      "rate": null,
      "display": "N/A"
    },
    "employee_rate": {
      "numerator": 0,
      "denominator": 1,
      "rate": 0.0,
      "display": "0.00%"
    },
    "employee_status": {
      "Compliant": 0,
      "At Risk": 0,
      "Non-Compliant": 1,
      "Unresolved": 0,
      "Not Applicable": 0
    },
    "obligation_status": {
      "Compliant": 6,
      "At Risk": 4,
      "Non-Compliant": 5
    },
    "obligation_training_status": {
      "Completed": 4,
      "Not Completed": 5,
      "In Progress": 0,
      "Not Started": 6
    },
    "at_risk_included_in_compliant": true
  }
}
```

### AT05 - Configurable business rules and parameters

Result: **PASS**

```json
{
  "audit_config_event": {
    "id": 125,
    "ts": "2026-12-12T03:55:38.126413",
    "actor": "pedro.almeida.luar.00030@example.invalid",
    "actor_role": "Training",
    "action": "config.updated",
    "entity_type": "parameters",
    "entity_id": "engine_params",
    "subject": null,
    "before": {
      "warning_window_short_days": 15
    },
    "after": {
      "warning_window_short_days": 45
    },
    "source_file": null,
    "source_row": null,
    "details": null
  }
}
```

### AT06 - Notifications and communication

Result: **PASS**

```json
{
  "employee_notification_kinds": [
    "request_rejected",
    "request_approved",
    "recommendation",
    "mandatory_assignment"
  ]
}
```

### AT07 - People / Manager dashboard

Result: **PASS**

```json
{
  "team_rates": {
    "numerator": 2,
    "denominator": 55,
    "rate": 3.6363636363636362,
    "display": "3.64%"
  },
  "company_rates": {
    "obligation_rate": {
      "numerator": 856,
      "denominator": 8760,
      "rate": 9.771689497716896,
      "display": "9.77%"
    },
    "employee_rate": {
      "numerator": 52,
      "denominator": 1244,
      "rate": 4.180064308681672,
      "display": "4.18%"
    }
  }
}
```

### AT08 - Certifications management

Result: **PASS**

```json
{
  "states": {
    "before window": "Compliant",
    "window start": "At Risk",
    "expiry day": "At Risk",
    "after expiry": "Non-Compliant"
  }
}
```

### AT09 - Training budget approval

Result: **PASS**

```json
{
  "final_state": {
    "request_id": "R1001",
    "state": "Approved",
    "current_stage": null,
    "stages": [
      "Manager",
      "Training",
      "Finance"
    ],
    "decided": [
      "Manager",
      "Training",
      "Finance"
    ],
    "issues": [],
    "seed_state": null,
    "seed_consistent": true,
    "approved_at": "2026-12-10"
  }
}
```

### AT10 - Training catalogue

Result: **PASS**

```json
{
  "suggestions": [
    {
      "course_id": "C00386",
      "title": "AT10 Data Privacy Essentials",
      "url": "https://learning.example.invalid/test/6330997106208623213"
    },
    {
      "course_id": "C00105",
      "title": "Intro to Snowflake for Devs, Data Scientists, Data Engineers",
      "url": "https://learning.example.invalid/linkedin/5963003"
    },
    {
      "course_id": "C00323",
      "title": "Data Engineering Foundations",
      "url": "https://learning.example.invalid/linkedin/2878067"
    },
    {
      "course_id": "C00351",
      "title": "Import Data into Power BI",
      "url": "https://learning.example.invalid/pluralsight/bb731f3d-5472-4876-ae4c-60ac1f3762fa"
    },
    {
      "course_id": "C00116",
      "title": "Data Engineering with dbt",
      "url": "https://learning.example.invalid/linkedin/4458303"
    }
  ]
}
```

### AT11 - Learning platform access management

Result: **PASS**

```json
{
  "example_unknown": {
    "provider": "LinkedIn",
    "association": "Associated by activity",
    "activity_records": 11,
    "last_activity": "2026-10-29",
    "entitlement": "Unknown",
    "entitlement_source": "no entitlement record supplied",
    "renewal_date": null
  }
}
```

### AT12 - AI learning assistant

Result: **PASS**

```json
{
  "example_answer_manager": "**Direct reports At Risk: 0**"
}
```

### AT13 - AI executive dashboard and recommendations

Result: **PASS**

```json
{
  "company_kpis": {
    "training_requests": 100,
    "implemented_trainings": 20,
    "implementation_rate": {
      "numerator": 20,
      "denominator": 40,
      "rate": 50.0,
      "display": "50.00%"
    },
    "distinct_courses": 372,
    "individual_participations": 1416,
    "total_training_hours": {
      "value": 708.1512498503333,
      "display": "708.1512",
      "records_with_hours": 1032,
      "records_missing_hours": 697,
      "note": "observed hours only; estimated durations excluded"
    },
    "average_training_hours": {
      "value": 0.5683396868782772,
      "display": "0.5683",
      "numerator_hours": 708.1512498503333,
      "denominator_employees": 1246,
      "note": "includes active employees with zero activity"
    },
    "training_status": {
      "Completed": 952,
      "Not Completed": 346,
      "In Progress": 111,
      "Not Started": 320
    }
  }
}
```

### AT14 - Reporting and audit trail

Result: **PASS**

```json
{
  "ifcam_trace": {
    "action": "Modified",
    "field": "Structures.Structure.ExternalId",
    "before": "KLx_AZQORE",
    "after": "KLx_CACIB",
    "trace": {
      "previous_value": "KLx_AZQORE",
      "previous_source": "generic_KLx_AC_PIFOR_20261106.csv row 28",
      "hr_source": "KLx360_Employee_ 18 Nov 2026 15_15.xlsx row 14",
      "hr_values": {
        "Business Unit": "CACIB"
      },
      "movements": [
        "M006"
      ],
      "rule": "primary BU CACIB"
    }
  }
}
```

### AT15 - Roles and access

Result: **PASS**

### AT16 - Expected deliverables and evaluation focus

Result: **PASS**

```json
{
  "baseline_files": [
    "baseline/IFCAM_Directory.csv",
    "baseline/IFCAM_Change_Report.csv",
    "baseline/IFCAM_Exceptions.csv",
    "baseline/import_diagnostics.csv",
    "baseline/compliance_employees.csv",
    "baseline/kpis.json"
  ]
}
```

### AT17 - Learning paths and modules

Result: **PASS**

```json
{
  "distribution": {
    "In Progress": 18,
    "Not Started": 6,
    "Completed": 6
  }
}
```
