"""Deterministic compliance (FD 2.4, 2.8, 3.6).

Obligation level: Compliant / At Risk / Non-Compliant.
Employee level adds Unresolved (primary BU missing/unsupported) and Not Applicable.
TrainingStatus (activity status) uses Completed / Not Completed / In Progress / Not Started.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Iterable

from .activity import ActivityRecord
from .inputs import Certification, Course, WorkflowState
from .params import EngineParams
from .pifor import PiforEngine
from .population import Person, Population
from .util import ratio

COMPLIANT, AT_RISK, NON_COMPLIANT = "Compliant", "At Risk", "Non-Compliant"
UNRESOLVED, NOT_APPLICABLE = "Unresolved", "Not Applicable"
COMPLETED, NOT_COMPLETED, IN_PROGRESS, NOT_STARTED = "Completed", "Not Completed", "In Progress", "Not Started"
UNKNOWN_BU = "Unknown"


@dataclass
class Evidence:
    completion: dict[tuple[str, str], list[tuple[date, ActivityRecord]]] = field(default_factory=lambda: defaultdict(list))
    progress: dict[tuple[str, str], float] = field(default_factory=dict)
    ifcam_end_dates: dict[tuple[str, str], list[date]] = field(default_factory=lambda: defaultdict(list))
    undated_completions: list[ActivityRecord] = field(default_factory=list)

    def earliest_completion(self, pid: str, cid: str) -> tuple[date, ActivityRecord] | None:
        lst = self.completion.get((pid, cid))
        if not lst:
            return None
        return min(lst, key=lambda x: (x[0], x[1].provider, x[1].source_row))


def build_evidence(activities: Iterable[ActivityRecord], ref: date) -> Evidence:
    ev = Evidence()
    for a in activities:
        if not a.person_id or not a.course_id:
            continue
        key = (a.person_id, a.course_id)
        if a.completed:
            if a.completion_date is None:
                ev.undated_completions.append(a)
            elif a.completion_date <= ref:
                ev.completion[key].append((a.completion_date, a))
        if a.progress is not None and (a.activity_date is None or a.activity_date <= ref):
            ev.progress[key] = max(ev.progress.get(key, 0.0), a.progress)
        if a.provider == "IFCAM" and a.target_date:
            ev.ifcam_end_dates[key].append(a.target_date)
    return ev


@dataclass
class Obligation:
    key: str
    person_id: str
    kind: str  # training | certification
    course_id: str | None
    cert_id: str | None
    title: str
    sources: list[str]
    target_date: date | None
    target_basis: str
    duration_hours: float | None
    window_days: int
    compliance: str = COMPLIANT
    training_status: str | None = None
    completion_date: date | None = None
    evidence: list[dict[str, Any]] = field(default_factory=list)
    progress: float | None = None
    late: bool = False
    at_risk_from: date | None = None

    def to_public(self) -> dict[str, Any]:
        return {
            "key": self.key, "person_id": self.person_id, "kind": self.kind, "course_id": self.course_id,
            "cert_id": self.cert_id, "title": self.title, "sources": self.sources,
            "target_date": self.target_date.isoformat() if self.target_date else None,
            "target_basis": self.target_basis, "duration_hours": self.duration_hours,
            "window_days": self.window_days, "compliance": self.compliance, "training_status": self.training_status,
            "completion_date": self.completion_date.isoformat() if self.completion_date else None,
            "evidence": self.evidence, "progress": self.progress, "late": self.late,
            "at_risk_from": self.at_risk_from.isoformat() if self.at_risk_from else None,
        }


@dataclass
class EmployeeCompliance:
    person_id: str
    status: str
    obligation_keys: list[str]
    counts: dict[str, int]
    eligibility_diagnostic: str | None
    bu_bucket: str
    category: str | None
    next_deadline: date | None

    def to_public(self) -> dict[str, Any]:
        return {"person_id": self.person_id, "status": self.status, "obligations": len(self.obligation_keys),
                "counts": self.counts, "eligibility_diagnostic": self.eligibility_diagnostic,
                "bu": self.bu_bucket, "category": self.category,
                "next_deadline": self.next_deadline.isoformat() if self.next_deadline else None}


@dataclass
class ComplianceResult:
    ref: date
    obligations: dict[str, Obligation]
    employees: dict[str, EmployeeCompliance]
    diagnostics: list[dict[str, Any]]
    by_person: dict[str, list[str]]

    def obligations_of(self, pid: str) -> list[Obligation]:
        return [self.obligations[k] for k in self.by_person.get(pid, [])]


def _cert_chains(certs: list[Certification]) -> list[list[Certification]]:
    by_id = {c.cert_id: c for c in certs}
    children: dict[str, list[Certification]] = defaultdict(list)
    roots = []
    for c in certs:
        if c.renews_cert_id and c.renews_cert_id in by_id:
            children[c.renews_cert_id].append(c)
        else:
            roots.append(c)
    chains = []
    for r in roots:
        chain = [r]
        cur = r
        visited = {r.cert_id}
        while children.get(cur.cert_id):
            nxt = sorted(children[cur.cert_id], key=lambda x: (x.created_at or date.min, x.cert_id))[-1]
            if nxt.cert_id in visited:
                break
            chain.append(nxt)
            visited.add(nxt.cert_id)
            cur = nxt
        chains.append(chain)
    return chains


def _counts_for_obligation(c: Certification, ref: date) -> bool:
    return (c.validation_state == "Validated" and c.role_relevant
            and (c.validated_at is None or c.validated_at <= ref))


def compute_compliance(pop: Population, wf: WorkflowState, pifor: PiforEngine, params: EngineParams) -> ComplianceResult:
    ref = params.reference_date
    ev = build_evidence(wf.activities, ref)
    diagnostics: list[dict[str, Any]] = []
    obligations: dict[str, Obligation] = {}
    by_person: dict[str, list[str]] = defaultdict(list)
    catalogue: dict[str, Course] = wf.catalogue

    def add_training(p: Person, cid: str, target: date | None, basis: str, source: str) -> None:
        key = f"{p.person_id}|course|{cid}"
        course = catalogue.get(cid)
        if key in obligations:
            o = obligations[key]
            o.sources.append(source)
            if target and (o.target_date is None or target < o.target_date):
                o.target_date, o.target_basis = target, basis
            return
        dur = course.duration_hours if course else None
        obligations[key] = Obligation(key=key, person_id=p.person_id, kind="training", course_id=cid, cert_id=None,
                                      title=course.title if course else cid, sources=[source], target_date=target,
                                      target_basis=basis, duration_hours=dur, window_days=params.window_days_for(dur))
        by_person[p.person_id].append(key)

    assignments_by_email: dict[str, list] = defaultdict(list)
    for a in wf.assignments:
        assignments_by_email[a.email.strip().lower()].append(a)
    certs_by_person: dict[str, list[Certification]] = defaultdict(list)
    for c in wf.certifications:
        r = pop.resolve(c.email)
        if r.ok:
            certs_by_person[r.person_id].append(c)
        else:
            diagnostics.append({"code": "CERT_IDENTITY_" + r.status.upper(), "cert_id": c.cert_id, "email": c.email})

    # mandatory assignments: resolve once per email (aliases allowed)
    assign_by_person: dict[str, list] = defaultdict(list)
    for email, lst in assignments_by_email.items():
        r = pop.resolve(email)
        if r.ok:
            assign_by_person[r.person_id].extend(lst)
        else:
            for a in lst:
                diagnostics.append({"code": "ASSIGNMENT_IDENTITY_" + r.status.upper(), "assignment_id": a.assignment_id, "email": a.email})

    active = pop.active_persons()
    for p in active:
        # PIFOR obligations (active person with supported primary BU, even without enrolment)
        if p.bu_supported:
            pr = pifor.compute(p.category, p.primary_bu, p.role)
            for code in pr.codes:
                m = wf.pifor_mapping.get(code)
                if not m:
                    diagnostics.append({"code": "PIFOR_CODE_UNMAPPED", "person_id": p.person_id, "pifor": code})
                    continue
                ends = ev.ifcam_end_dates.get((p.person_id, m.course_id))
                if ends:
                    target, basis = min(ends), "earliest IFCAM End of registration"
                else:
                    base = p.internalization_date or p.entry_date
                    target = base + timedelta(days=m.initial_deadline_days) if base else None
                    basis = (f"{'Internalization' if p.internalization_date else 'Entry'} Date + {m.initial_deadline_days} days"
                             if base else "no internalization/entry date")
                add_training(p, m.course_id, target, basis, f"PIFOR {code}")
        # mandatory assignments
        for a in assign_by_person.get(p.person_id, []):
            if a.type != "Mandatory" or a.status == "Cancelled":
                continue
            if a.target_date is None:
                diagnostics.append({"code": "MANDATORY_WITHOUT_TARGET", "assignment_id": a.assignment_id})
            add_training(p, a.course_id, a.target_date, "mandatory assignment target date", f"Assignment {a.assignment_id}")
        # certifications: one obligation per renewal chain, latest validated relevant replacement
        for chain in _cert_chains(certs_by_person.get(p.person_id, [])):
            current = None
            for c in chain:
                if _counts_for_obligation(c, ref):
                    current = c
            if current is None:
                continue
            key = f"{p.person_id}|cert|{chain[0].cert_id}"
            obligations[key] = Obligation(key=key, person_id=p.person_id, kind="certification", course_id=None,
                                          cert_id=current.cert_id, title=f"{current.name} ({current.issuer})",
                                          sources=[f"Certification {c.cert_id}" for c in chain], target_date=current.expiry,
                                          target_basis="certification expiry date", duration_hours=None,
                                          window_days=params.certification_warning_days)
            by_person[p.person_id].append(key)

    # statuses
    for o in obligations.values():
        if o.kind == "training":
            comp = ev.earliest_completion(o.person_id, o.course_id or "")
            o.progress = ev.progress.get((o.person_id, o.course_id or ""))
            if comp:
                o.completion_date = comp[0]
                rec = comp[1]
                o.evidence = [{"provider": rec.provider, "source_file": rec.source_file, "source_row": rec.source_row,
                               "completion_date": comp[0].isoformat()}]
                o.training_status = COMPLETED
                o.compliance = COMPLIANT
                o.late = bool(o.target_date and comp[0] > o.target_date)
                continue
            if o.target_date is None:
                o.training_status = IN_PROGRESS if (o.progress or 0) > 0 else NOT_STARTED
                o.compliance = COMPLIANT
                continue
            o.at_risk_from = o.target_date - timedelta(days=o.window_days)
            if o.target_date < ref:
                o.training_status = NOT_COMPLETED
                o.compliance = NON_COMPLIANT
            else:
                o.training_status = IN_PROGRESS if (o.progress or 0) > 0 else NOT_STARTED
                o.compliance = AT_RISK if ref >= o.at_risk_from else COMPLIANT
        else:
            if o.target_date is None:
                o.compliance = COMPLIANT
                continue
            o.at_risk_from = o.target_date - timedelta(days=o.window_days)
            if ref > o.target_date:
                o.compliance = NON_COMPLIANT
            elif ref >= o.at_risk_from:
                o.compliance = AT_RISK
            else:
                o.compliance = COMPLIANT

    # employee level
    employees: dict[str, EmployeeCompliance] = {}
    for p in active:
        obls = [obligations[k] for k in by_person.get(p.person_id, [])]
        counts = {COMPLIANT: 0, AT_RISK: 0, NON_COMPLIANT: 0}
        for o in obls:
            counts[o.compliance] += 1
        if counts[NON_COMPLIANT]:
            status = NON_COMPLIANT
        elif not p.bu_supported:
            status = UNRESOLVED
        elif counts[AT_RISK]:
            status = AT_RISK
        elif obls:
            status = COMPLIANT
        else:
            status = NOT_APPLICABLE
        diag = None if p.bu_supported else f"PIFOR eligibility cannot be established: primary BU '{p.primary_bu or ''}' missing or unsupported"
        upcoming = [o.target_date for o in obls if o.compliance != NON_COMPLIANT and o.training_status != COMPLETED
                    and o.target_date and o.target_date >= ref]
        employees[p.person_id] = EmployeeCompliance(
            person_id=p.person_id, status=status, obligation_keys=by_person.get(p.person_id, []), counts=counts,
            eligibility_diagnostic=diag, bu_bucket=p.primary_bu if p.bu_supported else UNKNOWN_BU,
            category=p.category, next_deadline=min(upcoming) if upcoming else None)
    return ComplianceResult(ref=ref, obligations=obligations, employees=employees, diagnostics=diagnostics,
                            by_person=dict(by_person))


# --------------------------------------------------------------------------------------------
# Rates: numerators and denominators are summed (never averaged) across BUs.
# --------------------------------------------------------------------------------------------

def rate_block(num: int, den: int) -> dict[str, Any]:
    r = ratio(num, den)
    return {"numerator": num, "denominator": den, "rate": r, "display": "N/A" if r is None else f"{r:.2f}%"}


def compliance_rates(res: ComplianceResult, person_ids: Iterable[str] | None = None) -> dict[str, Any]:
    scope = set(res.employees) if person_ids is None else set(person_ids) & set(res.employees)
    obls = [o for o in res.obligations.values() if o.person_id in scope]
    tr = [o for o in obls if o.kind == "training"]
    ok = lambda o: o.compliance in (COMPLIANT, AT_RISK)  # noqa: E731
    emp = [res.employees[p] for p in scope]
    concerned = [e for e in emp if e.status in (COMPLIANT, AT_RISK, NON_COMPLIANT)]
    emp_status = {s: 0 for s in (COMPLIANT, AT_RISK, NON_COMPLIANT, UNRESOLVED, NOT_APPLICABLE)}
    for e in emp:
        emp_status[e.status] += 1
    obl_status = {s: 0 for s in (COMPLIANT, AT_RISK, NON_COMPLIANT)}
    for o in obls:
        obl_status[o.compliance] += 1
    tstat = {s: 0 for s in (COMPLETED, NOT_COMPLETED, IN_PROGRESS, NOT_STARTED)}
    for o in tr:
        tstat[o.training_status or NOT_STARTED] += 1
    return {
        "active_employees": len(emp),
        "obligation_rate": rate_block(sum(1 for o in obls if ok(o)), len(obls)),
        "training_obligation_rate": rate_block(sum(1 for o in tr if ok(o)), len(tr)),
        "certification_obligation_rate": rate_block(sum(1 for o in obls if o.kind == "certification" and ok(o)),
                                                    sum(1 for o in obls if o.kind == "certification")),
        "employee_rate": rate_block(sum(1 for e in concerned if e.status != NON_COMPLIANT), len(concerned)),
        "employee_status": emp_status,
        "obligation_status": obl_status,
        "obligation_training_status": tstat,
        "at_risk_included_in_compliant": True,
    }


def training_level_rates(res: ComplianceResult, catalogue: dict[str, Course], person_ids: Iterable[str] | None = None) -> list[dict[str, Any]]:
    scope = set(res.employees) if person_ids is None else set(person_ids) & set(res.employees)
    per: dict[str, list[Obligation]] = defaultdict(list)
    for o in res.obligations.values():
        if o.kind != "training" or o.person_id not in scope:
            continue
        if res.employees[o.person_id].status in (UNRESOLVED, NOT_APPLICABLE):
            continue
        per[o.course_id or ""].append(o)
    out = []
    for cid, lst in sorted(per.items()):
        c = catalogue.get(cid)
        blk = rate_block(sum(1 for o in lst if o.compliance in (COMPLIANT, AT_RISK)), len(lst))
        out.append({"course_id": cid, "title": c.title if c else cid, "provider": c.provider if c else None,
                    "at_risk": sum(1 for o in lst if o.compliance == AT_RISK),
                    "non_compliant": sum(1 for o in lst if o.compliance == NON_COMPLIANT), **blk})
    return out


def rates_by_bu(res: ComplianceResult, pop: Population, person_ids: Iterable[str] | None = None) -> list[dict[str, Any]]:
    scope = set(res.employees) if person_ids is None else set(person_ids) & set(res.employees)
    buckets: dict[str, list[str]] = defaultdict(list)
    for pid in scope:
        buckets[res.employees[pid].bu_bucket].append(pid)
    rows = []
    for bu in sorted(buckets, key=lambda b: (b == UNKNOWN_BU, b)):
        r = compliance_rates(res, buckets[bu])
        rows.append({"bu": bu, **r})
    return rows
