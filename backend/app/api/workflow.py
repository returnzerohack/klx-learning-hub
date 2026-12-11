"""Assignments, enrolment, catalogue, requests/approvals, certifications, reminders and
notifications (FD 2.1, 2.6, 2.8, 2.9, 2.10)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db.models import ApprovalRow, AssignmentRow, CatalogueCourse, CertificationRow, Notification, RequestRow, utcnow
from ..db.session import get_db
from ..engine.world import World
from ..security import UserSession, approver_emails, current_user, is_direct_report, require
from ..services import workflows as wfs
from ..services.state import get_world
from .common import emails_of, page, world_dep
from .people import cert_dict

router = APIRouter(prefix="/api", tags=["workflow"])


# ----------------------------------------------------------------------------- catalogue
class CourseIn(BaseModel):
    title: str
    description: str = ""
    category: str
    duration_hours: float | None = None
    cost_eur: float = 0.0
    provider: str
    external_url: str
    provider_content_id: str | None = None


class CoursePatch(BaseModel):
    title: str | None = None
    description: str | None = None
    category: str | None = None
    duration_hours: float | None = None
    cost_eur: float | None = None
    provider: str | None = None
    external_url: str | None = None


def course_out(c: CatalogueCourse) -> dict[str, Any]:
    return {k: getattr(c, k) for k in ("course_id", "provider", "provider_content_id", "title", "description", "category",
                                         "duration_hours", "cost_eur", "active", "external_url", "url_provenance", "source")}


@router.get("/catalogue")
def catalogue(q: str | None = None, provider: str | None = None, category: str | None = None, active: bool | None = None,
              free: bool | None = None, limit: int = Query(50, le=500), offset: int = 0, db: Session = Depends(get_db),
              user: UserSession = Depends(current_user)):
    rows = list(db.scalars(select(CatalogueCourse).order_by(CatalogueCourse.course_id)))
    ql = (q or "").strip().lower()
    out = []
    for c in rows:
        if provider and c.provider != provider:
            continue
        if category and c.category != category:
            continue
        if active is not None and bool(c.active) != active:
            continue
        if free is not None and ((c.cost_eur or 0) == 0) != free:
            continue
        if ql and not any(ql in (v or "").lower() for v in (c.title, c.description, c.provider, c.category, c.provider_content_id, c.course_id)):
            continue
        out.append(course_out(c))
    return page(out, limit, offset)


@router.post("/catalogue")
def create_course(body: CourseIn, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return course_out(wfs.create_course(db, user, body.model_dump()))


@router.patch("/catalogue/{course_id}")
def patch_course(course_id: str, body: CoursePatch, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return course_out(wfs.update_course(db, user, course_id, body.model_dump(exclude_unset=True)))


@router.post("/catalogue/{course_id}/deactivate")
def deactivate(course_id: str, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return course_out(wfs.set_course_active(db, user, course_id, False))


@router.post("/catalogue/{course_id}/activate")
def activate(course_id: str, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return course_out(wfs.set_course_active(db, user, course_id, True))


@router.get("/catalogue/{course_id}/obligations")
def course_obligations(course_id: str, user: UserSession = Depends(require("Training")), world: World = Depends(world_dep)):
    rows = [o.to_public() | {"person": world.pop.persons[o.person_id].full_name}
            for o in world.compliance.obligations.values() if o.course_id == course_id]
    return {"course_id": course_id, "obligations": rows[:500], "total": len(rows)}


# ----------------------------------------------------------------------------- assignments
class BulkAssignIn(BaseModel):
    course_id: str
    type: str = "Mandatory"
    target_date: str | None = None
    person_ids: list[str] | None = None
    bus: list[str] | None = None
    teams: list[str] | None = None
    roles: list[str] | None = None


class ManagerAssignIn(BaseModel):
    person_id: str
    course_id: str
    type: str = "Recommendation"
    target_date: str | None = None


@router.post("/assignments/bulk")
def bulk_assign(body: BulkAssignIn, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return wfs.bulk_assign(db, user, **body.model_dump())


@router.post("/assignments")
def manager_assign(body: ManagerAssignIn, user: UserSession = Depends(require("Manager")), db: Session = Depends(get_db)):
    return wfs.manager_assign(db, user, **body.model_dump())


@router.get("/assignments")
def list_assignments(person_id: str | None = None, type: str | None = None, user: UserSession = Depends(current_user),
                     db: Session = Depends(get_db)):
    world = get_world(db)
    if user.role == "Finance":
        raise HTTPException(403, "no access")
    if user.role == "Employee":
        emails = {user.email.lower()}
    elif user.role == "Manager":
        emails = emails_of(world, [p.person_id for p in world.pop.direct_reports(user.person_id)])
    else:
        emails = None
    if person_id:
        p = world.pop.persons.get(person_id)
        if not p or (emails is not None and p.email.lower() not in emails):
            raise HTTPException(403, "not authorized for this employee")
        emails = {p.email.lower()}
    q = select(AssignmentRow).order_by(AssignmentRow.created_at.desc(), AssignmentRow.assignment_id)
    rows = []
    for a in db.scalars(q):
        if emails is not None and a.email.lower() not in emails:
            continue
        if type and a.type != type:
            continue
        c = world.wf.catalogue.get(a.course_id)
        p = world.pop.person_by_email(a.email)
        rows.append({"assignment_id": a.assignment_id, "person_id": p.person_id if p else None, "name": p.full_name if p else a.email,
                     "course_id": a.course_id, "title": c.title if c else a.course_id, "type": a.type, "status": a.status,
                     "assigned_date": a.assigned_date.isoformat() if a.assigned_date else None,
                     "target_date": a.target_date.isoformat() if a.target_date else None,
                     "assigned_by": a.assigned_by, "assigned_by_role": a.assigned_by_role, "source": a.source,
                     "batch_ref": a.batch_ref})
        if len(rows) >= 1000:
            break
    return rows


class AcceptIn(BaseModel):
    assignment_ids: list[str] | None = None


@router.post("/recommendations/accept")
def accept(body: AcceptIn, user: UserSession = Depends(require("Employee")), db: Session = Depends(get_db)):
    return wfs.accept_recommendations(db, user, body.assignment_ids)


class EnrolIn(BaseModel):
    course_id: str


@router.post("/enrolments")
def enrol(body: EnrolIn, user: UserSession = Depends(require("Employee")), db: Session = Depends(get_db)):
    return wfs.self_enrol(db, user, body.course_id)


# ----------------------------------------------------------------------------- requests / approvals
class RequestIn(BaseModel):
    course_id: str
    cost_eur: float = Field(ge=0)
    duration_hours: float | None = None
    justification: str
    cost_centre: str | None = None


class DecisionIn(BaseModel):
    decision: str
    comment: str | None = None


def _request_out(db: Session, world: World, r: RequestRow) -> dict[str, Any]:
    st = world.request_states.get(r.request_id, {})
    p = world.pop.person_by_email(r.email)
    c = world.wf.catalogue.get(r.course_id or "")
    decisions = [{"sequence": a.sequence, "role": a.role, "decision": a.decision,
                  "decision_date": a.decision_date.isoformat() if a.decision_date else None,
                  "actor": a.actor_email or f"{a.role} (seeded history: role only)", "comment": a.comment}
                 for a in db.scalars(select(ApprovalRow).where(ApprovalRow.request_id == r.request_id).order_by(ApprovalRow.sequence))]
    return {"request_id": r.request_id, "requester": p.full_name if p else r.email, "requester_person_id": p.person_id if p else None,
            "item_type": r.item_type, "course_id": r.course_id, "certification_id": r.certification_id,
            "title": r.title or (c.title if c else r.course_id), "cost_eur": r.cost_eur, "currency": r.currency,
            "duration_hours": r.duration_hours if r.duration_hours is not None else (c.duration_hours if c else None),
            "justification": r.justification, "cost_centre": r.cost_centre,
            "request_date": r.request_date.isoformat() if r.request_date else None, "paid": (r.cost_eur or 0) > 0,
            "state": st.get("state"), "current_stage": st.get("current_stage"), "stages": st.get("stages"),
            "decided": st.get("decided"), "decisions": decisions, "source": r.source}


@router.get("/requests")
def list_requests(state_filter: str | None = Query(None, alias="state"), actionable: bool = False,
                  user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    world = get_world(db)
    out = []
    reports = {p.email.lower() for p in world.pop.direct_reports(user.person_id)} if user.role == "Manager" else set()
    is_approver = user.email.lower() in approver_emails(db, user.role) if user.role in ("Training", "Finance") else False
    for r in db.scalars(select(RequestRow).order_by(RequestRow.request_id)):
        st = world.request_states.get(r.request_id, {})
        if user.role == "Employee" and r.email.lower() != user.email.lower():
            continue
        if user.role == "Manager" and r.email.lower() not in reports:
            continue
        if user.role == "Finance":
            if (r.cost_eur or 0) <= 0:
                continue
            if st.get("current_stage") != "Finance" and "Finance" not in (st.get("decided") or []):
                continue
        if state_filter and st.get("state") != state_filter:
            continue
        if actionable:
            if st.get("state") != "Pending" or st.get("current_stage") != user.role:
                continue
            if user.role in ("Training", "Finance") and not is_approver:
                continue
        out.append(_request_out(db, world, r))
    return out


@router.post("/requests")
def submit(body: RequestIn, user: UserSession = Depends(require("Employee")), db: Session = Depends(get_db)):
    return wfs.submit_request(db, user, **body.model_dump())


@router.post("/requests/{request_id}/decision")
def decide(request_id: str, body: DecisionIn, user: UserSession = Depends(require("Manager", "Training", "Finance")),
           db: Session = Depends(get_db)):
    return wfs.decide_request(db, user, request_id, body.decision, body.comment)


@router.get("/approvers")
def get_approvers(user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    return {"Manager": "the requester's direct manager in the current HR hierarchy",
            "Training": sorted(approver_emails(db, "Training")), "Finance": sorted(approver_emails(db, "Finance")),
            "sequence": ["Manager", "Training", "Finance (paid requests only)"]}


class ApproversIn(BaseModel):
    role: str
    emails: list[str]


@router.put("/approvers")
def put_approvers(body: ApproversIn, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return wfs.set_approvers(db, user, body.role, body.emails)


# ----------------------------------------------------------------------------- certifications
class CertIn(BaseModel):
    name: str
    issuer: str
    obtained: str
    expiry: str
    role_relevant: bool
    evidence_ref: str
    cost_eur: float = Field(0, ge=0)
    renews_cert_id: str | None = None


class CertDecisionIn(BaseModel):
    decision: str = "Validated"


@router.get("/certifications")
def list_certs(state_filter: str | None = Query(None, alias="state"), user: UserSession = Depends(current_user),
               db: Session = Depends(get_db)):
    world = get_world(db)
    if user.role == "Finance":
        raise HTTPException(403, "no access")
    q = select(CertificationRow).order_by(CertificationRow.cert_id)
    if user.role == "Employee":
        q = q.where(CertificationRow.email == user.email)
    elif user.role == "Manager":
        emails = list(emails_of(world, [p.person_id for p in world.pop.direct_reports(user.person_id)]))
        q = q.where(or_(*[CertificationRow.email == e for e in emails])) if emails else q.where(CertificationRow.cert_id == "")
    out = []
    for c in db.scalars(q):
        if state_filter and c.validation_state != state_filter:
            continue
        d = cert_dict(c, world)
        p = world.pop.person_by_email(c.email)
        d["name_person"] = p.full_name if p else c.email
        out.append(d)
    return out


@router.post("/certifications")
def register(body: CertIn, user: UserSession = Depends(require("Employee")), db: Session = Depends(get_db)):
    row = wfs.register_certification(db, user, email=user.email, **body.model_dump())
    return cert_dict(row, get_world(db))


@router.post("/certifications/{cert_id}/validate")
def validate(cert_id: str, body: CertDecisionIn, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    row = wfs.validate_certification(db, user, cert_id, body.decision)
    return cert_dict(row, get_world(db))


# ----------------------------------------------------------------------------- reminders / notifications
class ReminderIn(BaseModel):
    person_id: str
    message: str | None = None


@router.post("/reminders")
def remind(body: ReminderIn, user: UserSession = Depends(require("Manager")), db: Session = Depends(get_db)):
    world = get_world(db)
    if not is_direct_report(world, user.person_id, body.person_id):
        raise HTTPException(403, "reminders can only be sent to your direct reports")
    return wfs.send_reminder(db, user, body.person_id, body.message)


@router.get("/notifications")
def notifications(unread: bool = False, limit: int = Query(100, le=500), user: UserSession = Depends(current_user),
                  db: Session = Depends(get_db)):
    q = (select(Notification).where(Notification.recipient_email == user.email.lower(), Notification.recipient_role == user.role)
         .order_by(Notification.created_at.desc(), Notification.id.desc()))
    rows = [n for n in db.scalars(q) if not (unread and n.read_at)]
    return {"unread": sum(1 for n in rows if not n.read_at),
            "items": [{"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "entity_type": n.entity_type,
                       "entity_id": n.entity_id, "created_at": n.created_at.isoformat(), "read": bool(n.read_at)}
                      for n in rows[:limit]]}


@router.post("/notifications/{nid}/read")
def mark_read(nid: int, user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    n = db.get(Notification, nid)
    if not n or n.recipient_email != user.email.lower() or n.recipient_role != user.role:
        raise HTTPException(404, "unknown notification")
    n.read_at = n.read_at or utcnow()
    db.commit()
    return {"ok": True}


@router.post("/notifications/read-all")
def mark_all(user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    for n in db.scalars(select(Notification).where(Notification.recipient_email == user.email.lower(),
                                                   Notification.recipient_role == user.role, Notification.read_at.is_(None))):
        n.read_at = utcnow()
    db.commit()
    return {"ok": True}
