"""KPI dictionary (FD 2.13, 3.7).

Activity KPIs select supplied records whose *activity period date* falls in the
inclusive interval, for resolved active employees in the selected scope. Filename
periods are not extra filters; missing periods are never extrapolated; Pluralsight
monthly rows are allocated by LastViewDate. Missing hours stay missing and are counted.
Zero denominators return N/A.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date
from typing import Any, Iterable

from .activity import ActivityRecord
from .compliance import ComplianceResult, compliance_rates, rates_by_bu
from .inputs import Approval, Request, WorkflowState
from .population import Population
from .util import ratio

STATUS_ORDER = ["Completed", "Not Completed", "In Progress", "Not Started"]


def derive_request_states(requests: list[Request], approvals: list[Approval]) -> dict[str, dict[str, Any]]:
    """Pending / Approved / Rejected derived from the decision history (FD 2.9).
    Stages: Manager -> Training -> Finance (Finance only for a paid request)."""
    by_req: dict[str, list[Approval]] = defaultdict(list)
    for a in approvals:
        by_req[a.request_id].append(a)
    out: dict[str, dict[str, Any]] = {}
    for r in requests:
        stages = ["Manager", "Training"] + (["Finance"] if (r.cost_eur or 0) > 0 else [])
        decs = sorted(by_req.get(r.request_id, []), key=lambda a: (a.sequence, a.decision_date or date.min, a.approval_id))
        state, current, issues = "Pending", None, []
        done: list[str] = []
        for a in decs:
            expected = stages[len(done)] if len(done) < len(stages) else None
            if a.role != expected:
                issues.append(f"decision by {a.role} out of sequence (expected {expected})")
                continue
            if a.decision == "Rejected":
                state = "Rejected"
                done.append(a.role)
                break
            if a.decision == "Approved":
                done.append(a.role)
        if state != "Rejected":
            if len(done) == len(stages):
                state = "Approved"
            else:
                current = stages[len(done)]
        approved_at = None
        if state == "Approved" and decs:
            approved_at = max((a.decision_date for a in decs if a.decision_date), default=None)
        out[r.request_id] = {"state": state, "current_stage": current, "stages": stages, "decided": done,
                             "issues": issues, "seed_state": r.seed_state,
                             "seed_consistent": (r.seed_state is None or r.seed_state == state),
                             "approved_at": approved_at.isoformat() if approved_at else None}
    return out


def _in(d: date | None, start: date, end: date) -> bool:
    return d is not None and start <= d <= end


def provider_coverage(activities: Iterable[ActivityRecord]) -> list[dict[str, Any]]:
    per: dict[str, list[date]] = defaultdict(list)
    counts: Counter = Counter()
    undated: Counter = Counter()
    for a in activities:
        counts[a.provider] += 1
        if a.activity_date:
            per[a.provider].append(a.activity_date)
        else:
            undated[a.provider] += 1
    labels = {"IFCAM": "Historical registrations through the extraction labelled 18 Nov 2026",
              "LinkedIn": "Source interval 30 Sep - 31 Oct 2026 (PST/PDT labels kept)",
              "Pluralsight": "Monthly summary October 2026, allocated by LastViewDate",
              "Supplementary": "Synthetic module and request-implementation evidence"}
    out = []
    for prov in ["IFCAM", "LinkedIn", "Pluralsight", "Supplementary"]:
        ds = per.get(prov, [])
        out.append({"provider": prov, "records": counts.get(prov, 0), "undated": undated.get(prov, 0),
                    "first_activity": min(ds).isoformat() if ds else None,
                    "last_activity": max(ds).isoformat() if ds else None, "note": labels[prov]})
    return out


def compute_kpis(pop: Population, wf: WorkflowState, comp: ComplianceResult, start: date, end: date,
                 person_ids: Iterable[str] | None = None, request_states: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    active_ids = {p.person_id for p in pop.active_persons()}
    scope = active_ids if person_ids is None else (set(person_ids) & active_ids)
    ref = pop.ref

    # --- activity selection -----------------------------------------------------------------
    sel = [a for a in wf.activities if a.person_id in scope and _in(a.activity_date, start, end)]
    undated_in_scope = sum(1 for a in wf.activities if a.person_id in scope and a.activity_date is None)
    unresolved_excluded = sum(1 for a in wf.activities if a.person_id is None)
    status_counts = {s: 0 for s in STATUS_ORDER}
    for a in sel:
        status_counts[a.training_status(ref)] += 1
    known_hours = [a.hours for a in sel if a.hours is not None]
    total_hours = float(sum(known_hours))
    missing_hours = sum(1 for a in sel if a.hours is None)
    distinct_courses = {a.course_key for a in sel}
    participations = {(a.person_id, a.course_key) for a in sel}
    by_provider: dict[str, dict[str, Any]] = {}
    for prov in ["IFCAM", "LinkedIn", "Pluralsight", "Supplementary"]:
        ps = [a for a in sel if a.provider == prov]
        by_provider[prov] = {"records": len(ps), "observed_hours": float(sum(a.hours for a in ps if a.hours is not None)),
                             "missing_hours_records": sum(1 for a in ps if a.hours is None),
                             "completed": sum(1 for a in ps if a.training_status(ref) == "Completed")}

    # --- requests ------------------------------------------------------------------------------
    states = request_states or derive_request_states(wf.requests, wf.approvals)
    req_scope = []
    for r in wf.requests:
        res = pop.resolve(r.email)
        if res.ok and res.person_id in scope and _in(r.request_date, start, end):
            req_scope.append(r)
    approved = [r for r in req_scope if states.get(r.request_id, {}).get("state") == "Approved"]
    linked: dict[str, list[ActivityRecord]] = defaultdict(list)
    for a in wf.activities:
        if a.request_id:
            linked[a.request_id].append(a)
    implemented = [r for r in approved if any((x.progress or 0) > 0 or x.completed or (x.hours or 0) > 0
                                              for x in linked.get(r.request_id, []))]
    impl_rate = ratio(len(implemented), len(approved))
    avg = ratio(total_hours, len(scope), pct=False)

    rates = compliance_rates(comp, scope)
    return {
        "interval": {"start": start.isoformat(), "end": end.isoformat(), "reference_date": ref.isoformat()},
        "population": {"active_employees": len(scope)},
        "training_requests": len({r.request_id for r in req_scope}),
        "request_states": dict(Counter(states.get(r.request_id, {}).get("state") for r in req_scope)),
        "implemented_trainings": len(implemented),
        "approved_requests": len(approved),
        "implementation_rate": {"numerator": len(implemented), "denominator": len(approved), "rate": impl_rate,
                                "display": "N/A" if impl_rate is None else f"{impl_rate:.2f}%"},
        "training_status": status_counts,
        "total_training_hours": {"value": total_hours, "display": f"{total_hours:.4f}", "records_with_hours": len(known_hours),
                                 "records_missing_hours": missing_hours, "note": "observed hours only; estimated durations excluded"},
        "average_training_hours": {"value": avg, "display": "N/A" if avg is None else f"{avg:.4f}",
                                   "numerator_hours": total_hours, "denominator_employees": len(scope),
                                   "note": "includes active employees with zero activity"},
        "distinct_courses": len(distinct_courses),
        "individual_participations": len(participations),
        "activity_records_in_interval": len(sel),
        "undated_records_excluded": undated_in_scope,
        "unresolved_identity_records_excluded": unresolved_excluded,
        "by_provider": by_provider,
        "compliance": rates,
        "compliance_by_bu": rates_by_bu(comp, pop, scope),
        "coverage": provider_coverage(wf.activities),
        "trend_note": "Provider snapshots cover different partial periods; no annual or monthly trend is inferred.",
    }


def kpi_contributors(pop: Population, wf: WorkflowState, comp: ComplianceResult, kpi: str, start: date, end: date,
                     person_ids: Iterable[str] | None = None) -> list[dict[str, Any]]:
    """Trace a KPI to the records contributing to its numerator/denominator (FD 2.14)."""
    active_ids = {p.person_id for p in pop.active_persons()}
    scope = active_ids if person_ids is None else (set(person_ids) & active_ids)
    sel = [a for a in wf.activities if a.person_id in scope and _in(a.activity_date, start, end)]
    if kpi in {"total_training_hours", "distinct_courses", "individual_participations", "training_status"}:
        return [{"person_id": a.person_id, **a.to_public(), "status": a.training_status(pop.ref)} for a in sel]
    if kpi in {"obligation_rate", "training_obligation_rate"}:
        return [{**o.to_public(), "in_numerator": o.compliance in ("Compliant", "At Risk")}
                for o in comp.obligations.values() if o.person_id in scope and (kpi == "obligation_rate" or o.kind == "training")]
    if kpi == "employee_rate":
        return [{**e.to_public(), "in_denominator": e.status in ("Compliant", "At Risk", "Non-Compliant"),
                 "in_numerator": e.status in ("Compliant", "At Risk")} for pid, e in comp.employees.items() if pid in scope]
    return []
