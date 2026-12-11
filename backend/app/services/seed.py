"""Initialization (FD 4.1 step 1): load every supplied dataset into a clean database,
apply defaults and effective movements once, compute the baseline WITHOUT retrospective
notifications, run the IFCAM synchronization and save baseline outputs + a snapshot."""
from __future__ import annotations

import base64
import gzip
import json
from datetime import date, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from ..db import session as dbs
from ..db.models import (ApprovalRow, ApproverIdentity, AssignmentRow, Base, CatalogueCourse, LearningPathRow,
                         MovementApplied, PathAssignmentRow, PathModuleRow, PiforMappingRow, PlatformAccessRow, RequestRow)
from ..engine import inputs as fx
from ..engine.params import EngineParams
from ..engine.util import clean, parse_bool
from ..security import DEMO_SESSIONS
from ..settings import settings
from . import state
from .audit import audit
from .exports import write_baseline
from .ifcam_service import run_sync
from .imports import import_all_from_data_dir
from .notify import sync_status_transitions
from .workflows import register_certification, validate_certification


def initialize(write_outputs: bool = True, snapshot_name: str | None = "baseline") -> dict[str, Any]:
    state.invalidate()
    dbs.drop_all()
    dbs.create_all()
    db = dbs.SessionLocal()
    try:
        summary = _seed(db)
        db.commit()
        state.bump(db)
        world = state.get_world(db)
        sync_status_transitions(db, world, notify_changes=False)  # baseline: no retrospective notifications
        run = run_sync(db, world, actor_email=None, actor_role="System", write_files=write_outputs)
        state.set_state(db, "initialized", {"at": datetime.utcnow().isoformat(timespec="seconds"),
                                            "reference_date": world.ref.isoformat(), "baseline_ifcam_run": run.id})
        db.commit()
        if write_outputs:
            files = write_baseline(world, settings.outputs_dir / "baseline")
            summary["baseline_files"] = files
        summary["ifcam"] = run.stats
        summary["compliance"] = {"obligations": len(world.compliance.obligations),
                                 "active_employees": len(world.compliance.employees)}
    finally:
        db.close()
    if snapshot_name:
        summary["snapshot"] = str(save_snapshot(snapshot_name))
    return summary


def _seed(db: Session) -> dict[str, Any]:
    params = EngineParams()
    state.save_params(db, params, "system")
    src = state.sources()
    audit(db, actor_email=None, actor_role="System", action="config.initialized", entity_type="parameters",
          entity_id="engine_params", after=params.to_dict())

    raw_cat = {clean(r["CourseID"]): r for r in src["catalogue"]}
    for c in fx.catalogue_from(src).values():
        db.add(CatalogueCourse(course_id=c.course_id, provider=c.provider, provider_content_id=c.provider_content_id,
                               title=c.title, description=c.description, category=c.category, duration_hours=c.duration_hours,
                               cost_eur=c.cost_eur, active=c.active, external_url=c.external_url,
                               url_provenance=clean(raw_cat[c.course_id].get("URLProvenance")), source="seed"))
    for a in fx.assignments_from(src):
        db.add(AssignmentRow(assignment_id=a.assignment_id, email=a.email, course_id=a.course_id, type=a.type,
                             assigned_date=a.assigned_date, target_date=a.target_date, status="Active", source="seed"))
    for r in fx.requests_from(src):
        db.add(RequestRow(request_id=r.request_id, email=r.email, course_id=r.course_id, request_date=r.request_date,
                          cost_eur=r.cost_eur, currency=r.currency, seed_state=r.seed_state, justification=r.justification,
                          title=None, source="seed"))
    for a in fx.approvals_from(src):
        db.add(ApprovalRow(approval_id=a.approval_id, request_id=a.request_id, sequence=a.sequence, role=a.role,
                           decision=a.decision, decision_date=a.decision_date, actor_email=None, source="seed"))
    for a in fx.access_from(src):
        db.add(PlatformAccessRow(access_id=a.access_id, email=a.email, provider=a.provider, state=a.state,
                                 renewal_date=a.renewal_date))
    mods, pas = fx.paths_from(src)
    for pid, name in sorted({m.path_id: m.path_name for m in mods}.items()):
        db.add(LearningPathRow(path_id=pid, name=name, source="seed"))
    for m in mods:
        db.add(PathModuleRow(path_id=m.path_id, path_name=m.path_name, module_id=m.module_id, course_id=m.course_id,
                             mandatory=m.mandatory, sequence=m.sequence))
    for p in pas:
        db.add(PathAssignmentRow(path_assignment_id=p.path_assignment_id, email=p.email, path_id=p.path_id,
                                 assigned_date=p.assigned_date, target_date=p.target_date))
    for m in fx.mapping_from(src, params.initial_deadline_days_default).values():
        db.add(PiforMappingRow(code=m.code, course_id=m.course_id, provider_content_id=m.provider_content_id,
                               initial_deadline_days=m.initial_deadline_days))
    for role in ("Training", "Finance"):
        db.add(ApproverIdentity(role=role, email=DEMO_SESSIONS[role].lower()))
    db.flush()

    world = state.get_world(db)  # population only is needed below (state version "0")
    # certifications go through the same domain behaviour as application registration/validation
    for r in src["certifications"]:
        cid = clean(r["CertificationID"])
        register_certification(db, None, email=clean(r["EmployeeEmail"]), name=clean(r["Name"]), issuer=clean(r["Issuer"]),
                               obtained=clean(r["ObtainedDate"]), expiry=clean(r["ExpirationDate"]),
                               role_relevant=parse_bool(r.get("RoleRelevant")) is True, evidence_ref=clean(r["EvidenceReference"]),
                               cost_eur=float(clean(r.get("CostEUR")) or 0), cert_id=cid, source="seed", commit=False)
        st = clean(r.get("ValidationState"))
        if st in ("Validated", "Rejected"):
            validate_certification(db, None, cid, st, commit=False, seed=True)

    batches = import_all_from_data_dir(db, settings.data_dir, actor_email=None, actor_role="System",
                                       resolver=lambda e: world.pop.resolve(e).status)
    for m in world.pop.movement_log:
        if m.get("status") != "applied" or db.get(MovementApplied, m["movement_id"]):
            continue
        p = world.pop.persons.get(m.get("person_id", ""))
        db.add(MovementApplied(movement_id=m["movement_id"], scenario=m["scenario"], person_email=p.email if p else None,
                               effective_date=date.fromisoformat(m["effective_date"]) if m.get("effective_date") else None))
        audit(db, actor_email=None, actor_role="System", action="movement.applied", entity_type="movement",
              entity_id=m["movement_id"], subject_email=p.email if p else None, before=m.get("before"), after=m.get("after"),
              source_file=m.get("source_file"), source_row=m.get("source_row"),
              details={"scenario": m["scenario"], "external_id_before": m.get("external_id_before"),
                       "before_mismatches": m.get("before_mismatches")})
    return {"imports": [{"provider": b.provider, "file": b.file_name, "read": b.rows_read, "inserted": b.rows_inserted,
                         "duplicates": b.rows_duplicate} for b in batches],
            "movements_applied": [m["movement_id"] for m in world.pop.movement_log if m.get("status") == "applied"]}


# ------------------------------------------------------------------------------------------
# Logical snapshots (portable across SQLite and PostgreSQL) for FD 4.1 isolation/restore
# ------------------------------------------------------------------------------------------

def _enc(v: Any) -> Any:
    if isinstance(v, (bytes, bytearray)):
        return {"__b64__": base64.b64encode(bytes(v)).decode()}
    if isinstance(v, datetime):
        return {"__dt__": v.isoformat()}
    if isinstance(v, date):
        return {"__d__": v.isoformat()}
    return v


def _dec(v: Any) -> Any:
    if isinstance(v, dict):
        if "__b64__" in v:
            return base64.b64decode(v["__b64__"])
        if "__dt__" in v:
            return datetime.fromisoformat(v["__dt__"])
        if "__d__" in v:
            return date.fromisoformat(v["__d__"])
    return v


def save_snapshot(name: str) -> Path:
    path = settings.snapshots_dir / f"{name}.json.gz"
    path.parent.mkdir(parents=True, exist_ok=True)
    engine = dbs.configure()
    data: dict[str, list[dict[str, Any]]] = {}
    with engine.connect() as conn:
        for t in Base.metadata.sorted_tables:
            data[t.name] = [{k: _enc(v) for k, v in row._mapping.items()} for row in conn.execute(select(t))]
    with gzip.open(path, "wt", encoding="utf-8") as fh:
        json.dump({"tables": data, "saved_at": datetime.utcnow().isoformat()}, fh)
    return path


def restore_snapshot(name: str, url: str | None = None) -> dict[str, int]:
    path = settings.snapshots_dir / f"{name}.json.gz"
    if not path.exists():
        raise FileNotFoundError(f"snapshot {path} not found; run 'python -m app.cli init' first")
    with gzip.open(path, "rt", encoding="utf-8") as fh:
        payload = json.load(fh)
    if url:
        dbs.configure(url)
    state.invalidate()
    dbs.create_all()
    engine = dbs.configure()
    counts = {}
    with engine.begin() as conn:
        for t in reversed(Base.metadata.sorted_tables):
            conn.execute(delete(t))
        for t in Base.metadata.sorted_tables:
            rows = [{k: _dec(v) for k, v in r.items()} for r in payload["tables"].get(t.name, [])]
            if rows:
                conn.execute(insert(t), rows)
            counts[t.name] = len(rows)
    _reset_sequences(engine)
    state.invalidate()
    return counts


def _reset_sequences(engine) -> None:
    if engine.dialect.name != "postgresql":
        return
    from sqlalchemy import Integer, text

    with engine.begin() as conn:
        for t in Base.metadata.sorted_tables:
            for col in t.columns:
                if col.primary_key and isinstance(col.type, Integer) and col.autoincrement:
                    conn.execute(text(f"SELECT setval(pg_get_serial_sequence('{t.name}', '{col.name}'), "
                                      f"COALESCE((SELECT MAX({col.name}) FROM {t.name}), 0) + 1, false)"))
