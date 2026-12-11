"""Scoped exports (FD 2.14): learning and compliance results restricted to the caller's
scope and without unnecessary personal data (no names, birth dates or gender)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Iterable

from ..engine.compliance import compliance_rates, rates_by_bu, training_level_rates
from ..engine.util import csv_text
from ..engine.world import World


def _people(world: World, scope: set[str] | None) -> list:
    return [p for p in world.pop.active_persons() if scope is None or p.person_id in scope]


def employees_csv(world: World, scope: set[str] | None) -> bytes:
    cols = ["PersonId", "Code", "Email", "Category", "PrimaryBU", "Status", "Obligations", "Compliant", "AtRisk",
            "NonCompliant", "NextDeadline", "EligibilityDiagnostic"]
    rows = []
    for p in _people(world, scope):
        e = world.compliance.employees[p.person_id]
        rows.append([p.person_id, p.code, p.email, p.category or "", e.bu_bucket, e.status, str(len(e.obligation_keys)),
                     str(e.counts["Compliant"]), str(e.counts["At Risk"]), str(e.counts["Non-Compliant"]),
                     e.next_deadline.isoformat() if e.next_deadline else "", e.eligibility_diagnostic or ""])
    return csv_text(cols, rows, ",")


def obligations_csv(world: World, scope: set[str] | None) -> bytes:
    cols = ["PersonId", "Code", "Kind", "CourseOrCertification", "Title", "Sources", "TargetDate", "TargetBasis",
            "WindowDays", "TrainingStatus", "Compliance", "CompletionDate", "Late", "Evidence"]
    rows = []
    for o in sorted(world.compliance.obligations.values(), key=lambda x: x.key):
        if scope is not None and o.person_id not in scope:
            continue
        p = world.pop.persons[o.person_id]
        ev = "; ".join(f"{e['provider']} {e['source_file']} row {e['source_row']}" for e in o.evidence)
        rows.append([o.person_id, p.code, o.kind, o.course_id or o.cert_id or "", o.title, " | ".join(o.sources),
                     o.target_date.isoformat() if o.target_date else "", o.target_basis, str(o.window_days),
                     o.training_status or "", o.compliance, o.completion_date.isoformat() if o.completion_date else "",
                     "yes" if o.late else "", ev])
    return csv_text(cols, rows, ",")


def learning_csv(world: World, scope: set[str] | None) -> bytes:
    cols = ["PersonId", "Provider", "SourceFile", "SourceRow", "ContentProvider", "ContentId", "CourseId", "ActivityDate",
            "Status", "Progress", "CompletionDate", "ObservedHours", "HoursMissing", "RequestId"]
    rows = []
    for a in world.wf.activities:
        if a.person_id is None or (scope is not None and a.person_id not in scope):
            continue
        rows.append([a.person_id, a.provider, a.source_file, str(a.source_row), a.content_provider, a.content_id,
                     a.course_id or "", a.activity_date.isoformat() if a.activity_date else "", a.training_status(world.ref),
                     "" if a.progress is None else f"{a.progress:g}",
                     a.completion_date.isoformat() if a.completion_date else "",
                     "" if a.hours is None else f"{a.hours:.4f}", "yes" if a.hours is None else "", a.request_id or ""])
    return csv_text(cols, rows, ",")


def paths_csv(world: World, scope: set[str] | None) -> bytes:
    cols = ["PathAssignmentId", "PersonId", "PathId", "CompletedMandatory", "TotalMandatory", "Progress", "Status", "ValidationError"]
    rows = [[r["path_assignment_id"], r["person_id"] or "", r["path_id"], str(r["completed_mandatory"]), str(r["total_mandatory"]),
             r["progress_display"], r["status"], r["validation_error"] or ""] for r in world.paths(scope)]
    return csv_text(cols, rows, ",")


def requests_csv(world: World) -> bytes:
    cols = ["RequestId", "RequesterCode", "CourseId", "RequestDate", "CostEUR", "State", "CurrentStage", "Decided", "SeedState", "SeedConsistent"]
    rows = []
    for r in world.wf.requests:
        st = world.request_states.get(r.request_id, {})
        p = world.pop.person_by_email(r.email)
        rows.append([r.request_id, p.code if p else "", r.course_id or "", r.request_date.isoformat() if r.request_date else "",
                     f"{r.cost_eur:.2f}", st.get("state", ""), st.get("current_stage") or "", ">".join(st.get("decided", [])),
                     r.seed_state or "", str(st.get("seed_consistent", ""))])
    return csv_text(cols, rows, ",")


def kpi_bundle(world: World) -> dict[str, Any]:
    comp = world.compliance
    by_cat = {}
    for cat in ("KLx_Int", "KLx_Ext"):
        ids = {p.person_id for p in world.pop.active_persons() if p.category == cat}
        by_cat[cat] = world.kpis(ids)
    return {
        "reference_date": world.ref.isoformat(),
        "company": world.kpis(None),
        "by_category": by_cat,
        "compliance_company": compliance_rates(comp),
        "compliance_by_bu": rates_by_bu(comp, world.pop),
        "training_level": training_level_rates(comp, world.wf.catalogue),
    }


def write_baseline(world: World, folder: Path, extra_diagnostics: Iterable[dict[str, Any]] = ()) -> list[str]:
    folder.mkdir(parents=True, exist_ok=True)
    out = {
        "compliance_employees.csv": employees_csv(world, None),
        "compliance_obligations.csv": obligations_csv(world, None),
        "learning_activity.csv": learning_csv(world, None),
        "learning_paths.csv": paths_csv(world, None),
        "requests.csv": requests_csv(world),
        "IFCAM_Directory.csv": world.ifcam.directory_csv(),
        "IFCAM_Change_Report.csv": world.ifcam.change_report_csv(),
        "IFCAM_Exceptions.csv": world.ifcam.exceptions_csv(),
    }
    for name, data in out.items():
        (folder / name).write_bytes(data)
    (folder / "kpis.json").write_text(json.dumps(kpi_bundle(world), indent=2, default=str, ensure_ascii=False), encoding="utf-8")
    diags = list(world.activity_diagnostics) + list(world.pop.diagnostics) + list(world.compliance.diagnostics) + list(extra_diagnostics)
    cols = ["Code", "Provider", "SourceFile", "SourceRow", "Detail"]
    rows = [[d.get("code", ""), d.get("provider", ""), d.get("source_file", ""), str(d.get("source_row", "") or ""),
             d.get("message") or json.dumps({k: v for k, v in d.items() if k not in {"code", "provider", "source_file", "source_row"}},
                                            default=str, ensure_ascii=False)] for d in diags]
    (folder / "import_diagnostics.csv").write_bytes(csv_text(cols, rows, ","))
    return sorted(list(out) + ["kpis.json", "import_diagnostics.csv"])
