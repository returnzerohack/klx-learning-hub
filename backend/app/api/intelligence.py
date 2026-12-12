"""Compliance intelligence, remediation plans, data-source overview, import preview and
recommendations (UI brief v2). Additive endpoints: every value comes from the shared World
and every endpoint re-applies the session scope (FD 2.7, 2.13, 2.14, 2.15)."""
from __future__ import annotations

import hashlib
import tempfile
import uuid
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..ai.guardrails import sanitize_payload
from ..ai.tools import Toolbox
from ..db.models import ImportBatch, ImportDiagnostic, LearningActivityRow
from ..db.session import get_db
from ..engine.activity import normalize
from ..engine.kpis import provider_coverage
from ..engine.sources import PROVIDER_SOURCES, SOURCE_PATTERNS
from ..engine.util import clean, csv_text, read_csv, row_fingerprint
from ..engine.world import World
from ..hardening import read_upload
from ..security import UserSession, current_user, learning_scope, require
from ..services import forecast as fc
from ..services import state
from ..services import workflows as wfs
from ..services.audit import audit_user
from ..services.imports import PROVIDER_FILES, REQUIRED_HEADERS, ImportErrorBadFile, prepare_upload
from ..services.notify import notify
from .common import csv_response, page, scoped_filter, world_dep

router = APIRouter(prefix="/api", tags=["intelligence"])

RECIPIENT_PREVIEW = 300


def _scope_info(world: World, user: UserSession, ids: set[str], **filters: Any) -> dict[str, Any]:
    return {"role": user.role, "employees": len(ids), "company": learning_scope(world, user) is None,
            "filters": {k: v for k, v in filters.items() if v}}


# ----------------------------------------------------------------------------- compliance trend / forecast
@router.get("/compliance/trend")
def compliance_trend(bu: str | None = None, category: str | None = None, back: int = Query(12, ge=1, le=36),
                     forward: int = Query(3, ge=0, le=12), user: UserSession = Depends(current_user),
                     world: World = Depends(world_dep)):
    ids = scoped_filter(world, user, bu=bu, category=category)
    return {**fc.trend(world, ids, back=back, forward=forward), "completions": fc.completions_by_month(world, ids),
            "scope": _scope_info(world, user, ids, bu=bu, category=category)}


@router.get("/compliance/forecast")
def compliance_forecast(bu: str | None = None, category: str | None = None, user: UserSession = Depends(current_user),
                        world: World = Depends(world_dep)):
    ids = scoped_filter(world, user, bu=bu, category=category)
    return {**fc.summary(world, ids), "scope": _scope_info(world, user, ids, bu=bu, category=category)}


SORTS = {
    "deadline": lambda r: (r["days_to_deadline"], r["name"]),
    "risk": lambda r: (fc.RISK_ORDER.index(r["risk"]), r["days_to_deadline"]),
    "name": lambda r: (r["name"], r["days_to_deadline"]),
    "estimate": lambda r: ((r["on_time_estimate"] or {}).get("probability") if r["on_time_estimate"] else 2.0, r["days_to_deadline"]),
}


def _risk_query(world: World, user: UserSession, view: str, bu: str | None, manager: str | None, status: str | None,
                risk: str | None, kind: str | None, window: int | None, q: str | None, category: str | None):
    ids = scoped_filter(world, user, category=category)
    rows = fc.risk_rows(world, ids, horizon=max(90, window or 0))
    base = fc.filter_rows(rows, view=view)
    filtered = fc.filter_rows(base, bu=bu, manager=manager, status=status, risk=risk, kind=kind, window=window, q=q, view="all")
    return ids, base, filtered


@router.get("/compliance/risks")
def compliance_risks(view: str = Query("upcoming", pattern="^(upcoming|overdue|all)$"), bu: str | None = None,
                     manager: str | None = None, status: str | None = None, risk: str | None = None,
                     kind: str | None = None, window: int | None = Query(None, ge=0, le=365), q: str | None = None,
                     category: str | None = None, sort: str = "risk", desc: bool = False,
                     limit: int = Query(50, le=500), offset: int = 0, user: UserSession = Depends(current_user),
                     world: World = Depends(world_dep)):
    ids, base, rows = _risk_query(world, user, view, bu, manager, status, risk, kind, window, q, category)
    rows = sorted(rows, key=SORTS.get(sort, SORTS["risk"]), reverse=desc)
    managers = sorted({(r["manager_id"], r["manager"]) for r in base if r["manager_id"]}, key=lambda m: m[1] or "")
    return {**page(rows, limit, offset),
            "facets": {"risk": dict(Counter(r["risk"] for r in base)), "compliance": dict(Counter(r["compliance"] for r in base)),
                       "kind": dict(Counter(r["kind"] for r in base)), "bu": dict(Counter(r["bu"] for r in base))},
            "managers": [{"id": m[0], "name": m[1]} for m in managers],
            "employees_in_view": len({r["person_id"] for r in rows}),
            "scope": _scope_info(world, user, ids, bu=bu, manager=manager, status=status, risk=risk, kind=kind, window=window)}


@router.get("/compliance/risks.csv")
def compliance_risks_csv(view: str = Query("upcoming", pattern="^(upcoming|overdue|all)$"), bu: str | None = None,
                         manager: str | None = None, status: str | None = None, risk: str | None = None,
                         kind: str | None = None, window: int | None = Query(None, ge=0, le=365), q: str | None = None,
                         category: str | None = None, user: UserSession = Depends(current_user),
                         world: World = Depends(world_dep), db: Session = Depends(get_db)):
    ids, _, rows = _risk_query(world, user, view, bu, manager, status, risk, kind, window, q, category)
    cols = ["PersonId", "Code", "PrimaryBU", "ManagerPersonId", "Obligation", "Type", "Source", "Deadline", "DaysToDeadline",
            "ComplianceStatus", "RiskLevel", "OnTimeEstimate", "EstimateSample", "RecommendedAction"]
    out = []
    for r in rows:
        est = r["on_time_estimate"] or {}
        out.append([r["person_id"], world.pop.persons[r["person_id"]].code, r["bu"], r["manager_id"] or "", r["title"], r["kind"],
                    r["source_type"], r["target_date"], str(r["days_to_deadline"]), r["compliance"], r["risk"],
                    "" if est.get("probability") is None else f"{est['probability'] * 100:.1f}%", str(est.get("sample") or ""),
                    r["action"]])
    data = csv_text(cols, out, ",")
    audit_user(db, user, "export.downloaded", entity_type="export", entity_id="risk_register",
               details={"scope": "company" if learning_scope(world, user) is None else f"{len(ids)} employees",
                        "rows": len(out), "view": view, "bytes": len(data)})
    db.commit()
    return csv_response(data, f"klx_risk_register_{world.ref.strftime('%Y%m%d')}.csv")


# ----------------------------------------------------------------------------- remediation plan
def _trim(p: dict[str, Any]) -> dict[str, Any]:
    for a in p["actions"]:
        a["recipients_truncated"] = len(a["recipients"]) > RECIPIENT_PREVIEW
        a["recipients"] = a["recipients"][:RECIPIENT_PREVIEW]
    return p


@router.get("/compliance/plan")
def remediation_plan(horizon: int = Query(30, ge=1, le=365), user: UserSession = Depends(current_user),
                     world: World = Depends(world_dep)):
    ids = scoped_filter(world, user)
    return _trim(fc.plan(world, user.role, ids, horizon))


class ApproveIn(BaseModel):
    action_id: str
    horizon: int = Field(30, ge=1, le=365)
    person_ids: list[str] | None = None
    note: str | None = Field(None, max_length=500)


@router.post("/compliance/plan/approve")
def approve_plan(body: ApproveIn, user: UserSession = Depends(require("Manager", "Training")), db: Session = Depends(get_db)):
    world = state.get_world(db)
    ids = scoped_filter(world, user)
    p = fc.plan(world, user.role, ids, body.horizon)
    action = next((a for a in p["actions"] if a["id"] == body.action_id), None)
    if action is None:
        raise HTTPException(400, "this action is not part of the current plan for your role and scope")
    recipients = action["recipients"]
    if body.person_ids is not None:
        wanted = set(body.person_ids)
        recipients = [r for r in recipients if r["person_id"] in wanted]
    if not recipients:
        raise HTTPException(400, "no recipient selected")
    plan_id = uuid.uuid4().hex[:12]
    executed: list[str] = []
    skipped: list[dict[str, str]] = []
    if body.action_id == "remind_reports":
        for r in recipients:
            wfs.send_reminder(db, user, r["person_id"], body.note)
            executed.append(r["name"])
    elif body.action_id == "notify_managers":
        by_mgr: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for r in recipients:
            if r["manager_id"]:
                by_mgr[r["manager_id"]].append(r)
            else:
                skipped.append({"name": r["name"], "reason": "no active manager in the HR hierarchy"})
        for mid, rs in sorted(by_mgr.items()):
            m = world.pop.persons[mid]
            names = ", ".join(x["name"] for x in rs[:8]) + (f" and {len(rs) - 8} more" if len(rs) > 8 else "")
            body_txt = (f"{len(rs)} of your direct reports have mandatory training overdue or due within {body.horizon} days: {names}. "
                        f"Requested by {user.name} (Training)." + (f" Note: {body.note}" if body.note else ""))
            notify(db, recipient_email=m.email, recipient_role="Manager", kind="compliance_escalation",
                   title="Compliance follow-up for your team", body=body_txt, entity_type="person", entity_id=mid,
                   event_key=f"escalation:{plan_id}:{mid}")
            executed.append(m.full_name)
    elif body.action_id == "notify_cert_holders":
        wanted = {r["person_id"] for r in recipients}
        for r in fc.risk_rows(world, ids, horizon=body.horizon):
            if r["kind"] != "certification" or r["person_id"] not in wanted:
                continue
            if r["risk"] != "Critical" and r["days_to_deadline"] > body.horizon:
                continue
            p_ = world.pop.persons[r["person_id"]]
            verb = "expired on" if r["risk"] == "Critical" else "expires on"
            notify(db, recipient_email=p_.email, recipient_role="Employee", kind="certification_renewal",
                   title=f"Renew {r['title']}",
                   body=(f"Your certification {verb} {r['target_date']}. Register the renewal in Certifications so Training can "
                         f"validate it. Requested by {user.name} (Training)." + (f" Note: {body.note}" if body.note else "")),
                   entity_type="obligation", entity_id=r["key"], event_key=f"renewal:{plan_id}:{r['key']}")
            executed.append(r["name"])
    else:
        raise HTTPException(400, "unknown action")
    audit_user(db, user, "remediation.approved", entity_type="compliance_plan", entity_id=plan_id,
               after={"action": body.action_id, "horizon_days": body.horizon, "label": action["label"],
                      "employees": [r["person_id"] for r in recipients][:500], "executed": len(executed),
                      "skipped": len(skipped)},
               details={"note": body.note, "reference_date": world.ref.isoformat()})
    db.commit()
    return {"plan_id": plan_id, "action_id": body.action_id, "executed": len(executed), "recipients": executed[:50],
            "skipped": skipped[:50], "message": f"{len(executed)} notification(s) created and the approval was recorded in the audit trail."}


# ----------------------------------------------------------------------------- data sources overview
LABELS = {
    "hr": "HR employees (KLx360)", "ifcam_extract": "IFCAM training extract", "linkedin": "LinkedIn Learning",
    "pluralsight": "Pluralsight", "previous_directory": "Previous IFCAM directory", "structure": "IFCAM structure referential",
    "pifor_list": "PIFOR training list", "ifcam_spec": "IFCAM column specification", "certifications": "Certifications",
    "contract_history": "Contract history", "movements": "Employee movements", "path_assignments": "Learning path assignments",
    "learning_paths": "Learning paths", "pifor_mapping": "PIFOR course mapping", "platform_access": "Platform access",
    "supplementary": "Supplementary learning activity", "approvals": "Training approvals", "assignments": "Training assignments",
    "catalogue": "Training catalogue", "requests": "Training requests",
}
REFERENCE_KEYS = ["ifcam_extract", "ifcam_spec", "pifor_list", "hr", "linkedin", "pluralsight", "structure", "previous_directory"]


@router.get("/data/sources")
def data_sources(user: UserSession = Depends(require("Training")), world: World = Depends(world_dep), db: Session = Depends(get_db)):
    inv = {s["key"]: s for s in world.sources.inventory()}
    last: dict[str, ImportBatch] = {}
    for b in db.scalars(select(ImportBatch).order_by(ImportBatch.id)):
        last[b.provider] = b
    diag: dict[str, Counter] = defaultdict(Counter)
    for prov, sev, n in db.execute(select(ImportDiagnostic.provider, ImportDiagnostic.severity, func.count())
                                   .group_by(ImportDiagnostic.provider, ImportDiagnostic.severity)).all():
        diag[prov][sev] += n
    cov = {c["provider"]: c for c in provider_coverage(world.wf.activities)}
    init = state.get_state(db, "initialized") or {}
    out = []
    for key in SOURCE_PATTERNS:
        s = inv.get(key, {"key": key, "file": None, "records": 0, "fields": 0, "status": "missing"})
        prov = PROVIDER_SOURCES.get(key)
        item: dict[str, Any] = {"key": key, "label": LABELS.get(key, key), "group": "reference" if key in REFERENCE_KEYS else "complementary",
                                "file": s.get("file"), "records": s.get("records"), "fields": s.get("fields"), "sha256": s.get("sha256"),
                                "status": "ok" if s.get("status") == "ok" else "missing", "status_detail": s.get("status"),
                                "provider": prov, "loaded_at": init.get("at") if isinstance(init, dict) else None}
        if prov:
            b = last.get(prov)
            c = cov.get(prov, {})
            item.update({
                "last_import": None if not b else {"at": b.started_at.isoformat(), "actor": b.actor_email or "System (initial load)",
                                                    "file": b.file_name, "rows_read": b.rows_read, "inserted": b.rows_inserted,
                                                    "duplicates": b.rows_duplicate, "errors": b.rows_error},
                "issues": {"errors": diag[prov].get("error", 0), "warnings": diag[prov].get("warning", 0)},
                "coverage": {"first": c.get("first_activity"), "last": c.get("last_activity"), "note": c.get("note"),
                             "records": c.get("records"), "undated": c.get("undated")},
                "days_since_last_activity": (world.ref - date.fromisoformat(c["last_activity"])).days if c.get("last_activity") else None,
                "uploadable": True,
            })
        if key == "hr":
            item["issues"] = {"errors": 0, "warnings": len(world.pop.diagnostics)}
            item["active_employees"] = len(world.pop.active_persons())
        out.append(item)
    return {"reference_date": world.ref.isoformat(), "initialized": init, "sources": out,
            "required_headers": REQUIRED_HEADERS}


# ----------------------------------------------------------------------------- import preview (dry run)
@router.post("/imports/preview")
async def import_preview(provider: str = Form(...), file: UploadFile = File(...), user: UserSession = Depends(require("Training")),
                         db: Session = Depends(get_db)):
    """Parses the file with the import code path and reports what an import would do. Writes nothing."""
    if provider not in PROVIDER_FILES:
        raise HTTPException(400, f"provider must be one of {list(PROVIDER_FILES)}")
    data = await read_upload(file, allowed=())
    world = state.get_world(db)
    with tempfile.TemporaryDirectory() as tmp:
        try:
            path = prepare_upload(Path(tmp), file.filename, data, provider)
            table = read_csv(path, delimiter=SOURCE_PATTERNS[PROVIDER_FILES[provider]][2])
        except ImportErrorBadFile as exc:
            raise HTTPException(400, str(exc)) from exc
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(400, f"the file could not be read as {provider} data: {exc}") from exc
    required = REQUIRED_HEADERS[provider]
    missing = [h for h in required if h not in table.headers]
    res: dict[str, Any] = {"provider": provider, "file_name": table.file_name, "bytes": len(data), "rows": len(table),
                           "headers": table.headers, "required_headers": required, "missing_headers": missing,
                           "extra_headers": [h for h in table.headers if h not in required], "ok": not missing}
    if missing:
        res["message"] = "The import would be refused: required headers are missing (FD 3.1 requires the literal supplied headers)."
        return res
    existing = set(db.scalars(select(LearningActivityRow.natural_key).where(LearningActivityRow.provider == provider)))
    seen: Counter = Counter()
    new = dup = 0
    identity: Counter = Counter()
    codes: Counter = Counter()
    sample = []
    for row in table:
        fp = row_fingerprint(provider, table.headers, row)
        seen[fp] += 1
        nk = hashlib.sha1(f"{provider}|{fp}|{seen[fp]}".encode()).hexdigest()
        if nk in existing:
            dup += 1
            continue
        new += 1
        raw = {h: clean(row.get(h)) for h in table.headers}
        raw["__row__"] = row["__row__"]
        rec = normalize(provider, raw, table.file_name)
        st = world.pop.resolve(rec.email_raw).status
        identity[st] += 1
        for d in rec.diagnostics:
            codes[d["code"]] += 1
        if len(sample) < 8:
            sample.append({"source_row": row["__row__"], "identity": st, "content_id": rec.content_id, "title": rec.title,
                           "progress": rec.progress, "completed": rec.completed,
                           "completion_date": rec.completion_date.isoformat() if rec.completion_date else None,
                           "activity_date": rec.activity_date.isoformat() if rec.activity_date else None, "hours": rec.hours})
    res.update({"would_insert": new, "duplicates": dup, "parse_errors": len(table.diagnostics),
                "identity": dict(identity), "diagnostics": dict(codes), "sample": sample,
                "message": ("Nothing new: every row is already loaded (re-imports are idempotent)." if new == 0 else
                            f"{new} new row(s) would be added and {dup} already-loaded row(s) skipped.")})
    return res


# ----------------------------------------------------------------------------- recommendations & catalogue insights
@router.get("/recommendations/me")
def my_recommendations(user: UserSession = Depends(require("Employee")), world: World = Depends(world_dep)):
    return sanitize_payload(Toolbox(world, user).my_recommendations())


@router.get("/catalogue/insights")
def catalogue_insights(user: UserSession = Depends(current_user), world: World = Depends(world_dep)):
    skills = getattr(world, "_course_skills", None)
    if skills is None:
        cat_index = {(c.provider, c.provider_content_id): c.course_id for c in world.wf.catalogue.values()}
        per: dict[str, Counter] = defaultdict(Counter)
        try:
            table = world.sources["linkedin"]
        except Exception:  # noqa: BLE001
            table = []
        for row in table:
            cid = cat_index.get(("LinkedIn", clean(row.get("Content ID")) or ""))
            for s in (clean(row.get("Skills")) or "").split(","):
                if cid and s.strip():
                    per[cid][s.strip()] += 1
        skills = {cid: [s for s, _ in c.most_common(5)] for cid, c in per.items()}
        object.__setattr__(world, "_course_skills", skills)
    mandatory: dict[str, list[str]] = defaultdict(list)
    for m in world.wf.pifor_mapping.values():
        if "PIFOR" not in mandatory[m.course_id]:
            mandatory[m.course_id].append("PIFOR")
    for a in world.wf.assignments:
        if a.type == "Mandatory" and a.status != "Cancelled" and "Assignment" not in mandatory[a.course_id]:
            mandatory[a.course_id].append("Assignment")
    mine = {}
    if user.role == "Employee":
        for o in world.compliance.obligations_of(user.person_id):
            if o.course_id:
                mine[o.course_id] = {"compliance": o.compliance, "training_status": o.training_status,
                                     "target_date": o.target_date.isoformat() if o.target_date else None}
    return {"skills": skills, "skills_source": "LinkedIn Learning activity (Skills column); other providers supply no skills",
            "mandatory": dict(mandatory), "my_obligations": mine}
