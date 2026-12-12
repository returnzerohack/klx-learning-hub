"""People, dashboards, compliance, KPIs, platform access, learning paths and exports.
Every endpoint derives its data scope from the session role (FD 2.7, 2.13, 2.15)."""
from __future__ import annotations

from collections import Counter
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import AssignmentRow, CatalogueCourse, CertificationRow, RequestRow
from ..db.session import get_db
from ..engine.compliance import compliance_rates, rates_by_bu, training_level_rates
from ..engine.kpis import kpi_contributors
from ..engine.util import to_date
from ..engine.world import World
from ..security import UserSession, assert_can_view, current_user, learning_scope, require
from ..services import exports as ex
from ..services.audit import audit_user
from .common import csv_response, filter_people, page, person_brief, scoped_filter, world_dep

router = APIRouter(prefix="/api", tags=["people"])


@router.get("/meta")
def meta(user: UserSession = Depends(current_user), world: World = Depends(world_dep), db: Session = Depends(get_db)):
    from ..ai.llm import llm_status
    from ..services.state import get_state

    return {"reference_date": world.ref.isoformat(), "interval_start": world.params.interval_start.isoformat(),
            "interval_end": world.params.effective_interval_end.isoformat(), "initialized": get_state(db, "initialized"),
            "active_employees": len(world.pop.active_persons()), "llm": llm_status(),
            "sources": world.sources.inventory()}


@router.get("/lookups")
def lookups(user: UserSession = Depends(current_user), world: World = Depends(world_dep)):
    bus = sorted({p.primary_bu for p in world.pop.active_persons() if p.bu_supported})
    teams = sorted({str(p.get("Team")) for p in world.pop.active_persons() if p.get("Team")})
    roles = sorted({p.role for p in world.pop.active_persons() if p.role})
    cats = sorted({c.category for c in world.wf.catalogue.values() if c.category})
    providers = sorted({c.provider for c in world.wf.catalogue.values()})
    return {"bus": bus + ["Unknown"], "teams": teams, "roles": roles, "categories": ["KLx_Int", "KLx_Ext"],
            "course_categories": cats, "providers": providers,
            "statuses": ["Compliant", "At Risk", "Non-Compliant", "Unresolved", "Not Applicable"]}


@router.get("/people")
def people(q: str | None = None, bu: str | None = None, category: str | None = None, status: str | None = None,
           limit: int = Query(50, le=500), offset: int = 0, user: UserSession = Depends(current_user),
           world: World = Depends(world_dep)):
    ids = scoped_filter(world, user, q=q, bu=bu, category=category, status=status)
    items = [person_brief(world, i) for i in sorted(ids, key=lambda x: world.pop.persons[x].full_name)]
    return page(items, limit, offset)


def _assignment_dict(a: AssignmentRow, cat: dict) -> dict:
    c = cat.get(a.course_id)
    return {"assignment_id": a.assignment_id, "course_id": a.course_id, "title": c.title if c else a.course_id,
            "provider": c.provider if c else None, "url": c.external_url if c else None,
            "course_active": c.active if c else None, "type": a.type, "status": a.status,
            "assigned_date": a.assigned_date.isoformat() if a.assigned_date else None,
            "target_date": a.target_date.isoformat() if a.target_date else None, "assigned_by": a.assigned_by,
            "assigned_by_role": a.assigned_by_role, "source": a.source, "request_id": a.request_id}


def cert_dict(c: CertificationRow, world: World) -> dict:
    obl = None
    p = world.pop.person_by_email(c.email)
    if p:
        for o in world.compliance.obligations_of(p.person_id):
            if o.kind == "certification" and (o.cert_id == c.cert_id or f"Certification {c.cert_id}" in o.sources):
                obl = {"key": o.key, "compliance": o.compliance, "counted_cert": o.cert_id, "target_date": o.target_date.isoformat() if o.target_date else None}
    return {"cert_id": c.cert_id, "email": c.email, "person_id": p.person_id if p else None, "name": c.name,
            "issuer": c.issuer, "obtained": c.obtained.isoformat() if c.obtained else None,
            "expiry": c.expiry.isoformat() if c.expiry else None, "role_relevant": c.role_relevant,
            "validation_state": c.validation_state, "evidence_ref": c.evidence_ref, "cost_eur": c.cost_eur,
            "renews_cert_id": c.renews_cert_id, "validated_at": c.validated_at.isoformat() if c.validated_at else None,
            "validated_by": c.validated_by, "request_id": c.request_id, "source": c.source, "obligation": obl,
            "affects_compliance": bool(obl and obl["counted_cert"] == c.cert_id)}


@router.get("/people/{person_id}")
def person_profile(person_id: str, user: UserSession = Depends(current_user), world: World = Depends(world_dep),
                   db: Session = Depends(get_db)):
    if user.role == "Finance":
        raise HTTPException(403, "Finance sessions have no access to learning history")
    if person_id not in world.pop.persons:
        raise HTTPException(404, "unknown person")
    assert_can_view(world, user, person_id)
    p = world.pop.persons[person_id]
    cat = world.wf.catalogue
    asg = [_assignment_dict(a, cat) for a in db.scalars(select(AssignmentRow).where(AssignmentRow.email == p.email)
                                                        .order_by(AssignmentRow.assigned_date, AssignmentRow.assignment_id))]
    certs = [cert_dict(c, world) for c in db.scalars(select(CertificationRow).where(CertificationRow.email == p.email)
                                                     .order_by(CertificationRow.cert_id))]
    reqs = []
    for r in db.scalars(select(RequestRow).where(RequestRow.email == p.email).order_by(RequestRow.request_id)):
        st = world.request_states.get(r.request_id, {})
        reqs.append({"request_id": r.request_id, "course_id": r.course_id, "title": r.title or (cat[r.course_id].title if r.course_id in cat else None),
                     "cost_eur": r.cost_eur, "request_date": r.request_date.isoformat() if r.request_date else None,
                     "state": st.get("state"), "current_stage": st.get("current_stage"), "decided": st.get("decided")})
    acts = sorted(world.activities_of(person_id), key=lambda a: (a.activity_date or world.ref), reverse=True)
    obls = sorted(world.compliance.obligations_of(person_id),
                  key=lambda o: ({"Non-Compliant": 0, "At Risk": 1, "Compliant": 2}[o.compliance], o.target_date or world.ref))
    return {
        "person": {**person_brief(world, person_id), **p.summary()},
        "obligations": [o.to_public() for o in obls],
        "rates": compliance_rates(world.compliance, {person_id}),
        "assignments": [a for a in asg if a["type"] in ("Mandatory", "Voluntary", "Approved Request")],
        "recommendations": [a for a in asg if a["type"] == "Recommendation"],
        "certifications": certs,
        "requests": reqs,
        "platform": world.platform({person_id}).get(person_id, []),
        "paths": world.paths({person_id}),
        "activity": [{**a.to_public(), "status": a.training_status(world.ref)} for a in acts[:200]],
        "activity_total": len(acts),
    }


@router.get("/dashboard/team")
def team_dashboard(user: UserSession = Depends(require("Manager")), world: World = Depends(world_dep)):
    team = world.pop.direct_reports(user.person_id)
    ids = {p.person_id for p in team}
    rows = []
    soon = world.ref + timedelta(days=30)
    upcoming = []
    for p in sorted(team, key=lambda x: x.full_name):
        b = person_brief(world, p.person_id)
        obls = world.compliance.obligations_of(p.person_id)
        b["overdue"] = sum(1 for o in obls if o.compliance == "Non-Compliant")
        b["at_risk"] = sum(1 for o in obls if o.compliance == "At Risk")
        rows.append(b)
        for o in obls:
            if o.training_status != "Completed" and o.target_date and world.ref <= o.target_date <= soon:
                upcoming.append({"person_id": p.person_id, "name": p.full_name, "title": o.title, "target_date": o.target_date.isoformat(),
                                 "compliance": o.compliance, "kind": o.kind})
    upcoming.sort(key=lambda x: x["target_date"])
    return {"manager": user.name, "reference_date": world.ref.isoformat(), "team_size": len(rows),
            "rates": compliance_rates(world.compliance, ids), "members": rows, "upcoming_deadlines": upcoming,
            "kpis": world.kpis(ids)}


@router.get("/dashboard/company")
def company_dashboard(bu: str | None = None, category: str | None = None, user: UserSession = Depends(require("Training")),
                      world: World = Depends(world_dep)):
    ids = set(filter_people(world, None, bu=bu, category=category))
    by_cat = []
    for cat in ("KLx_Int", "KLx_Ext"):
        cids = {i for i in ids if world.pop.persons[i].category == cat}
        by_cat.append({"category": cat, **compliance_rates(world.compliance, cids)})
    return {"reference_date": world.ref.isoformat(), "filters": {"bu": bu, "category": category},
            "rates": compliance_rates(world.compliance, ids), "by_bu": rates_by_bu(world.compliance, world.pop, ids),
            "by_category": by_cat, "training_level": training_level_rates(world.compliance, world.wf.catalogue, ids)[:50]}


@router.get("/compliance/employees")
def compliance_employees(q: str | None = None, bu: str | None = None, category: str | None = None,
                         status: str | None = None, limit: int = Query(100, le=2000), offset: int = 0,
                         user: UserSession = Depends(current_user), world: World = Depends(world_dep)):
    ids = scoped_filter(world, user, q=q, bu=bu, category=category, status=status)
    items = [person_brief(world, i) for i in sorted(ids, key=lambda x: world.pop.persons[x].full_name)]
    return {**page(items, limit, offset), "status_counts": dict(Counter(i["status"] for i in items))}


@router.get("/kpis")
def kpis(bu: str | None = None, category: str | None = None, person_id: str | None = None, start: str | None = None,
         end: str | None = None, user: UserSession = Depends(require("Training", "Manager")), world: World = Depends(world_dep)):
    ids = scoped_filter(world, user, bu=bu, category=category, person_id=person_id)
    k = world.kpis(ids, to_date(start), to_date(end))
    k["scope"] = {"role": user.role, "bu": bu, "category": category, "person_id": person_id, "employees": len(ids)}
    return k


@router.get("/kpis/trace")
def kpi_trace(kpi: str, bu: str | None = None, category: str | None = None, person_id: str | None = None,
              limit: int = Query(200, le=50000), offset: int = 0, user: UserSession = Depends(require("Training", "Manager")),
              world: World = Depends(world_dep)):
    ids = scoped_filter(world, user, bu=bu, category=category, person_id=person_id)
    rows = kpi_contributors(world.pop, world.wf, world.compliance, kpi, world.params.interval_start,
                            world.params.effective_interval_end, ids)
    return page(rows, limit, offset)


@router.get("/platform-access")
def platform_access(person_id: str | None = None, user: UserSession = Depends(current_user), world: World = Depends(world_dep)):
    ids = scoped_filter(world, user, person_id=person_id)
    data = world.platform(ids)
    return [{"person": person_brief(world, pid), "platforms": rows} for pid, rows in sorted(data.items())][:500]


@router.get("/paths")
def paths(user: UserSession = Depends(current_user), world: World = Depends(world_dep)):
    from ..engine.paths import path_definitions

    defs = path_definitions(world.wf.path_modules, world.wf.paths)
    for d in defs.values():
        for m in d["modules"]:
            c = world.wf.catalogue.get(m["course_id"])
            m["title"] = c.title if c else None
            m["url"] = c.external_url if c else None
    return list(defs.values())


@router.get("/paths/progress")
def path_progress(person_id: str | None = None, user: UserSession = Depends(current_user), world: World = Depends(world_dep)):
    ids = scoped_filter(world, user, person_id=person_id)
    rows = world.paths(ids)
    for r in rows:
        if r["person_id"] in world.pop.persons:
            r["name"] = world.pop.persons[r["person_id"]].full_name
    return rows


@router.get("/exports/{kind}.csv")
def export(kind: str, user: UserSession = Depends(current_user), world: World = Depends(world_dep), db: Session = Depends(get_db)):
    if user.role == "Finance":
        raise HTTPException(403, "Finance sessions cannot export learning or compliance data")
    scope = learning_scope(world, user)
    fn = {"employees": ex.employees_csv, "obligations": ex.obligations_csv, "learning": ex.learning_csv, "paths": ex.paths_csv}.get(kind)
    if not fn:
        raise HTTPException(404, "unknown export")
    data = fn(world, scope)
    audit_user(db, user, "export.downloaded", entity_type="export", entity_id=kind,
               details={"scope": "company" if scope is None else f"{len(scope)} employees", "bytes": len(data)})
    db.commit()
    return csv_response(data, f"klx_{kind}_{world.ref.strftime('%Y%m%d')}.csv")


@router.get("/courses/{course_id}")
def course(course_id: str, db: Session = Depends(get_db), user: UserSession = Depends(current_user)):
    c = db.get(CatalogueCourse, course_id)
    if not c:
        raise HTTPException(404, "unknown course")
    return {k: getattr(c, k) for k in ("course_id", "provider", "provider_content_id", "title", "description", "category",
                                         "duration_hours", "cost_eur", "active", "external_url", "url_provenance")}
