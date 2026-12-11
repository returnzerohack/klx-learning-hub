"""Business workflows: assignments, enrolment, requests/approvals, certifications,
catalogue, parameters, reminders, approver identities. Each action validates RBAC
and inputs, writes the audit trail, emits notifications and triggers recalculation."""
from __future__ import annotations

import re
import uuid
from datetime import date
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import (ApprovalRow, ApproverIdentity, AssignmentRow, CatalogueCourse, CertificationRow, RequestRow,
                         utcnow)
from ..engine.kpis import derive_request_states
from ..engine.params import EDITABLE_PARAMS, EngineParams
from ..engine.util import to_date
from ..engine.world import World
from ..security import UserSession, approver_emails, is_direct_report
from . import state
from .audit import audit_user
from .notify import manager_email_of, notify, sync_status_transitions

ASSIGNMENT_TYPES = {"Mandatory", "Recommendation", "Voluntary", "Approved Request"}


def _bad(msg: str, code: int = 400):
    raise HTTPException(code, msg)


def recalc(db: Session) -> World:
    """Bump the state version, rebuild the World and notify genuine status transitions."""
    state.bump(db)
    world = state.get_world(db)
    sync_status_transitions(db, world, notify_changes=True)
    return world


def _course(db: Session, course_id: str) -> CatalogueCourse:
    c = db.get(CatalogueCourse, course_id)
    if not c:
        _bad(f"unknown course {course_id}", 404)
    return c


def _person(world: World, person_id: str):
    p = world.pop.persons.get(person_id)
    if not p or not p.active_on(world.ref):
        _bad(f"unknown or inactive employee {person_id}", 404)
    return p


# ------------------------------------------------------------------------------------------
# Assignments, recommendations and voluntary enrolment (AT01)
# ------------------------------------------------------------------------------------------

def _create_assignment(db: Session, world: World, user: UserSession, p, course: CatalogueCourse, typ: str,
                       target: date | None, batch_ref: str | None = None, request_id: str | None = None) -> AssignmentRow | None:
    existing = db.scalars(select(AssignmentRow).where(AssignmentRow.email == p.email, AssignmentRow.course_id == course.course_id,
                                                      AssignmentRow.type == typ, AssignmentRow.status != "Cancelled")).first()
    if existing and typ != "Mandatory":
        return None
    if existing and typ == "Mandatory" and existing.target_date == target:
        return None  # identical obligation already recorded (idempotent)
    aid = state.next_id(db, "assignment", "A", 10001, 5)
    row = AssignmentRow(assignment_id=aid, email=p.email, course_id=course.course_id, type=typ, assigned_date=world.ref,
                        target_date=target, status="Active", assigned_by=user.email, assigned_by_role=user.role,
                        batch_ref=batch_ref, request_id=request_id, source="app")
    db.add(row)
    audit_user(db, user, "assignment.created", entity_type="assignment", entity_id=aid, subject_email=p.email,
               after={"course_id": course.course_id, "type": typ, "target_date": target, "batch": batch_ref})
    if typ == "Mandatory":
        notify(db, recipient_email=p.email, recipient_role="Employee", kind="mandatory_assignment",
               title=f"Mandatory training assigned: {course.title}",
               body=f"Target date {target.isoformat() if target else 'n/a'} (assigned by {user.role}).",
               entity_type="assignment", entity_id=aid, event_key=f"assignment:{aid}")
    elif typ == "Recommendation":
        notify(db, recipient_email=p.email, recipient_role="Employee", kind="recommendation",
               title=f"Recommended course: {course.title}", body=f"Recommended by {user.name}. Optional; does not affect compliance.",
               entity_type="assignment", entity_id=aid, event_key=f"recommendation:{aid}")
    return row


def select_population(world: World, person_ids: list[str] | None, bus: list[str] | None, teams: list[str] | None,
                      roles: list[str] | None) -> list:
    people = world.pop.active_persons()
    if person_ids:
        ids = set(person_ids)
        return [p for p in people if p.person_id in ids]
    if not (bus or teams or roles):
        _bad("select employees, BUs, departments/teams or roles")
    out = []
    for p in people:
        if bus and (p.primary_bu or "") not in bus:
            continue
        if teams and not any(t.strip().lower() in str(p.get("Team") or "").lower() for t in teams):
            continue
        if roles and p.role.lower() not in {r.lower() for r in roles}:
            continue
        out.append(p)
    return out


def bulk_assign(db: Session, user: UserSession, *, course_id: str, type: str, target_date: str | None,
                person_ids: list[str] | None = None, bus: list[str] | None = None, teams: list[str] | None = None,
                roles: list[str] | None = None) -> dict[str, Any]:
    world = state.get_world(db)
    course = _course(db, course_id)
    if not course.active:
        _bad("course is deactivated: new assignments are blocked")
    if type not in {"Mandatory", "Recommendation"}:
        _bad("Training assigns Mandatory or Recommendation courses")
    target = to_date(target_date)
    if type == "Mandatory" and not target:
        _bad("a mandatory assignment requires a target date")
    people = select_population(world, person_ids, bus, teams, roles)
    if not people:
        _bad("selection matches no active employee")
    batch = f"BULK-{uuid.uuid4().hex[:8]}"
    created = [r.assignment_id for p in people
               if (r := _create_assignment(db, world, user, p, course, type, target if type == "Mandatory" else None, batch))]
    audit_user(db, user, "assignment.bulk", entity_type="assignment_batch", entity_id=batch,
               details={"course_id": course_id, "type": type, "target_date": target, "selected": len(people),
                        "created": len(created), "filters": {"person_ids": person_ids, "bus": bus, "teams": teams, "roles": roles}})
    recalc(db)
    db.commit()
    return {"batch": batch, "selected": len(people), "created": len(created), "skipped_existing": len(people) - len(created),
            "assignment_ids": created}


def manager_assign(db: Session, user: UserSession, *, person_id: str, course_id: str, type: str,
                   target_date: str | None) -> dict[str, Any]:
    world = state.get_world(db)
    if not is_direct_report(world, user.person_id, person_id):
        _bad("managers can only assign or recommend to their direct reports", 403)
    p = _person(world, person_id)
    course = _course(db, course_id)
    if not course.active:
        _bad("course is deactivated: new assignments are blocked")
    if type not in {"Mandatory", "Recommendation"}:
        _bad("type must be Mandatory or Recommendation")
    target = to_date(target_date)
    if type == "Mandatory" and not target:
        _bad("a mandatory assignment requires a target date")
    row = _create_assignment(db, world, user, p, course, type, target if type == "Mandatory" else None)
    recalc(db)
    db.commit()
    return {"created": bool(row), "assignment_id": row.assignment_id if row else None}


def accept_recommendations(db: Session, user: UserSession, assignment_ids: list[str] | None) -> dict[str, Any]:
    q = select(AssignmentRow).where(AssignmentRow.email == user.email, AssignmentRow.type == "Recommendation",
                                    AssignmentRow.status == "Active")
    rows = list(db.scalars(q))
    if assignment_ids:
        wanted = set(assignment_ids)
        rows = [r for r in rows if r.assignment_id in wanted]
        if len(rows) != len(wanted):
            _bad("some recommendations are not yours or are not pending", 404)
    for r in rows:
        r.status, r.accepted_at = "Accepted", utcnow()
        audit_user(db, user, "recommendation.accepted", entity_type="assignment", entity_id=r.assignment_id,
                   subject_email=user.email, before={"status": "Active"}, after={"status": "Accepted"})
    recalc(db)
    db.commit()
    return {"accepted": [r.assignment_id for r in rows]}


def self_enrol(db: Session, user: UserSession, course_id: str) -> dict[str, Any]:
    world = state.get_world(db)
    course = _course(db, course_id)
    if not course.active:
        _bad("course is deactivated: new enrolments are blocked")
    if (course.cost_eur or 0) > 0:
        _bad("paid course: submit a training request for approval")
    p = _person(world, user.person_id)
    row = _create_assignment(db, world, user, p, course, "Voluntary", None)
    recalc(db)
    db.commit()
    return {"enrolled": bool(row), "assignment_id": row.assignment_id if row else None,
            "note": "free voluntary self-enrolment bypasses approval and creates no compliance obligation"}


# ------------------------------------------------------------------------------------------
# Requests and approvals (AT09): Manager -> Training -> Finance (paid only)
# ------------------------------------------------------------------------------------------

def request_states(db: Session) -> dict[str, dict[str, Any]]:
    return state.get_world(db).request_states


def stage_recipients(db: Session, world: World, req: RequestRow, stage: str) -> list[tuple[str, str]]:
    if stage == "Manager":
        p = world.pop.person_by_email(req.email)
        m = manager_email_of(world, p.person_id) if p else None
        return [(m, "Manager")] if m else []
    return [(e, stage) for e in sorted(approver_emails(db, stage))]


def submit_request(db: Session, user: UserSession, *, course_id: str | None, cost_eur: float, duration_hours: float | None,
                   justification: str, cost_centre: str | None = None, item_type: str = "course",
                   certification_id: str | None = None, title: str | None = None) -> dict[str, Any]:
    world = state.get_world(db)
    if cost_eur is None or cost_eur < 0:
        _bad("cost in EUR must be zero or positive")
    if not (justification or "").strip():
        _bad("justification is required")
    if item_type == "course":
        course = _course(db, course_id or "")
        if not course.active:
            _bad("course is deactivated: new requests are blocked")
        title = course.title
        if duration_hours is None:
            duration_hours = course.duration_hours
    rid = state.next_id(db, "request", "R", 1001, 4)
    req = RequestRow(request_id=rid, email=user.email, course_id=course_id, item_type=item_type,
                     certification_id=certification_id, title=title, request_date=world.ref, cost_eur=float(cost_eur),
                     currency="EUR", duration_hours=duration_hours, justification=justification.strip(),
                     cost_centre=cost_centre, seed_state=None, source="app")
    db.add(req)
    audit_user(db, user, "request.submitted", entity_type="request", entity_id=rid, subject_email=user.email,
               after={"course_id": course_id, "item_type": item_type, "cost_eur": cost_eur, "duration_hours": duration_hours,
                      "cost_centre": cost_centre})
    for email, role in stage_recipients(db, world, req, "Manager"):
        notify(db, recipient_email=email, recipient_role=role, kind="approval_pending",
               title=f"Approval needed: {title or rid}", body=f"Request {rid} by {user.name}, {cost_eur:.2f} EUR.",
               entity_type="request", entity_id=rid, event_key=f"approval-step:{rid}:Manager")
    recalc(db)
    db.commit()
    return {"request_id": rid, "state": "Pending", "current_stage": "Manager",
            "stages": ["Manager", "Training"] + (["Finance"] if cost_eur > 0 else [])}


def decide_request(db: Session, user: UserSession, request_id: str, decision: str, comment: str | None = None) -> dict[str, Any]:
    if decision not in {"Approved", "Rejected"}:
        _bad("decision must be Approved or Rejected")
    world = state.get_world(db)
    req = db.get(RequestRow, request_id)
    if not req:
        _bad("unknown request", 404)
    st = world.request_states.get(request_id)
    if not st or st["state"] != "Pending":
        _bad(f"request is {st['state'] if st else 'unknown'}; no further decision possible", 409)
    stage = st["current_stage"]
    if user.role != stage:
        _bad(f"current stage is {stage}; {user.role} cannot act now", 403)
    requester = world.pop.person_by_email(req.email)
    if stage == "Manager":
        if not requester or not is_direct_report(world, user.person_id, requester.person_id):
            _bad("only the requester's direct manager can decide the Manager stage", 403)
    elif user.email.lower() not in approver_emails(db, stage):
        _bad(f"{user.email} is not a configured {stage} approver", 403)
    seq = len(st["decided"]) + 1
    aid = f"AP{request_id}-{seq}-{uuid.uuid4().hex[:4]}"
    db.add(ApprovalRow(approval_id=aid, request_id=request_id, sequence=seq, role=stage, decision=decision,
                       decision_date=world.ref, actor_email=user.email, comment=comment, source="app"))
    audit_user(db, user, f"request.{decision.lower()}", entity_type="request", entity_id=request_id, subject_email=req.email,
               before={"state": "Pending", "stage": stage}, after={"decision": decision, "stage": stage, "comment": comment})
    db.flush()
    new_state = derive_request_states([_req_engine(req)], _approvals_engine(db, request_id))[request_id]
    title = req.title or req.course_id or request_id
    if new_state["state"] == "Rejected":
        notify(db, recipient_email=req.email, recipient_role="Employee", kind="request_rejected",
               title=f"Request rejected: {title}", body=f"Rejected at {stage} stage. {comment or ''}".strip(),
               entity_type="request", entity_id=request_id, event_key=f"decision:{request_id}:{stage}:Rejected")
    elif new_state["state"] == "Approved":
        notify(db, recipient_email=req.email, recipient_role="Employee", kind="request_approved",
               title=f"Request approved: {title}", body="All applicable approval stages completed.",
               entity_type="request", entity_id=request_id, event_key=f"decision:{request_id}:final:Approved")
        if req.item_type == "course" and req.course_id and requester:
            course = db.get(CatalogueCourse, req.course_id)
            if course:
                _create_assignment(db, world, user, requester, course, "Approved Request", None, request_id=request_id)
    else:
        nxt = new_state["current_stage"]
        for email, role in stage_recipients(db, world, req, nxt):
            notify(db, recipient_email=email, recipient_role=role, kind="approval_pending",
                   title=f"Approval needed: {title}", body=f"Request {request_id} approved by {stage}; now at {nxt} stage.",
                   entity_type="request", entity_id=request_id, event_key=f"approval-step:{request_id}:{nxt}")
    recalc(db)
    db.commit()
    return {"request_id": request_id, **new_state}


def _req_engine(r: RequestRow):
    from ..engine.inputs import Request

    return Request(request_id=r.request_id, email=r.email, course_id=r.course_id, request_date=r.request_date,
                   cost_eur=r.cost_eur or 0.0, currency=r.currency, seed_state=r.seed_state, justification=r.justification)


def _approvals_engine(db: Session, request_id: str):
    from ..engine.inputs import Approval

    return [Approval(approval_id=a.approval_id, request_id=a.request_id, sequence=a.sequence, role=a.role,
                     decision=a.decision, decision_date=a.decision_date, actor_email=a.actor_email)
            for a in db.scalars(select(ApprovalRow).where(ApprovalRow.request_id == request_id))]


def set_approvers(db: Session, user: UserSession, role: str, emails: list[str]) -> dict[str, Any]:
    if role not in {"Training", "Finance"}:
        _bad("approver identities are configured for the Training and Finance stages (Manager = direct HR manager)")
    world = state.get_world(db)
    clean_emails = []
    for e in emails:
        p = world.pop.person_by_email(e)
        if not p or not p.active_on(world.ref):
            _bad(f"{e} is not an active employee")
        clean_emails.append(p.email.lower())
    if not clean_emails:
        _bad("at least one approver is required")
    before = sorted(approver_emails(db, role))
    for a in db.scalars(select(ApproverIdentity).where(ApproverIdentity.role == role)):
        db.delete(a)
    for e in sorted(set(clean_emails)):
        db.add(ApproverIdentity(role=role, email=e))
    audit_user(db, user, "config.approvers", entity_type="approvers", entity_id=role, before=before, after=sorted(set(clean_emails)))
    db.commit()
    return {"role": role, "approvers": sorted(set(clean_emails))}


# ------------------------------------------------------------------------------------------
# Certifications (AT08)
# ------------------------------------------------------------------------------------------

def register_certification(db: Session, user: UserSession | None, *, email: str, name: str, issuer: str, obtained: str | None,
                           expiry: str | None, role_relevant: bool, evidence_ref: str, cost_eur: float = 0.0,
                           renews_cert_id: str | None = None, cert_id: str | None = None, source: str = "app",
                           commit: bool = True) -> CertificationRow:
    world = state.get_world(db)
    if not (name or "").strip() or not (issuer or "").strip():
        _bad("name and issuer are required")
    if not (evidence_ref or "").strip():
        _bad("an evidence reference is required")
    ob, ex = to_date(obtained), to_date(expiry)
    if not ob or not ex:
        _bad("obtained and expiry dates are required (yyyy-mm-dd)")
    if ex < ob:
        _bad("expiry date is before obtained date")
    p = world.pop.person_by_email(email)
    if not p:
        _bad("unknown employee", 404)
    if renews_cert_id:
        prev = db.get(CertificationRow, renews_cert_id)
        if not prev or world.pop.person_by_email(prev.email) is not p:
            _bad("a renewal must link to one of the employee's own certifications")
    cid = cert_id or state.next_id(db, "certification", "CERT", 1001, 4)
    row = CertificationRow(cert_id=cid, email=p.email, name=name.strip(), issuer=issuer.strip(), obtained=ob, expiry=ex,
                           role_relevant=bool(role_relevant), validation_state="Pending", evidence_ref=evidence_ref.strip(),
                           cost_eur=float(cost_eur or 0), renews_cert_id=renews_cert_id, source=source)
    db.add(row)
    db.flush()
    audit_user(db, user, "certification.registered", entity_type="certification", entity_id=cid, subject_email=p.email,
               after={"name": name, "issuer": issuer, "obtained": ob, "expiry": ex, "role_relevant": role_relevant,
                      "evidence_ref": evidence_ref, "cost_eur": cost_eur, "renews": renews_cert_id})
    if (cost_eur or 0) > 0 and user is not None:
        db.flush()
        res = submit_request(db, user, course_id=None, cost_eur=float(cost_eur), duration_hours=None,
                             justification=f"Paid certification {name} ({issuer})", item_type="certification",
                             certification_id=cid, title=f"Certification: {name}")
        row.request_id = res["request_id"]
    if commit:
        recalc(db)
        db.commit()
    return row


def validate_certification(db: Session, user: UserSession | None, cert_id: str, decision: str = "Validated",
                           commit: bool = True, seed: bool = False) -> CertificationRow:
    if decision not in {"Validated", "Rejected"}:
        _bad("decision must be Validated or Rejected")
    row = db.get(CertificationRow, cert_id)
    if not row:
        _bad("unknown certification", 404)
    if row.validation_state != "Pending":
        _bad(f"certification already {row.validation_state}", 409)
    world = state.get_world(db)
    before = {"validation_state": row.validation_state}
    row.validation_state = decision
    row.validated_at = None if seed else world.ref
    row.validated_by = user.email if user else "seed"
    audit_user(db, user, f"certification.{decision.lower()}", entity_type="certification", entity_id=cert_id,
               subject_email=row.email, before=before,
               after={"validation_state": decision, "validated_at": row.validated_at, "renews": row.renews_cert_id})
    if not seed:
        notify(db, recipient_email=row.email, recipient_role="Employee", kind=f"certification_{decision.lower()}",
               title=f"Certification {decision.lower()}: {row.name}", body=f"Expiry {row.expiry.isoformat() if row.expiry else 'n/a'}.",
               entity_type="certification", entity_id=cert_id, event_key=f"certification:{cert_id}:{decision}")
    if commit:
        recalc(db)
        db.commit()
    return row


# ------------------------------------------------------------------------------------------
# Catalogue (AT10)
# ------------------------------------------------------------------------------------------

URL_RE = re.compile(r"^https?://[^\s/$.?#].[^\s]*$", re.IGNORECASE)
COURSE_FIELDS = ("title", "description", "category", "duration_hours", "cost_eur", "provider", "external_url", "provider_content_id")


def _validate_course(d: dict[str, Any], active: bool) -> None:
    if not (d.get("title") or "").strip():
        _bad("title is required")
    if not (d.get("category") or "").strip():
        _bad("category is required")
    if d.get("duration_hours") is not None and float(d["duration_hours"]) < 0:
        _bad("duration must be >= 0 hours")
    if d.get("cost_eur") is None or float(d["cost_eur"]) < 0:
        _bad("cost in EUR is required and must be >= 0")
    if active:
        if not (d.get("provider") or "").strip():
            _bad("an active entry requires a provider")
        if not URL_RE.match((d.get("external_url") or "").strip()):
            _bad("an active entry requires a valid external URL (http/https)")


def create_course(db: Session, user: UserSession, data: dict[str, Any]) -> CatalogueCourse:
    d = {k: data.get(k) for k in COURSE_FIELDS}
    _validate_course(d, True)
    ids = [c for c in db.scalars(select(CatalogueCourse.course_id)) if re.match(r"^C\d+$", c)]
    nxt = max((int(c[1:]) for c in ids), default=0) + 1
    cid = f"C{nxt:05d}"
    row = CatalogueCourse(course_id=cid, provider=d["provider"].strip(), provider_content_id=(d.get("provider_content_id") or cid),
                          title=d["title"].strip(), description=(d.get("description") or "").strip(), category=d["category"].strip(),
                          duration_hours=float(d["duration_hours"]) if d.get("duration_hours") not in (None, "") else None,
                          cost_eur=float(d["cost_eur"]), active=True, external_url=d["external_url"].strip(),
                          url_provenance="Entered by Training", source="app", updated_by=user.email)
    db.add(row)
    audit_user(db, user, "catalogue.created", entity_type="course", entity_id=cid, after=d)
    recalc(db)
    db.commit()
    return row


def update_course(db: Session, user: UserSession, course_id: str, patch: dict[str, Any]) -> CatalogueCourse:
    row = _course(db, course_id)
    before = {k: getattr(row, k) for k in COURSE_FIELDS}
    merged = {**before, **{k: v for k, v in patch.items() if k in COURSE_FIELDS}}
    _validate_course(merged, row.active)
    for k in COURSE_FIELDS:
        if k in patch:
            v = patch[k]
            if k in ("duration_hours", "cost_eur") and v not in (None, ""):
                v = float(v)
            setattr(row, k, v)
    row.updated_at, row.updated_by = utcnow(), user.email
    after = {k: getattr(row, k) for k in COURSE_FIELDS}
    audit_user(db, user, "catalogue.updated", entity_type="course", entity_id=course_id,
               before={k: v for k, v in before.items() if before[k] != after[k]},
               after={k: v for k, v in after.items() if before[k] != after[k]})
    recalc(db)
    db.commit()
    return row


def set_course_active(db: Session, user: UserSession, course_id: str, active: bool) -> CatalogueCourse:
    row = _course(db, course_id)
    if active:
        _validate_course({k: getattr(row, k) for k in COURSE_FIELDS}, True)
    before = row.active
    row.active, row.updated_at, row.updated_by = active, utcnow(), user.email
    audit_user(db, user, "catalogue.activated" if active else "catalogue.deactivated", entity_type="course",
               entity_id=course_id, before={"active": before}, after={"active": active},
               details={"note": "existing mandatory obligations keep their target dates and compliance impact"})
    recalc(db)
    db.commit()
    return row


# ------------------------------------------------------------------------------------------
# Parameters (AT05)
# ------------------------------------------------------------------------------------------

def update_params(db: Session, user: UserSession, patch: dict[str, Any]) -> dict[str, Any]:
    current = state.get_params(db)
    allowed = {p["key"] for p in EDITABLE_PARAMS}
    unknown = [k for k in patch if k not in allowed]
    if unknown:
        _bad(f"not editable: {unknown}")
    merged = current.to_dict()
    merged.update(patch)
    try:
        new = EngineParams.from_dict(merged)
    except (TypeError, ValueError) as exc:
        _bad(f"invalid parameter value: {exc}")
    for k in ("warning_window_short_days", "warning_window_long_days", "certification_warning_days", "initial_deadline_days_default"):
        if getattr(new, k) < 0:
            _bad(f"{k} must be >= 0")
    if new.interval_end and new.interval_end < new.interval_start:
        _bad("interval end is before interval start")
    before, after = current.to_dict(), new.to_dict()
    changed = {k: (before.get(k), after.get(k)) for k in after if before.get(k) != after.get(k)}
    state.save_params(db, new, user.email)
    audit_user(db, user, "config.updated", entity_type="parameters", entity_id="engine_params",
               before={k: v[0] for k, v in changed.items()}, after={k: v[1] for k, v in changed.items()})
    world = recalc(db)
    db.commit()
    return {"changed": sorted(changed), "reference_date": world.ref.isoformat()}


def restore_defaults(db: Session, user: UserSession) -> dict[str, Any]:
    current = state.get_params(db).to_dict()
    defaults = EngineParams().to_dict()
    changed = {k: (current.get(k), defaults.get(k)) for k in defaults if current.get(k) != defaults.get(k)}
    state.save_params(db, EngineParams(), user.email)
    audit_user(db, user, "config.restored_defaults", entity_type="parameters", entity_id="engine_params",
               before={k: v[0] for k, v in changed.items()}, after={k: v[1] for k, v in changed.items()})
    recalc(db)
    db.commit()
    return {"changed": sorted(changed)}


# ------------------------------------------------------------------------------------------
# Manager reminder (AT07)
# ------------------------------------------------------------------------------------------

def send_reminder(db: Session, user: UserSession, person_id: str, message: str | None) -> dict[str, Any]:
    world = state.get_world(db)
    if not is_direct_report(world, user.person_id, person_id):
        _bad("reminders can only be sent to your direct reports", 403)
    p = _person(world, person_id)
    rid = uuid.uuid4().hex[:10]
    obls = [o for o in world.compliance.obligations_of(person_id) if o.compliance in ("At Risk", "Non-Compliant")]
    body = message or (f"Reminder from {user.name}: {len(obls)} obligation(s) need attention." if obls
                       else f"Reminder from {user.name} about your training plan.")
    notify(db, recipient_email=p.email, recipient_role="Employee", kind="manager_reminder", title="Reminder from your manager",
           body=body, entity_type="person", entity_id=person_id, event_key=f"reminder:{rid}")
    audit_user(db, user, "reminder.sent", entity_type="person", entity_id=person_id, subject_email=p.email,
               after={"message": body, "open_risks": [o.key for o in obls]})
    db.commit()
    return {"sent_to": p.full_name, "reminder_id": rid}
