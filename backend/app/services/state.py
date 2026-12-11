"""Bridges the database and the deterministic engine. Every mutation bumps a state
version; the calculated World is cached per (database, version) so all dashboards,
exports and AI answers read the very same results."""
from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import (ApprovalRow, AssignmentRow, CatalogueCourse, CertificationRow, LearningActivityRow,
                         LearningPathRow, PathAssignmentRow, PathModuleRow, PiforMappingRow, PlatformAccessRow, RequestRow,
                         Setting, SystemState)
from ..db.session import current_url
from ..engine.activity import normalize
from ..engine.inputs import (Approval, Assignment, Certification, Course, PathAssignment, PathModule, PiforMapping,
                             PlatformAccess, Request, WorkflowState)
from ..engine.params import EngineParams
from ..engine.sources import RawSources
from ..engine.world import World, build_world
from ..settings import settings

_lock = threading.RLock()
_sources: dict[str, RawSources] = {}
_world_cache: dict[tuple[str, str], World] = {}


def sources() -> RawSources:
    key = str(settings.data_dir)
    with _lock:
        if key not in _sources:
            _sources[key] = RawSources(Path(settings.data_dir))
        return _sources[key]


def get_state(db: Session, key: str, default: Any = None) -> Any:
    row = db.get(SystemState, key)
    return row.value if row else default


def set_state(db: Session, key: str, value: Any) -> None:
    row = db.get(SystemState, key)
    if row:
        row.value = value
    else:
        db.add(SystemState(key=key, value=value))
    db.flush()


def version(db: Session) -> str:
    return str(get_state(db, "state_version", "0") or "0")


def bump(db: Session) -> str:
    """New random version token: a rolled-back transaction can never alias a cached World."""
    import uuid

    v = uuid.uuid4().hex
    set_state(db, "state_version", v)
    db.flush()
    return v


def next_id(db: Session, kind: str, prefix: str, start: int, width: int) -> str:
    n = int(get_state(db, f"seq_{kind}", start - 1) or (start - 1)) + 1
    set_state(db, f"seq_{kind}", n)
    return f"{prefix}{n:0{width}d}"


def get_params(db: Session) -> EngineParams:
    row = db.get(Setting, "engine_params")
    return EngineParams.from_dict(row.value if row else None)


def save_params(db: Session, params: EngineParams, actor: str | None) -> None:
    from ..db.models import utcnow

    row = db.get(Setting, "engine_params")
    if row:
        row.value, row.updated_by, row.updated_at = params.to_dict(), actor, utcnow()
    else:
        db.add(Setting(key="engine_params", value=params.to_dict(), updated_by=actor))


def load_workflow(db: Session) -> WorkflowState:
    cat = {c.course_id: Course(course_id=c.course_id, provider=c.provider, provider_content_id=c.provider_content_id,
                               title=c.title, description=c.description or "", category=c.category or "",
                               duration_hours=c.duration_hours, cost_eur=c.cost_eur or 0.0, active=bool(c.active),
                               external_url=c.external_url or "")
           for c in db.scalars(select(CatalogueCourse))}
    assignments = [Assignment(assignment_id=a.assignment_id, email=a.email, course_id=a.course_id, type=a.type,
                              assigned_date=a.assigned_date, target_date=a.target_date, status=a.status,
                              assigned_by=a.assigned_by, source=a.source)
                   for a in db.scalars(select(AssignmentRow).order_by(AssignmentRow.assignment_id))]
    certs = [Certification(cert_id=c.cert_id, email=c.email, name=c.name, issuer=c.issuer, obtained=c.obtained,
                           expiry=c.expiry, role_relevant=bool(c.role_relevant), validation_state=c.validation_state,
                           evidence_ref=c.evidence_ref, cost_eur=c.cost_eur or 0.0, renews_cert_id=c.renews_cert_id,
                           validated_at=c.validated_at, created_at=c.created_at.date() if c.created_at else None)
             for c in db.scalars(select(CertificationRow).order_by(CertificationRow.cert_id))]
    reqs = [Request(request_id=r.request_id, email=r.email, course_id=r.course_id, request_date=r.request_date,
                    cost_eur=r.cost_eur or 0.0, currency=r.currency, seed_state=r.seed_state, justification=r.justification,
                    cost_centre=r.cost_centre, item_type=r.item_type, certification_id=r.certification_id,
                    duration_hours=r.duration_hours)
            for r in db.scalars(select(RequestRow).order_by(RequestRow.request_id))]
    apps = [Approval(approval_id=a.approval_id, request_id=a.request_id, sequence=a.sequence, role=a.role,
                     decision=a.decision, decision_date=a.decision_date, actor_email=a.actor_email)
            for a in db.scalars(select(ApprovalRow).order_by(ApprovalRow.request_id, ApprovalRow.sequence))]
    access = [PlatformAccess(access_id=a.access_id, email=a.email, provider=a.provider, state=a.state,
                             renewal_date=a.renewal_date) for a in db.scalars(select(PlatformAccessRow))]
    mods = [PathModule(path_id=m.path_id, path_name=m.path_name, module_id=m.module_id, course_id=m.course_id,
                       mandatory=bool(m.mandatory), sequence=m.sequence) for m in db.scalars(select(PathModuleRow))]
    pas = [PathAssignment(path_assignment_id=p.path_assignment_id, email=p.email, path_id=p.path_id,
                          assigned_date=p.assigned_date, target_date=p.target_date)
           for p in db.scalars(select(PathAssignmentRow).order_by(PathAssignmentRow.path_assignment_id))]
    mapping = {m.code: PiforMapping(code=m.code, course_id=m.course_id, provider_content_id=m.provider_content_id,
                                    initial_deadline_days=m.initial_deadline_days) for m in db.scalars(select(PiforMappingRow))}
    paths = {p.path_id: p.name for p in db.scalars(select(LearningPathRow).order_by(LearningPathRow.path_id))}
    acts = []
    for r in db.scalars(select(LearningActivityRow).order_by(LearningActivityRow.id)):
        rec = normalize(r.provider, r.raw, r.source_file)
        rec.import_id = r.id
        acts.append(rec)
    return WorkflowState(catalogue=cat, assignments=assignments, certifications=certs, requests=reqs, approvals=apps,
                         access=access, path_modules=mods, path_assignments=pas, pifor_mapping=mapping, activities=acts,
                         paths=paths)


def get_world(db: Session) -> World:
    key = (current_url(), version(db))
    with _lock:
        w = _world_cache.get(key)
        if w is not None:
            return w
    params = get_params(db)
    w = build_world(sources(), load_workflow(db), params)
    with _lock:
        # keep the cache small
        for k in [k for k in _world_cache if k[0] == key[0] and k[1] != key[1]]:
            _world_cache.pop(k, None)
        _world_cache[key] = w
    return w


def invalidate() -> None:
    with _lock:
        _world_cache.clear()
