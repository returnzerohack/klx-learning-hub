"""Regulatory DNA API. Training administrators manage and validate mappings; managers read their
direct reports' impact and approve published pathways for them. Scope is enforced here, not in the UI."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db.session import get_db
from ..regdna import engine as E
from ..regdna import service as S
from ..security import UserSession, require
from ..services.state import get_world
from .common import csv_response

router = APIRouter(prefix="/api/regdna", tags=["regulatory-dna"])
READ = require("Training", "Manager")
ADMIN = require("Training")


@router.get("/summary")
def summary(user: UserSession = Depends(READ), db: Session = Depends(get_db)):
    return S.summary(db, get_world(db), user)


@router.get("/graph")
def graph(bu: str | None = None, regulation: str | None = None, role: str | None = None, competency: str | None = None,
          drafts: bool = False, user: UserSession = Depends(READ), db: Session = Depends(get_db)):
    world = get_world(db)
    scope = S.scope_of(world, user)
    model = E.load(db, include_drafts=drafts and user.role == "Training")
    a = E.analyze(world, model, scope, bu=bu, regulation=regulation, role=role, competency=competency)
    g = E.graph(world, a)
    filters = E.analyze(world, model, scope)
    g["filters"] = {
        "regulations": [{"id": r.id, "label": r.code, "status": r.review_status} for r in model.regulations.values()],
        "roles": sorted({r for rs in filters.obligation_roles.values() for r in rs}),
        "competencies": [{"id": c, "label": model.competencies[c].name} for c in filters.comp_required],
        "bus": sorted({E.bu_of(world, p) for p in filters.scope_pids}),
    }
    g["metrics"] = a.metrics()
    g["drafts_included"] = model.include_drafts
    return g


@router.get("/node/{node_id:path}")
def node(node_id: str, drafts: bool = False, user: UserSession = Depends(READ), db: Session = Depends(get_db)):
    return S.node_detail(db, get_world(db), user, node_id, drafts)


@router.get("/gaps")
def gaps(competency: str | None = None, regulation: str | None = None, bu: str | None = None, role: str | None = None,
         state: str | None = None, user: UserSession = Depends(READ), db: Session = Depends(get_db)):
    return S.gaps_table(db, get_world(db), user, competency=competency, regulation=regulation, bu=bu, role=role, state_=state)


@router.get("/why/{person_id}/{competency_id}")
def why(person_id: str, competency_id: str, user: UserSession = Depends(READ), db: Session = Depends(get_db)):
    return S.why(db, get_world(db), user, person_id, competency_id)


@router.get("/pifor-codes")
def pifor_codes(user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    from ..regdna.agents import tool_pifor_codes

    return sorted(tool_pifor_codes(get_world(db)).values(), key=lambda x: x["code"])


class ResearchIn(BaseModel):
    code: str


@router.post("/research")
def research(body: ResearchIn, user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    return S.research(db, user, get_world(db), body.code)


@router.post("/documents")
async def upload(file: UploadFile = File(...), code: str | None = Form(None), title: str | None = Form(None),
                 authority: str | None = Form(None), jurisdiction: str | None = Form(None),
                 effective_date: str | None = Form(None), user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    data = await file.read(S.X.MAX_BYTES + 1)
    meta = {k: v for k, v in {"code": code, "title": title, "authority": authority, "jurisdiction": jurisdiction,
                              "effective_date": effective_date}.items() if v}
    return S.ingest(db, user, get_world(db), file.filename or "document", data, meta)


@router.get("/reviews")
def reviews(user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    return S.review_queue(db, get_world(db))


class ReviewIn(BaseModel):
    decision: str
    comment: str | None = None
    edits: dict[str, Any] | None = None


@router.post("/reviews/{entity}/{rid}")
def review(entity: str, rid: str, body: ReviewIn, user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    return S.review(db, user, entity, rid, body.decision, body.comment, body.edits)


class BulkReviewIn(BaseModel):
    items: list[dict[str, str]] = Field(max_length=200)
    decision: str
    comment: str | None = None


@router.post("/reviews/bulk")
def review_bulk(body: BulkReviewIn, user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    done, errors = [], []
    for it in body.items:
        try:
            done.append(S.review(db, user, it["entity"], it["id"], body.decision, body.comment, None))
        except HTTPException as exc:
            db.rollback()
            errors.append({**it, "error": exc.detail})
    return {"done": len(done), "errors": errors}


class ManualRegulationIn(BaseModel):
    code: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=3, max_length=400)
    authority: str | None = None
    jurisdiction: str | None = None
    effective_date: str | None = None
    source_url: str | None = None


@router.post("/regulations")
def add_regulation(body: ManualRegulationIn, user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    out = {"regulation": body.model_dump() | {"source_type": "manual"}, "obligations": [], "competencies": []}
    res = S.persist(db, user, get_world(db), out, provenance="manual")
    S.audit_user(db, user, "regdna.regulation.created", entity_type="regulation", entity_id=res["regulation_id"], after=body.model_dump())
    db.commit()
    return res


class VersionIn(BaseModel):
    notes: str | None = None


@router.post("/versions")
def publish(body: VersionIn, user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    return S.publish(db, user, body.notes)


@router.get("/versions")
def versions(user: UserSession = Depends(READ), db: Session = Depends(get_db)):
    return S.versions(db)


@router.get("/versions/diff")
def diff(a: str, b: str = "current", user: UserSession = Depends(READ), db: Session = Depends(get_db)):
    return S.diff(db, get_world(db), user, a, b)


class PathwayIn(BaseModel):
    regulation_id: str | None = None
    bu: str | None = None
    role: str | None = None


@router.post("/pathways/generate")
def gen_pathway(body: PathwayIn, user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    return S.generate_pathway(db, user, get_world(db), body.regulation_id, body.bu, body.role)


@router.post("/pathways/{pid}/publish")
def pub_pathway(pid: str, user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    return S.publish_pathway(db, user, pid)


@router.post("/pathways/{pid}/reject")
def reject_pathway(pid: str, user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    p = db.get(S.RecommendedLearningPathway, pid) or S._bad("pathway not found", 404)
    if p.status == "published":
        S._bad("a published pathway cannot be rejected")
    p.status = "rejected"
    S.audit_user(db, user, "regdna.pathway.rejected", entity_type="regdna_pathway", entity_id=pid)
    db.commit()
    return {"id": pid, "status": "rejected"}


@router.post("/pathways/{pid}/approve")
def approve_pathway(pid: str, user: UserSession = Depends(require("Manager")), db: Session = Depends(get_db)):
    return S.manager_approve(db, user, get_world(db), pid)


class ReassessIn(BaseModel):
    entity: str
    id: str
    note: str = Field(max_length=1000)


@router.post("/reassessment")
def reassess(body: ReassessIn, user: UserSession = Depends(require("Manager")), db: Session = Depends(get_db)):
    return S.request_reassessment(db, user, body.entity, body.id, body.note)


@router.get("/coverage")
def coverage(user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    return S.coverage(db, get_world(db), user)


@router.get("/training")
def training_view(user: UserSession = Depends(ADMIN), db: Session = Depends(get_db)):
    return S.training_overview(db, get_world(db), user)


@router.get("/team")
def team_view(user: UserSession = Depends(require("Manager")), db: Session = Depends(get_db)):
    return S.manager_overview(db, get_world(db), user)


@router.get("/export.csv")
def export(user: UserSession = Depends(READ), db: Session = Depends(get_db)):
    return csv_response(S.export_csv(db, get_world(db), user), "regulatory-impact.csv")
