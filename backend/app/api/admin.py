"""Training administration: parameters, imports, IFCAM synchronization, audit trail,
diagnostics and learning-path definitions (FD 2.2, 2.3, 2.5, 2.14, 2.17)."""
from __future__ import annotations

import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db.models import (AuditEvent, IfcamChange, IfcamRun, ImportBatch, ImportDiagnostic, LearningPathRow,
                         PathAssignmentRow, PathModuleRow, Setting)
from ..db.session import get_db
from ..engine.params import EDITABLE_PARAMS
from ..engine.world import World
from ..hardening import read_upload
from ..security import UserSession, current_user, require
from ..services import state
from ..services import workflows as wfs
from ..services.audit import audit_user
from ..services.ifcam_service import run_sync
from ..services.imports import PROVIDER_FILES, ImportErrorBadFile, import_all_from_data_dir, import_provider_file, prepare_upload
from ..settings import settings
from .common import csv_response, emails_of, page, world_dep

router = APIRouter(prefix="/api", tags=["admin"])


# ----------------------------------------------------------------------------- parameters
@router.get("/settings")
def get_settings(user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    p = state.get_params(db)
    row = db.get(Setting, "engine_params")
    return {"values": p.to_dict(), "editable": EDITABLE_PARAMS, "can_edit": user.role == "Training",
            "updated_by": row.updated_by if row else None, "updated_at": row.updated_at.isoformat() if row else None,
            "fixed": {"approval_sequence": ["Manager", "Training", "Finance (paid only)"],
                      "ifcam_output_columns": "28 canonical columns, fixed order"}}


@router.put("/settings")
def put_settings(body: dict[str, Any], user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return wfs.update_params(db, user, body)


@router.post("/settings/restore-defaults")
def restore_defaults(user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return wfs.restore_defaults(db, user)


# ----------------------------------------------------------------------------- imports
def _batch_out(b: ImportBatch) -> dict[str, Any]:
    return {"id": b.id, "provider": b.provider, "file_name": b.file_name, "sha256": b.file_sha256[:16],
            "started_at": b.started_at.isoformat(), "actor": b.actor_email or "System (initial load)",
            "rows_read": b.rows_read, "rows_inserted": b.rows_inserted, "rows_duplicate": b.rows_duplicate,
            "rows_error": b.rows_error}


@router.get("/imports")
def imports(user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    batches = [_batch_out(b) for b in db.scalars(select(ImportBatch).order_by(ImportBatch.id.desc()))]
    totals = dict(db.execute(select(ImportDiagnostic.code, func.count()).group_by(ImportDiagnostic.code)).all())
    return {"batches": batches, "diagnostic_counts": totals}


@router.post("/imports/reimport")
def reimport(user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    """Re-imports the supplied provider files from the data folder (AT02 idempotency demo)."""
    world = state.get_world(db)
    batches = import_all_from_data_dir(db, settings.data_dir, actor_email=user.email, actor_role=user.role,
                                       resolver=lambda e: world.pop.resolve(e).status)
    wfs.recalc(db)
    db.commit()
    return [_batch_out(b) for b in batches]


@router.post("/imports/upload")
async def upload(provider: str = Form(...), file: UploadFile = File(...), user: UserSession = Depends(require("Training")),
                 db: Session = Depends(get_db)):
    if provider not in PROVIDER_FILES:
        raise HTTPException(400, f"provider must be one of {list(PROVIDER_FILES)}")
    data = await read_upload(file, allowed=())
    with tempfile.TemporaryDirectory() as tmp:
        world = state.get_world(db)
        try:
            path = prepare_upload(Path(tmp), file.filename, data, provider)
            b = import_provider_file(db, provider, path, actor_email=user.email, actor_role=user.role,
                                     resolver=lambda e: world.pop.resolve(e).status)
        except ImportErrorBadFile as exc:
            raise HTTPException(400, str(exc)) from exc
    wfs.recalc(db)
    db.commit()
    return _batch_out(b)


@router.get("/imports/diagnostics")
def import_diagnostics(batch_id: int | None = None, code: str | None = None, limit: int = Query(200, le=5000), offset: int = 0,
                       user: UserSession = Depends(require("Training")), db: Session = Depends(get_db), world: World = Depends(world_dep)):
    q = select(ImportDiagnostic).order_by(ImportDiagnostic.id)
    if batch_id:
        q = q.where(ImportDiagnostic.batch_id == batch_id)
    if code:
        q = q.where(ImportDiagnostic.code == code)
    rows = [{"id": d.id, "batch_id": d.batch_id, "provider": d.provider, "source_file": d.source_file, "source_row": d.source_row,
             "severity": d.severity, "code": d.code, "message": d.message} for d in db.scalars(q)]
    return {**page(rows, limit, offset), "engine_diagnostics": world.activity_diagnostics[:500],
            "population_diagnostics": world.pop.diagnostics, "movements": world.pop.movement_log}


@router.get("/data/inventory")
def inventory(user: UserSession = Depends(require("Training")), world: World = Depends(world_dep)):
    return world.sources.inventory()


# ----------------------------------------------------------------------------- IFCAM
def _run_out(r: IfcamRun, full: bool = False) -> dict[str, Any]:
    d = {"id": r.id, "run_at": r.run_at.isoformat(), "actor": r.actor_email or "System (baseline)",
         "reference_date": r.reference_date.isoformat(), "stats": r.stats, "directory_sha256": r.directory_sha256,
         "report_sha256": r.report_sha256}
    if full:
        d.update(exceptions=r.exceptions, normalization=r.normalization)
    return d


@router.post("/ifcam/sync")
def ifcam_sync(user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    world = state.get_world(db)
    run = run_sync(db, world, actor_email=user.email, actor_role=user.role)
    db.commit()
    prev = db.scalars(select(IfcamRun).where(IfcamRun.id != run.id).order_by(IfcamRun.id.desc())).first()
    out = _run_out(run, full=True)
    out["identical_to_previous_run"] = bool(prev and prev.directory_sha256 == run.directory_sha256
                                            and prev.report_sha256 == run.report_sha256)
    return out


@router.get("/ifcam/runs")
def ifcam_runs(user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return [_run_out(r) for r in db.scalars(select(IfcamRun).order_by(IfcamRun.id.desc()))]


def _run(db: Session, run_id: int | str) -> IfcamRun:
    if run_id == "latest":
        r = db.scalars(select(IfcamRun).order_by(IfcamRun.id.desc())).first()
    else:
        r = db.get(IfcamRun, int(run_id))
    if not r:
        raise HTTPException(404, "unknown IFCAM run")
    return r


@router.get("/ifcam/runs/{run_id}")
def ifcam_run(run_id: str, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    return _run_out(_run(db, run_id), full=True)


@router.get("/ifcam/runs/{run_id}/changes")
def ifcam_changes(run_id: str, action: str | None = None, field: str | None = None, q: str | None = None,
                  limit: int = Query(100, le=5000), offset: int = 0, user: UserSession = Depends(require("Training")),
                  db: Session = Depends(get_db)):
    r = _run(db, run_id)
    stmt = select(IfcamChange).where(IfcamChange.run_id == r.id).order_by(IfcamChange.id)
    if action:
        stmt = stmt.where(IfcamChange.action == action)
    if field:
        stmt = stmt.where(IfcamChange.field == field)
    if q:
        stmt = stmt.where(or_(IfcamChange.external_id.contains(q), IfcamChange.before.contains(q), IfcamChange.after.contains(q)))
    rows = [{"external_id": c.external_id, "action": c.action, "field": c.field, "before": c.before, "after": c.after,
             "trace": c.trace} for c in db.scalars(stmt)]
    return page(rows, limit, offset)


@router.get("/ifcam/runs/{run_id}/files/{kind}")
def ifcam_file(run_id: str, kind: str, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    r = _run(db, run_id)
    stamp = r.reference_date.strftime("%Y%m%d")
    files = {"directory": (r.directory_csv, f"IFCAM_Directory_{stamp}.csv"),
             "change-report": (r.report_csv, f"IFCAM_Change_Report_{stamp}.csv"),
             "exceptions": (r.exceptions_csv, f"IFCAM_Exceptions_{stamp}.csv")}
    if kind not in files:
        raise HTTPException(404, "unknown file")
    audit_user(db, user, "ifcam.file_downloaded", entity_type="ifcam_run", entity_id=str(r.id), details={"file": kind})
    db.commit()
    return csv_response(*files[kind])


@router.get("/ifcam/trace")
def ifcam_trace(external_id: str, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db),
                world: World = Depends(world_dep)):
    r = _run(db, "latest")
    changes = [{"action": c.action, "field": c.field, "before": c.before, "after": c.after, "trace": c.trace}
               for c in db.scalars(select(IfcamChange).where(IfcamChange.run_id == r.id, IfcamChange.external_id == external_id))]
    row = next((x.values for x in world.ifcam.rows if x.values["ExternalId"] == external_id), None)
    return {"external_id": external_id, "run_id": r.id, "current_row": row, "changes": changes,
            "status": "exported" if row else ("removed" if any(c["action"] == "Removed" for c in changes) else "not in export")}


# ----------------------------------------------------------------------------- audit
@router.get("/audit")
def audit_trail(action: str | None = None, entity_type: str | None = None, entity_id: str | None = None,
                limit: int = Query(200, le=2000), offset: int = 0, user: UserSession = Depends(current_user),
                db: Session = Depends(get_db), world: World = Depends(world_dep)):
    q = select(AuditEvent).order_by(AuditEvent.id.desc())
    if action:
        q = q.where(AuditEvent.action.startswith(action))
    if entity_type:
        q = q.where(AuditEvent.entity_type == entity_type)
    if entity_id:
        q = q.where(AuditEvent.entity_id == entity_id)
    if user.role != "Training":
        own = user.email.lower()
        subjects = {own}
        if user.role == "Manager":
            subjects |= emails_of(world, [p.person_id for p in world.pop.direct_reports(user.person_id)])
        cond = [AuditEvent.actor_email == user.email]
        if user.role in ("Employee", "Manager"):
            cond.append(AuditEvent.subject_email.in_(list(subjects)))
        q = q.where(or_(*cond))
    rows = list(db.scalars(q.offset(offset).limit(limit)))
    return {"items": [{"id": e.id, "ts": e.ts.isoformat(), "actor": e.actor_email or "System", "actor_role": e.actor_role,
                       "action": e.action, "entity_type": e.entity_type, "entity_id": e.entity_id, "subject": e.subject_email,
                       "before": e.before, "after": e.after, "source_file": e.source_file, "source_row": e.source_row,
                       "details": e.details} for e in rows], "limit": limit, "offset": offset}


# ----------------------------------------------------------------------------- learning paths (definitions)
class PathModuleIn(BaseModel):
    module_id: str
    course_id: str
    mandatory: bool = True


class PathIn(BaseModel):
    path_id: str
    name: str
    modules: list[PathModuleIn] = []
    assign_person_ids: list[str] = []
    target_date: str | None = None


@router.post("/paths")
def create_path(body: PathIn, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    world = state.get_world(db)
    if db.get(LearningPathRow, body.path_id):
        raise HTTPException(409, "path id already exists")
    db.add(LearningPathRow(path_id=body.path_id, name=body.name, source="app"))
    for i, m in enumerate(body.modules, start=1):
        if m.course_id not in world.wf.catalogue:
            raise HTTPException(400, f"unknown course {m.course_id}")
        db.add(PathModuleRow(path_id=body.path_id, path_name=body.name, module_id=m.module_id, course_id=m.course_id,
                             mandatory=m.mandatory, sequence=i))
    from ..engine.util import to_date

    for n, pid in enumerate(body.assign_person_ids, start=1):
        p = world.pop.persons.get(pid)
        if not p:
            raise HTTPException(404, f"unknown person {pid}")
        db.add(PathAssignmentRow(path_assignment_id=f"{body.path_id}-A{n:03d}", email=p.email, path_id=body.path_id,
                                 assigned_date=world.ref, target_date=to_date(body.target_date)))
    mandatory = sum(1 for m in body.modules if m.mandatory)
    audit_user(db, user, "path.created", entity_type="learning_path", entity_id=body.path_id,
               after={"name": body.name, "modules": [m.model_dump() for m in body.modules], "assigned": body.assign_person_ids},
               details={"validation_error": None if mandatory else "path has no mandatory modules; progress is N/A"})
    wfs.recalc(db)
    db.commit()
    return {"path_id": body.path_id, "mandatory_modules": mandatory,
            "validation_error": None if mandatory else "path has no mandatory modules; progress is N/A"}
