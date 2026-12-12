"""Regulatory DNA services: persistence of agent proposals, review workflow, publication and
versions, pathway generation and approval, coverage analysis, reports. Every consequential action
is audited; nothing an agent proposes takes effect before a human validates it."""
from __future__ import annotations

import csv
import hashlib
import io
import re
import uuid
from collections import Counter, defaultdict
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db.models import LearningPathRow, PathAssignmentRow, PathModuleRow, utcnow
from ..db.regdna_models import (Competency, CompetencyGapAssessment, LearningResourceCompetency, ObligationRoleMapping,
                                RecommendedLearningPathway, Regulation, RegulatoryDocument, RegulatoryImpactAssessment,
                                RegulatoryMappingReview, RegulatoryObligation, RegulatoryVersion, RoleCompetencyRequirement)
from ..engine.world import World
from ..security import UserSession, approver_emails, learning_scope
from ..services import state
from ..services.audit import audit_user
from ..services.notify import notify
from . import agents as A
from . import engine as E
from . import extract as X

ENTITIES = {"regulation": Regulation, "obligation": RegulatoryObligation, "mapping": ObligationRoleMapping,
            "competency": Competency, "requirement": RoleCompetencyRequirement, "resource": LearningResourceCompetency}
EDITABLE = {
    "regulation": {"code", "title", "authority", "jurisdiction", "effective_date", "source_ref", "reg_version"},
    "obligation": {"reference", "description", "applicability", "controls"},
    "mapping": {"pifor_code", "rationale"},
    "competency": {"name", "description"},
    "requirement": {"required_level", "rationale"},
    "resource": {"level", "rationale"},
}


def _id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8].upper()}"


def _bad(msg: str, code: int = 400):
    raise HTTPException(code, msg)


def scope_of(world: World, user: UserSession) -> set[str] | None:
    if user.role not in ("Training", "Manager"):
        _bad("Regulatory DNA is available to Training administrators and managers", 403)
    return learning_scope(world, user)


# ----------------------------------------------------------------------------- persistence of agent proposals
def _find_regulation(db: Session, code: str, title: str) -> Regulation | None:
    fc, ft = A.fold(code), A.fold(title)
    for r in db.scalars(select(Regulation).where(Regulation.review_status != "rejected")):
        if (fc and A.fold(r.code) == fc) or (ft and A.fold(r.title) == ft):
            return r
    return None


def _c(v: Any, n: int) -> str | None:
    """Model output is free text: clamp it to the column so one long field cannot fail the whole import."""
    return None if v in (None, "") else str(v)[:n]


_URL = re.compile(r"https?://[^\s)\]>\"']+")


def _url(v: Any) -> str | None:
    """Models sometimes return a markdown link or prose around the URL: keep the URL itself."""
    if not v:
        return None
    m = _URL.search(str(v))
    return (m.group(0) if m else str(v))[:600]


def persist(db: Session, user: UserSession, world: World, out: A.State, *, provenance: str,
            document: RegulatoryDocument | None = None) -> dict[str, Any]:
    reg_in = out["regulation"]
    reg = _find_regulation(db, reg_in.get("code") or "", reg_in.get("title") or "")
    created_reg = reg is None
    if reg is None:
        reg = Regulation(id=_id("REG"), code=(reg_in.get("code") or reg_in["title"])[:80], title=reg_in["title"][:400],
                         authority=_c(reg_in.get("authority"), 200), jurisdiction=_c(reg_in.get("jurisdiction"), 120),
                         effective_date=_c(reg_in.get("effective_date"), 40), source_type=_c(reg_in.get("source_type", provenance), 20),
                         source_ref=_url(reg_in.get("source_url")) or (document.id if document else None),
                         source_title=_c(document.filename if document else None, 400), reg_version=_c(reg_in.get("version"), 80),
                         provenance=provenance, confidence="inferred", created_by=user.email)
        db.add(reg)
        db.flush()
    if document is not None:
        document.regulation_id = reg.id

    existing = {(A.fold(o.quote or o.description)) for o in db.scalars(
        select(RegulatoryObligation).where(RegulatoryObligation.regulation_id == reg.id))}
    obl_ids: list[str | None] = []
    stats = Counter()
    for o in out.get("obligations", []):
        key = A.fold(o.get("quote") or o["description"])
        if key in existing:
            obl_ids.append(None)
            stats["duplicates"] += 1
            continue
        existing.add(key)
        row = RegulatoryObligation(
            id=_id("OBL"), regulation_id=reg.id, reference=(o.get("reference") or None) and o["reference"][:200],
            description=o["description"], applicability=o.get("applicability"), controls=o.get("controls") or [],
            quote=o.get("quote"), source_type="document" if document else provenance,
            source_ref=(document.id if document else None) or _url(o.get("source_url")) or reg.source_ref,
            source_location=_c(o.get("source_location"), 200), quote_verified=bool(o.get("quote_verified")),
            provenance=provenance, confidence=_c(o.get("confidence"), 12) or "inferred", created_by=user.email,
            review_comment="; ".join(o.get("flags") or []) or None)
        if o.get("auto_reject"):
            row.review_status, row.reviewed_by, row.reviewed_at = "rejected", A.SPECIALISTS["regulatory_validation"], utcnow()
            row.review_comment = o["auto_reject"]
            db.add(RegulatoryMappingReview(entity_type="obligation", entity_id=row.id, decision="rejected",
                                           comment=o["auto_reject"], actor_email=A.SPECIALISTS["regulatory_validation"],
                                           actor_role="Agent"))
            stats["rejected_unsupported"] += 1
        else:
            stats["obligations"] += 1
        db.add(row)
        db.flush()
        obl_ids.append(row.id)
        for code in o.get("pifor_codes", []):
            db.add(ObligationRoleMapping(obligation_id=row.id, pifor_code=code[:20], rationale=o.get("mapping_rationale"),
                                         provenance="agent", confidence="inferred", created_by=user.email,
                                         review_status="rejected" if o.get("auto_reject") else "draft"))
            stats["role_mappings"] += 1

    comp_ids: list[str] = []
    for c in out.get("competencies", []):
        comp = next((x for x in db.scalars(select(Competency).where(Competency.review_status != "rejected"))
                     if A.fold(x.name) == A.fold(c["name"])), None)
        if comp is None:
            comp = Competency(id=_id("COMP"), name=c["name"][:200], description=c.get("description"), provenance="agent",
                              confidence="inferred", created_by=user.email)
            db.add(comp)
            db.flush()
            stats["competencies"] += 1
        comp_ids.append(comp.id)
        for i in c.get("obligation_refs", []):
            oid = obl_ids[i] if i < len(obl_ids) else None
            if not oid or db.scalar(select(RoleCompetencyRequirement).where(
                    RoleCompetencyRequirement.obligation_id == oid, RoleCompetencyRequirement.competency_id == comp.id)):
                continue
            db.add(RoleCompetencyRequirement(obligation_id=oid, competency_id=comp.id, required_level=c["required_level"],
                                             rationale=c.get("rationale"), provenance="agent", confidence="inferred",
                                             created_by=user.email))
            stats["requirements"] += 1
    for m in out.get("course_links", []):
        cid = comp_ids[m["competency_index"]] if m["competency_index"] < len(comp_ids) else None
        if not cid or db.scalar(select(LearningResourceCompetency).where(
                LearningResourceCompetency.course_id == m["course_id"], LearningResourceCompetency.competency_id == cid)):
            continue
        db.add(LearningResourceCompetency(course_id=m["course_id"], competency_id=cid, level=m["level"],
                                          rationale=m.get("rationale"), provenance="agent", confidence="inferred",
                                          created_by=user.email))
        stats["course_links"] += 1
    return {"regulation_id": reg.id, "regulation": reg.code, "created_regulation": created_reg, **stats}


def research(db: Session, user: UserSession, world: World, code: str) -> dict[str, Any]:
    ctx = A.Ctx(world=world, user=user, task="research", inputs={"code": code})
    out = A.run(ctx)
    if out.get("error"):
        audit_user(db, user, "regdna.research.failed", entity_type="pifor_code", entity_id=code,
                   details={"error": out["error"], "trace": ctx.trace})
        db.commit()
        return {"code": code, "ok": False, "error": out["error"], "trace": ctx.trace,
                "sources": [{"url": s["url"], "title": s["title"]} for s in out.get("sources", [])]}
    res = persist(db, user, world, out, provenance="web")
    audit_user(db, user, "regdna.research", entity_type="regulation", entity_id=res["regulation_id"],
               after=res, details={"pifor_code": code, "sources": [s["url"] for s in out.get("sources", [])],
                                   "trace": ctx.trace})
    db.commit()
    return {"code": code, "ok": True, **res, "trace": ctx.trace,
            "sources": [{"url": s["url"], "title": s["title"]} for s in out.get("sources", [])]}


def ingest(db: Session, user: UserSession, world: World, filename: str, data: bytes, meta: dict[str, Any]) -> dict[str, Any]:
    try:
        parsed = X.parse(filename, data)
    except X.BadDocument as exc:
        _bad(str(exc))
    flags = A.detect_injection(parsed.text) if parsed.text else []
    doc = RegulatoryDocument(id=_id("DOC"), filename=filename[:300], kind=parsed.kind, sha256=hashlib.sha256(data).hexdigest(),
                             text=parsed.text, sections=[s.to_dict() for s in parsed.sections], flags=flags,
                             uploaded_by=user.email)
    db.add(doc)
    db.flush()
    ctx = A.Ctx(world=world, user=user, task="ingest",
                inputs={"parsed": parsed, "filename": filename, "meta": meta, "document_id": doc.id})
    out = A.run(ctx)
    if out.get("error"):
        db.rollback()
        _bad(out["error"])
    res = persist(db, user, world, out, provenance="document", document=doc)
    audit_user(db, user, "regdna.ingest", entity_type="regulatory_document", entity_id=doc.id,
               after=res, details={"filename": filename, "sha256": doc.sha256, "sections": len(parsed.sections),
                                   "injection_flags": flags, "trace": ctx.trace})
    db.commit()
    return {"document_id": doc.id, "sections": len(parsed.sections), "injection_flags": flags, **res, "trace": ctx.trace}


# ----------------------------------------------------------------------------- review workflow
def _review_row(db: Session, entity: str, rid: str) -> Any:
    model = ENTITIES.get(entity) or _bad(f"unknown entity {entity}")
    row = db.get(model, int(rid) if model in (ObligationRoleMapping, RoleCompetencyRequirement, LearningResourceCompetency) else rid)
    return row or _bad(f"{entity} {rid} not found", 404)


def review(db: Session, user: UserSession, entity: str, rid: str, decision: str, comment: str | None,
           edits: dict[str, Any] | None) -> dict[str, Any]:
    if decision not in ("validated", "rejected", "draft", "edited"):
        _bad("decision must be validated, rejected, draft or edited")
    row = _review_row(db, entity, rid)
    before = {"review_status": row.review_status}
    changes = {}
    for k, v in (edits or {}).items():
        if k not in EDITABLE[entity]:
            _bad(f"field {k} cannot be edited on {entity}")
        if k in ("required_level", "level") and (not isinstance(v, int) or not 1 <= v <= 4):
            _bad("levels are 1 to 4")
        if k == "pifor_code" and v not in state.get_world(db).wf.pifor_mapping:
            _bad(f"unknown PIFOR code {v}")
        changes[k] = {"from": getattr(row, k), "to": v}
        setattr(row, k, v)
    if decision == "validated":
        if getattr(row, "confidence", None) == "unsupported" and not (comment or "").strip():
            _bad("this item is marked unsupported: add a comment explaining why you validate it")
        if entity == "obligation" and not row.quote_verified and not (comment or "").strip():
            _bad("the source quote is not verified: add a comment confirming you checked the source")
    if decision in ("validated", "rejected", "draft"):
        row.review_status = decision
    if changes and decision == "edited":
        row.version = (row.version or 1) + 1
    row.reviewed_by, row.reviewed_at = user.email, utcnow()
    if comment:
        row.review_comment = comment
    db.add(RegulatoryMappingReview(entity_type=entity, entity_id=str(rid), decision=decision, comment=comment,
                                   actor_email=user.email, actor_role=user.role))
    audit_user(db, user, f"regdna.review.{decision}", entity_type=f"regdna_{entity}", entity_id=str(rid),
               before=before, after={"review_status": row.review_status, "changes": changes, "comment": comment})
    db.commit()
    return {"entity": entity, "id": rid, "review_status": row.review_status, "changes": changes}


def review_queue(db: Session, world: World) -> dict[str, Any]:
    regs = {r.id: r for r in db.scalars(select(Regulation))}
    obls = {o.id: o for o in db.scalars(select(RegulatoryObligation))}
    comps = {c.id: c for c in db.scalars(select(Competency))}
    cat = world.wf.catalogue

    def base(row) -> dict[str, Any]:
        return {"review_status": row.review_status, "provenance": row.provenance, "confidence": row.confidence,
                "confidence_label": E.CONF_LABEL.get(row.confidence, row.confidence), "version": row.version,
                "created_at": row.created_at.isoformat() if row.created_at else None,
                "reviewed_by": row.reviewed_by, "review_comment": row.review_comment}

    items = []
    for r in regs.values():
        items.append({"entity": "regulation", "id": r.id, "title": f"{r.code} — {r.title}", "regulation_id": r.id,
                      "detail": {"code": r.code, "authority": r.authority, "jurisdiction": r.jurisdiction, "effective_date": r.effective_date,
                                 "source": r.source_ref, "version": r.reg_version}, **base(r)})
    for o in obls.values():
        r = regs.get(o.regulation_id)
        items.append({"entity": "obligation", "id": o.id, "title": f"{o.reference or 'Obligation'}: {o.description[:160]}",
                      "regulation_id": o.regulation_id, "regulation": r.code if r else None,
                      "detail": {"reference": o.reference, "quote": o.quote, "quote_verified": o.quote_verified, "source": o.source_ref,
                                 "location": o.source_location, "applicability": o.applicability, "controls": o.controls},
                      **base(o)})
    for m in db.scalars(select(ObligationRoleMapping)):
        o = obls.get(m.obligation_id)
        pm = world.wf.pifor_mapping.get(m.pifor_code)
        items.append({"entity": "mapping", "id": str(m.id), "regulation_id": o.regulation_id if o else None,
                      "title": f"{o.reference if o else m.obligation_id} → PIFOR {m.pifor_code}",
                      "detail": {"obligation": o.description[:200] if o else None, "pifor_code": m.pifor_code,
                                 "pifor_course": cat[pm.course_id].title if pm and pm.course_id in cat else None,
                                 "roles": E.roles_for_code(world, m.pifor_code), "rationale": m.rationale}, **base(m)})
    for c in comps.values():
        items.append({"entity": "competency", "id": c.id, "title": c.name, "detail": {"description": c.description}, **base(c)})
    for q in db.scalars(select(RoleCompetencyRequirement)):
        o, c = obls.get(q.obligation_id), comps.get(q.competency_id)
        items.append({"entity": "requirement", "id": str(q.id), "regulation_id": o.regulation_id if o else None,
                      "title": f"{o.reference if o else q.obligation_id} requires {c.name if c else q.competency_id} "
                               f"(level {q.required_level})",
                      "detail": {"required_level": q.required_level, "level_label": E.LEVELS[q.required_level],
                                 "rationale": q.rationale}, **base(q)})
    for x in db.scalars(select(LearningResourceCompetency)):
        c, course = comps.get(x.competency_id), cat.get(x.course_id)
        items.append({"entity": "resource", "id": str(x.id),
                      "title": f"{course.title if course else x.course_id} develops {c.name if c else x.competency_id} "
                               f"(level {x.level})",
                      "detail": {"course_id": x.course_id, "provider": course.provider if course else None, "level": x.level,
                                 "level_label": E.LEVELS[x.level], "rationale": x.rationale}, **base(x)})
    counts = Counter((i["entity"], i["review_status"]) for i in items)
    history = [{"entity": h.entity_type, "id": h.entity_id, "decision": h.decision, "comment": h.comment,
                "actor": h.actor_email, "role": h.actor_role, "at": h.at.isoformat()}
               for h in db.scalars(select(RegulatoryMappingReview).order_by(RegulatoryMappingReview.at.desc()).limit(50))]
    return {"items": items, "pending": sum(1 for i in items if i["review_status"] == "draft"),
            "counts": {f"{e}:{s}": n for (e, s), n in counts.items()}, "history": history}


# ----------------------------------------------------------------------------- versions
def _snapshot(world: World, db: Session) -> tuple[dict[str, Any], dict[str, Any]]:
    model = E.load(db, include_drafts=False)
    a = E.analyze(world, model, None)
    impact = {
        "regulations": {r.id: {"code": r.code, "title": r.title} for r in model.regulations.values()},
        "obligations": {oid: {"regulation": model.obligations[oid].regulation_id, "reference": model.obligations[oid].reference,
                              "description": model.obligations[oid].description, "roles": a.obligation_roles.get(oid, []),
                              "codes": sorted(m.pifor_code for m in model.codes.get(oid, [])),
                              "competencies": sorted(r.competency_id for r in model.requirements.get(oid, []))}
                        for oid in model.obligations},
        "competencies": {cid: {"name": model.competencies[cid].name, "required": a.comp_required[cid],
                               "resources": [r["course_id"] for r in a.resources.get(cid, []) if r["covers_requirement"]]}
                         for cid in a.comp_required},
        "metrics": a.metrics(),
    }
    gaps: dict[str, dict[str, str]] = defaultdict(dict)
    for (pid, cid), g in a.gaps.items():
        gaps[cid][pid] = g.state
    return impact, dict(gaps)


def publish(db: Session, user: UserSession, notes: str | None) -> dict[str, Any]:
    world = state.get_world(db)
    n = (db.scalar(select(func.max(RegulatoryVersion.number))) or 0) + 1
    v = RegulatoryVersion(number=n, notes=notes, published_by=user.email)
    db.add(v)
    db.flush()
    impact, gaps = _snapshot(world, db)
    db.add(RegulatoryImpactAssessment(version_id=v.id, payload=impact))
    db.add(CompetencyGapAssessment(version_id=v.id, payload=gaps))
    audit_user(db, user, "regdna.version.published", entity_type="regulatory_version", entity_id=str(n),
               after={"notes": notes, "metrics": impact["metrics"]})
    db.commit()
    return {"version": n, "metrics": impact["metrics"]}


def versions(db: Session) -> list[dict[str, Any]]:
    return [{"number": v.number, "notes": v.notes, "published_by": v.published_by, "published_at": v.published_at.isoformat()}
            for v in db.scalars(select(RegulatoryVersion).order_by(RegulatoryVersion.number.desc()))]


def _version_payload(db: Session, number: int | str) -> tuple[dict[str, Any], dict[str, Any]]:
    if number == "current":
        return _snapshot(state.get_world(db), db)
    v = db.scalar(select(RegulatoryVersion).where(RegulatoryVersion.number == int(number))) or _bad(f"version {number} not found", 404)
    imp = db.scalar(select(RegulatoryImpactAssessment).where(RegulatoryImpactAssessment.version_id == v.id))
    gap = db.scalar(select(CompetencyGapAssessment).where(CompetencyGapAssessment.version_id == v.id))
    return imp.payload, gap.payload


def diff(db: Session, world: World, user: UserSession, a_num: str, b_num: str) -> dict[str, Any]:
    scope = scope_of(world, user)
    ia, ga = _version_payload(db, a_num)
    ib, gb = _version_payload(db, b_num)
    roles = E.person_roles(world)
    scope_roles = None if scope is None else {roles.get(p) for p in scope}
    regs = {**ia["regulations"], **ib["regulations"]}

    def visible(o: dict[str, Any]) -> bool:
        return scope_roles is None or bool(set(o["roles"]) & scope_roles)

    oa, ob = ia["obligations"], ib["obligations"]
    new = [oid for oid in ob if oid not in oa and visible(ob[oid])]
    removed = [oid for oid in oa if oid not in ob and visible(oa[oid])]
    changed = [oid for oid in ob if oid in oa and visible(ob[oid]) and
               any(oa[oid][k] != ob[oid][k] for k in ("description", "roles", "codes", "competencies"))]
    roles_a = {r for o in oa.values() for r in o["roles"]}
    new_roles = sorted({r for o in ob.values() for r in o["roles"]} - roles_a)
    if scope_roles is not None:
        new_roles = [r for r in new_roles if r in scope_roles]
    ca, cb = ia["competencies"], ib["competencies"]
    new_comps = [cid for cid in cb if cid not in ca or cb[cid]["required"] > ca[cid]["required"]]
    pids = scope if scope is not None else None
    adjustments = []
    for cid in sorted(set(ca) | set(cb)):
        sa, sb = ga.get(cid, {}), gb.get(cid, {})
        keys = (set(sa) | set(sb)) if pids is None else ((set(sa) | set(sb)) & pids)
        newly_gap = sum(1 for p in keys if sb.get(p) == E.GAP and sa.get(p) != E.GAP)
        closed = sum(1 for p in keys if sa.get(p) == E.GAP and sb.get(p) != E.GAP)
        if newly_gap or closed or cid in new_comps:
            c = cb.get(cid) or ca.get(cid)
            adjustments.append({"competency_id": cid, "name": c["name"], "newly_in_gap": newly_gap, "gaps_closed": closed,
                                "required": c["required"], "courses": [
                                    {"course_id": x, "title": world.wf.catalogue[x].title} for x in (cb.get(cid) or {}).get("resources", [])
                                    if x in world.wf.catalogue][:4]})

    def o_out(oid: str, src: dict[str, Any]) -> dict[str, Any]:
        o = src[oid]
        return {"id": oid, "regulation": regs.get(o["regulation"], {}).get("code"), "reference": o["reference"],
                "description": o["description"], "roles": o["roles"]}

    return {"from": a_num, "to": b_num, "new_obligations": [o_out(x, ob) for x in new],
            "removed_obligations": [o_out(x, oa) for x in removed],
            "changed_obligations": [o_out(x, ob) | {"before": o_out(x, oa)} for x in changed],
            "newly_affected_roles": new_roles,
            "new_competency_requirements": [{"id": c, "name": cb[c]["name"], "required": cb[c]["required"],
                                             "previous": ca.get(c, {}).get("required")} for c in new_comps],
            "training_adjustments": adjustments}


# ----------------------------------------------------------------------------- pathways
def generate_pathway(db: Session, user: UserSession, world: World, regulation_id: str | None, bu: str | None,
                     role: str | None) -> dict[str, Any]:
    model = E.load(db, include_drafts=False)
    if regulation_id and regulation_id not in model.regulations:
        _bad("the regulation is not validated: validate it before generating pathways")
    a = E.analyze(world, model, None, bu=bu, regulation=regulation_id, role=role)
    if not a.comp_required:
        _bad("no validated competency requirements for this selection: validate obligations, requirements and "
             "course links first")
    steps: list[dict[str, Any]] = []
    seen: set[str] = set()
    picks = []
    for cid, req in a.comp_required.items():
        cov = [r for r in a.resources.get(cid, []) if r["active"]]
        for r in sorted(cov, key=lambda r: (r["level"], r["duration_hours"] or 0)):
            picks.append((r["level"], r["duration_hours"] or 0, cid, req, r))
            if r["level"] >= req:
                break
    for level, _, cid, req, r in sorted(picks, key=lambda x: (x[0], x[1])):
        if r["course_id"] in seen:
            continue
        seen.add(r["course_id"])
        comp = model.competencies[cid]
        obls = [model.obligations[o] for o in a.comp_obligations[cid]]
        steps.append({"kind": "course", "course_id": r["course_id"], "title": r["title"], "provider": r["provider"],
                      "hours": r["duration_hours"], "competency_id": cid, "competency": comp.name, "level": level,
                      "why": f"Develops {comp.name} to level {level} ({E.LEVELS[level]}); required at level {req} by "
                             + ", ".join(f"{model.regulations[o.regulation_id].code} {o.reference or ''}".strip() for o in obls[:3])
                             + (f". Mapping rationale: {r['rationale']}" if r.get("rationale") else "")})
    steps.append({"kind": "assessment", "title": "Competency assessment",
                  "why": "Confirms the required levels; until assessed, completions are the only evidence."})
    steps.append({"kind": "validation", "title": "Manager validation",
                  "why": "The manager confirms readiness for the role's regulatory obligations."})
    for i, s in enumerate(steps, start=1):
        s["seq"] = i
    cnt = a.counts()
    priority = "High" if cnt[E.GAP] else ("Medium" if cnt[E.MISSING] else "Low")
    reg = model.regulations.get(regulation_id) if regulation_id else None
    p = RecommendedLearningPathway(
        id=_id("PWY"), title=f"{reg.code if reg else 'Regulatory'} readiness pathway" + (f" — {role}" if role else ""),
        objective=(f"Meet the competency requirements of {reg.title}" if reg else "Meet validated regulatory competency requirements")
                  + (f" for {role}" if role else "") + (f" in {bu}" if bu else ""),
        regulation_id=regulation_id, competency_ids=sorted(a.comp_required), steps=steps,
        coverage_gaps=[{"competency_id": c, "name": model.competencies[c].name} for c in a.coverage_gaps],
        effort_hours=round(sum(s.get("hours") or 0 for s in steps), 2), priority=priority,
        scope={"bu": bu, "role": role, "verified_gaps": cnt[E.GAP], "missing_evidence": cnt[E.MISSING],
               "priority_basis": f"{cnt[E.GAP]} verified gap(s), {cnt[E.MISSING]} without evidence at generation"},
        created_by=user.email)
    db.add(p)
    audit_user(db, user, "regdna.pathway.generated", entity_type="regdna_pathway", entity_id=p.id,
               after={"title": p.title, "steps": len(steps), "coverage_gaps": p.coverage_gaps})
    db.commit()
    return pathway_out(world, p)


def pathway_out(world: World, p: RecommendedLearningPathway, person_ids: set[str] | None = None) -> dict[str, Any]:
    out = {k: getattr(p, k) for k in ("id", "title", "objective", "regulation_id", "competency_ids", "steps", "coverage_gaps",
                                       "effort_hours", "priority", "scope", "status", "mode", "created_by", "approved_by",
                                       "published_path_id")}
    out["created_at"] = p.created_at.isoformat() if p.created_at else None
    approvals = p.manager_approvals or []
    out["manager_approvals"] = len(approvals)
    if p.published_path_id:
        rows = [r for r in world.paths(person_ids) if r.get("path_id") == p.published_path_id]
        out["tracking"] = {"assigned": len(rows), "completed": sum(1 for r in rows if r.get("status") == "Completed"),
                           "in_progress": sum(1 for r in rows if r.get("status") == "In Progress")}
    return out


def publish_pathway(db: Session, user: UserSession, pid: str) -> dict[str, Any]:
    p = db.get(RecommendedLearningPathway, pid) or _bad("pathway not found", 404)
    if p.status == "published":
        _bad("already published")
    courses = [s for s in p.steps if s["kind"] == "course"]
    if not courses:
        _bad("the pathway has no catalogue course to publish")
    n = db.scalar(select(func.count()).select_from(LearningPathRow).where(LearningPathRow.path_id.like("RDNA-%"))) or 0
    path_id = f"RDNA-{n + 1:03d}"
    db.add(LearningPathRow(path_id=path_id, name=p.title[:300], source="regdna"))
    for i, s in enumerate(courses, start=1):
        db.add(PathModuleRow(path_id=path_id, path_name=p.title[:300], module_id=f"RM{i:02d}", course_id=s["course_id"],
                             mandatory=True, sequence=i))
    p.status, p.approved_by, p.approved_at, p.published_path_id = "published", user.email, utcnow(), path_id
    audit_user(db, user, "regdna.pathway.published", entity_type="regdna_pathway", entity_id=p.id,
               after={"learning_path": path_id, "courses": [s["course_id"] for s in courses]})
    state.bump(db)
    db.commit()
    return {"id": p.id, "status": p.status, "published_path_id": path_id}


def manager_approve(db: Session, user: UserSession, world: World, pid: str) -> dict[str, Any]:
    """Assigns the published pathway (a learning path: progress tracking, never a compliance obligation)
    to the manager's direct reports who have a verified gap or no evidence for its competencies."""
    p = db.get(RecommendedLearningPathway, pid) or _bad("pathway not found", 404)
    if p.status != "published" or not p.published_path_id:
        _bad("only pathways published by Training can be approved for a team")
    scope = scope_of(world, user) or set()
    model = E.load(db, include_drafts=False)
    a = E.analyze(world, model, scope)
    targets = sorted({pid_ for (pid_, cid), g in a.gaps.items() if cid in set(p.competency_ids) and g.state != E.SATISFIED})
    existing = {r.email.lower() for r in db.scalars(select(PathAssignmentRow).where(PathAssignmentRow.path_id == p.published_path_id))}
    n = db.scalar(select(func.count()).select_from(PathAssignmentRow).where(PathAssignmentRow.path_id == p.published_path_id)) or 0
    assigned = []
    for person_id in targets:
        person = world.pop.persons[person_id]
        if person.email.lower() in existing:
            continue
        n += 1
        db.add(PathAssignmentRow(path_assignment_id=f"{p.published_path_id}-A{n:03d}", email=person.email,
                                 path_id=p.published_path_id, assigned_date=world.ref, target_date=None))
        notify(db, recipient_email=person.email, recipient_role="Employee", kind="regdna_pathway",
               title=f"Learning pathway recommended: {p.title}",
               body="Your manager recommended this regulatory readiness pathway. It does not change your compliance obligations.",
               entity_type="regdna_pathway", entity_id=p.id, event_key=f"regdna:{p.id}:{person.email.lower()}")
        assigned.append(person_id)
    p.manager_approvals = [*(p.manager_approvals or []), {"manager": user.email, "at": utcnow().isoformat(), "assigned": len(assigned)}]
    audit_user(db, user, "regdna.pathway.manager_approved", entity_type="regdna_pathway", entity_id=p.id,
               after={"assigned_person_ids": assigned, "learning_path": p.published_path_id})
    state.bump(db)
    db.commit()
    return {"id": p.id, "assigned": len(assigned), "already_assigned": len(targets) - len(assigned)}


def request_reassessment(db: Session, user: UserSession, entity: str, rid: str, note: str) -> dict[str, Any]:
    if not note.strip():
        _bad("explain what should be reassessed")
    db.add(RegulatoryMappingReview(entity_type=entity, entity_id=rid, decision="reassessment", comment=note,
                                   actor_email=user.email, actor_role=user.role))
    # Training-stage approver identities are the Training administrators the app knows by email.
    recipients = sorted(approver_emails(db, "Training"))
    key = uuid.uuid4().hex[:8]
    for email in recipients:
        notify(db, recipient_email=email, recipient_role="Training", kind="regdna_reassessment",
               title=f"Reassessment requested for {entity} {rid}", body=f"{user.email}: {note[:300]}",
               entity_type=f"regdna_{entity}", entity_id=rid, event_key=f"regdna-reassess:{key}")
    audit_user(db, user, "regdna.reassessment.requested", entity_type=f"regdna_{entity}", entity_id=rid,
               details={"note": note, "notified": len(recipients)})
    db.commit()
    return {"notified": len(recipients)}


# ----------------------------------------------------------------------------- analysis views
def summary(db: Session, world: World, user: UserSession) -> dict[str, Any]:
    scope = scope_of(world, user)
    a = E.analyze(world, E.load(db, False), scope)
    m = a.metrics()
    pw = list(db.scalars(select(RecommendedLearningPathway).where(RecommendedLearningPathway.status != "rejected")))
    m["pathways_generated"] = len(pw) if user.role == "Training" else sum(1 for p in pw if p.status == "published")
    drafts = 0
    if user.role == "Training":
        for model in ENTITIES.values():
            drafts += db.scalar(select(func.count()).select_from(model).where(model.review_status == "draft")) or 0
    m["pending_review"] = drafts
    m["scope"] = "Whole company" if scope is None else f"{len(scope)} direct reports"
    return m


def gaps_table(db: Session, world: World, user: UserSession, *, competency: str | None = None, regulation: str | None = None,
               bu: str | None = None, role: str | None = None, state_: str | None = None, limit: int = 500) -> dict[str, Any]:
    scope = scope_of(world, user)
    model = E.load(db, False)
    a = E.analyze(world, model, scope, bu=bu, regulation=regulation, role=role, competency=competency)
    roles = E.person_roles(world)
    rows = []
    for (pid, cid), g in sorted(a.gaps.items(), key=lambda kv: ({E.GAP: 0, E.MISSING: 1, E.SATISFIED: 2}[kv[1].state], kv[0])):
        if state_ and g.state != state_:
            continue
        p = world.pop.persons[pid]
        rows.append({"person_id": pid, "name": p.full_name, "bu": E.bu_of(world, pid), "role": roles.get(pid),
                     "competency_id": cid, "competency": model.competencies[cid].name, "required": g.required,
                     "demonstrated": g.demonstrated, "state": g.state, "state_label": E.STATE_LABEL[g.state],
                     "overdue": any(x["compliance"] == "Non-Compliant" for x in g.linked)})
        if len(rows) >= limit:
            break
    return {"rows": rows, "total": len(a.gaps), "counts": a.counts()}


def why(db: Session, world: World, user: UserSession, person_id: str, competency_id: str) -> dict[str, Any]:
    scope = scope_of(world, user)
    if scope is not None and person_id not in scope:
        _bad("not authorized for this employee", 403)
    model = E.load(db, False)
    a = E.analyze(world, model, scope, competency=competency_id)
    g = a.gaps.get((person_id, competency_id)) or _bad("no validated requirement links this employee to this competency", 404)
    comp = model.competencies[competency_id]
    chain = []
    for oid in dict.fromkeys(g.obligations):
        o = model.obligations[oid]
        reg = model.regulations[o.regulation_id]
        req = next(r for r in model.requirements[oid] if r.competency_id == competency_id)
        chain.append({
            "regulation": {"id": reg.id, "code": reg.code, "title": reg.title, "status": reg.review_status,
                           "source": reg.source_ref},
            "obligation": {"id": o.id, "reference": o.reference, "description": o.description, "quote": o.quote,
                           "quote_verified": o.quote_verified, "source": o.source_ref, "location": o.source_location,
                           "confidence": E.CONF_LABEL[o.confidence], "status": o.review_status},
            "role": {"name": E.person_roles(world).get(person_id),
                     "via": [m.pifor_code for m in model.codes.get(oid, [])],
                     "explanation": "PIFOR rules place the employee in this target group; the obligation is covered by "
                                    "PIFOR " + ", ".join(m.pifor_code for m in model.codes.get(oid, []))},
            "competency": {"id": comp.id, "name": comp.name, "required": req.required_level,
                           "required_label": E.LEVELS[req.required_level], "rationale": req.rationale,
                           "confidence": E.CONF_LABEL[req.confidence], "status": req.review_status},
        })
    p = world.pop.persons[person_id]
    return {"person": {"person_id": person_id, "name": p.full_name, "bu": E.bu_of(world, person_id)},
            "chain": chain, "gap": {"state": g.state, "label": E.STATE_LABEL[g.state], "required": g.required,
                                    "demonstrated": g.demonstrated, "demonstrated_label": E.LEVELS[g.demonstrated],
                                    "evidence": g.evidence, "linked_compliance": g.linked},
            "resources": a.resources.get(competency_id, [])[:5], "coverage_gap": competency_id in a.coverage_gaps,
            "scale": E.LEVELS}


def node_detail(db: Session, world: World, user: UserSession, node_id: str, include_drafts: bool) -> dict[str, Any]:
    scope = scope_of(world, user)
    kind, _, key = node_id.partition(":")
    model = E.load(db, include_drafts and user.role == "Training")
    a = E.analyze(world, model, scope, regulation=key if kind == "reg" else None)
    roles = E.person_roles(world)

    def people(pids: set[str], limit: int = 50) -> list[dict[str, Any]]:
        return [{"person_id": p, "name": world.pop.persons[p].full_name, "bu": E.bu_of(world, p), "role": roles.get(p)}
                for p in sorted(pids, key=lambda x: world.pop.persons[x].full_name)[:limit]]

    if kind == "reg":
        r = model.regulations.get(key) or _bad("regulation not found or not visible", 404)
        obl = [o for o in model.obligations.values() if o.regulation_id == key]
        affected = {p for o in obl for p in a.obligation_people.get(o.id, ())}
        cnt = a.counts()
        bus = Counter(E.bu_of(world, p) for p in affected)
        hours = sum(x["duration_hours"] or 0 for cid in a.comp_required for x in a.resources.get(cid, [])[:1])
        pws = [pathway_out(world, p, scope) for p in db.scalars(select(RecommendedLearningPathway).where(
            RecommendedLearningPathway.regulation_id == key, RecommendedLearningPathway.status != "rejected"))]
        return {"kind": "regulation", "regulation": {
                    "id": r.id, "code": r.code, "title": r.title, "authority": r.authority, "jurisdiction": r.jurisdiction,
                    "effective_date": r.effective_date, "source": r.source_ref, "source_type": r.source_type,
                    "version": r.reg_version, "review_status": r.review_status, "provenance": r.provenance,
                    "confidence": E.CONF_LABEL[r.confidence]},
                "obligations": [{"id": o.id, "reference": o.reference, "description": o.description, "quote": o.quote,
                                 "quote_verified": o.quote_verified, "applicability": o.applicability, "controls": o.controls,
                                 "source": o.source_ref, "location": o.source_location, "review_status": o.review_status,
                                 "confidence": E.CONF_LABEL[o.confidence],
                                 "roles": a.obligation_roles.get(o.id, []), "people": len(a.obligation_people.get(o.id, ()))}
                                for o in obl],
                "impact": {"departments": [{"bu": b, "people": n} for b, n in bus.most_common()],
                           "roles": sorted({rl for o in obl for rl in a.obligation_roles.get(o.id, [])}),
                           "affected_employees": len(affected),
                           "competencies": [{"id": c, "name": model.competencies[c].name, "required": a.comp_required[c],
                                             "counts": a.counts(c)} for c in a.comp_required]},
                "learning": {"counts": cnt, "estimated_hours_per_person": round(hours, 2),
                             "priority": "High" if cnt[E.GAP] else ("Medium" if cnt[E.MISSING] else "Low"),
                             "coverage_gaps": [model.competencies[c].name for c in a.coverage_gaps], "pathways": pws},
                "uncertainty": "Inferred interpretation — not legally validated." if r.review_status != "validated" or
                               any(o.confidence != "stated" for o in obl) else
                               "Validated mapping. Obligations quote their source; interpretation is not legal advice."}
    if kind == "obl":
        o = model.obligations.get(key) or _bad("obligation not found", 404)
        return {"kind": "obligation", "obligation": {"id": o.id, "reference": o.reference, "description": o.description,
                "quote": o.quote, "quote_verified": o.quote_verified, "source": o.source_ref, "location": o.source_location,
                "applicability": o.applicability, "controls": o.controls, "review_status": o.review_status,
                "confidence": E.CONF_LABEL[o.confidence], "regulation": model.regulations[o.regulation_id].code},
                "codes": [{"code": m.pifor_code, "status": m.review_status, "rationale": m.rationale,
                           "roles": E.roles_for_code(world, m.pifor_code)} for m in model.codes.get(o.id, [])],
                "people": people(a.obligation_people.get(o.id, set())), "people_total": len(a.obligation_people.get(o.id, ()))}
    if kind == "role":
        pids = {p for p in (a.scope_pids or set()) if roles.get(p) == key}
        return {"kind": "role", "role": key, "people_total": len(pids), "people": people(pids),
                "obligations": [{"id": oid, "reference": model.obligations[oid].reference,
                                 "regulation": model.regulations[model.obligations[oid].regulation_id].code}
                                for oid, rls in a.obligation_roles.items() if key in rls]}
    if kind in ("comp", "gap", "cov"):
        c = model.competencies.get(key) or _bad("competency not found", 404)
        gs = a.gaps_for(key)
        return {"kind": "competency", "competency": {"id": c.id, "name": c.name, "description": c.description,
                "required": a.comp_required.get(key), "review_status": c.review_status, "confidence": E.CONF_LABEL[c.confidence]},
                "counts": a.counts(key), "resources": a.resources.get(key, []), "coverage_gap": key in a.coverage_gaps,
                "people": [{"person_id": g.person_id, "name": world.pop.persons[g.person_id].full_name,
                            "bu": E.bu_of(world, g.person_id), "state": g.state, "state_label": E.STATE_LABEL[g.state],
                            "required": g.required, "demonstrated": g.demonstrated}
                           for g in sorted(gs, key=lambda g: ({E.GAP: 0, E.MISSING: 1, E.SATISFIED: 2}[g.state],
                                                              world.pop.persons[g.person_id].full_name))[:80]],
                "scale": E.LEVELS}
    if kind == "res":
        course = world.wf.catalogue.get(key) or _bad("course not found", 404)
        links = [x for xs in model.resources.values() for x in xs if x.course_id == key]
        return {"kind": "resource", "course": {"course_id": course.course_id, "title": course.title, "provider": course.provider,
                "duration_hours": course.duration_hours, "url": course.external_url, "active": bool(course.active)},
                "competencies": [{"id": x.competency_id, "name": model.competencies[x.competency_id].name, "level": x.level,
                                  "rationale": x.rationale, "status": x.review_status} for x in links]}
    _bad("unknown node", 404)


def coverage(db: Session, world: World, user: UserSession) -> dict[str, Any]:
    model = E.load(db, False)
    a = E.analyze(world, model, None)
    out = []
    for cid, comp in model.competencies.items():
        links = model.resources.get(cid, [])
        req = a.comp_required.get(cid)
        covered = cid not in a.coverage_gaps if req else bool(links)
        sugg = A.tool_catalogue_candidates(world, user, f"{comp.name} {comp.description or ''}", 5)
        mapped = {x.course_id for x in links}
        out.append({"competency_id": cid, "name": comp.name, "required": req, "mapped_courses": len(links), "covered": covered,
                    "verified_gaps": a.counts(cid)[E.GAP] if req else 0,
                    "suggestions": [s for s in sugg if s["course_id"] not in mapped][:4],
                    "recommendation": None if covered else (
                        "Map one of the suggested catalogue courses (then validate the link)" if sugg else
                        "No catalogue course matches: consider adding a course to the catalogue")})
    out.sort(key=lambda r: (r["covered"], -r["verified_gaps"]))
    return {"competencies": out, "covered": sum(1 for r in out if r["covered"]), "total": len(out)}


def training_overview(db: Session, world: World, user: UserSession) -> dict[str, Any]:
    model = E.load(db, False)
    a = E.analyze(world, model, None)
    demand = []
    for rid, r in model.regulations.items():
        oids = [o for o in model.obligations.values() if o.regulation_id == rid]
        g = sum(1 for (pid, cid), x in a.gaps.items() if x.state == E.GAP and any(o.id in x.obligations for o in oids))
        mi = sum(1 for (pid, cid), x in a.gaps.items() if x.state == E.MISSING and any(o.id in x.obligations for o in oids))
        demand.append({"regulation_id": rid, "code": r.code, "verified_gaps": g, "missing_evidence": mi,
                       "affected": len({p for o in oids for p in a.obligation_people.get(o.id, ())})})
    by_bu: dict[str, Counter] = defaultdict(Counter)
    for (pid, cid), g in a.gaps.items():
        by_bu[E.bu_of(world, pid)][g.state] += 1
    cov = coverage(db, world, user)
    queue = review_queue(db, world)
    pws = [pathway_out(world, p) for p in db.scalars(select(RecommendedLearningPathway).where(
        RecommendedLearningPathway.status != "rejected").order_by(RecommendedLearningPathway.created_at.desc()))]
    return {"demand": sorted(demand, key=lambda d: -d["verified_gaps"]),
            "gaps_by_bu": sorted([{"bu": b, "verified_gaps": c[E.GAP], "missing_evidence": c[E.MISSING],
                                   "satisfied": c[E.SATISFIED]} for b, c in by_bu.items()], key=lambda r: -r["verified_gaps"]),
            "coverage": {"covered": cov["covered"], "total": cov["total"]},
            "unmapped_competencies": [c for c in cov["competencies"] if c["mapped_courses"] == 0],
            "pending_validation": queue["pending"], "pending_by_entity": dict(Counter(
                i["entity"] for i in queue["items"] if i["review_status"] == "draft")),
            "pathways": pws}


def manager_overview(db: Session, world: World, user: UserSession) -> dict[str, Any]:
    scope = scope_of(world, user) or set()
    model = E.load(db, False)
    a = E.analyze(world, model, scope)
    regs = sorted({model.obligations[o].regulation_id for o, ps in a.obligation_people.items() if ps})
    roles = E.person_roles(world)
    pws = [pathway_out(world, p, scope) for p in db.scalars(select(RecommendedLearningPathway).where(
        RecommendedLearningPathway.status == "published"))]
    relevant = [p for p in pws if set(p["competency_ids"]) & set(a.comp_required)]
    pending = [p for p in relevant if not any(x["manager"] == user.email for x in (
        db.get(RecommendedLearningPathway, p["id"]).manager_approvals or []))]
    return {"regulations": [{"id": r, "code": model.regulations[r].code, "title": model.regulations[r].title} for r in regs],
            "roles": sorted({roles.get(p) for ps in a.obligation_people.values() for p in ps if roles.get(p)}),
            "competencies": [{"id": c, "name": model.competencies[c].name, "required": a.comp_required[c], "counts": a.counts(c),
                              "coverage": round(100 * a.counts(c)[E.SATISFIED] / max(1, sum(a.counts(c).values())), 1)}
                             for c in a.comp_required],
            "metrics": a.metrics(), "pathways": relevant, "pending_actions": [{"pathway_id": p["id"], "title": p["title"],
                                                                                "action": "Review and approve for your team"}
                                                                               for p in pending],
            "versions": versions(db)}


def export_csv(db: Session, world: World, user: UserSession) -> bytes:
    scope = scope_of(world, user)
    model = E.load(db, False)
    a = E.analyze(world, model, scope)
    roles = E.person_roles(world)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["person_id", "name", "business_unit", "role", "regulations", "obligations", "competency", "required_level",
                "demonstrated_level", "state", "linked_compliance", "recommended_courses", "mapping_status"])
    for (pid, cid), g in sorted(a.gaps.items()):
        obl = [model.obligations[o] for o in dict.fromkeys(g.obligations)]
        w.writerow([pid, world.pop.persons[pid].full_name, E.bu_of(world, pid), roles.get(pid),
                    "; ".join(sorted({model.regulations[o.regulation_id].code for o in obl})),
                    "; ".join(f"{o.reference or o.id}" for o in obl), model.competencies[cid].name, g.required,
                    g.demonstrated, E.STATE_LABEL[g.state], "; ".join(f"{x['pifor']} {x['compliance']}" for x in g.linked),
                    "; ".join(r["course_id"] for r in a.resources.get(cid, []) if r["covers_requirement"])[:300],
                    "validated"])
    audit_user(db, user, "regdna.export", entity_type="regdna_report", entity_id="impact", details={"rows": len(a.gaps)})
    db.commit()
    return ("﻿" + buf.getvalue()).encode("utf-8")
