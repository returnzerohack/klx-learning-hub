"""Deterministic Regulatory DNA engine.

Everything numeric here is computed from the calculated World and the stored mappings:
role eligibility (PIFOR rules), employee scope, training completion, competency evidence,
gap classification and official compliance status. No language model is involved.

Chain:  Regulation -HAS_OBLIGATION-> Obligation -COVERED_BY-> PIFOR code -> target groups (roles)
        Obligation -REQUIRES_COMPETENCY(level)-> Competency <-DEVELOPS_COMPETENCY(level)- Course

Gap classification for a person and a required competency (level L):
  satisfied         demonstrated evidence level >= L
  verified_gap      evidence exists below L, or a linked mandatory training is officially Non-Compliant
  missing_evidence  no evidence and nothing overdue (absence of evidence is not absence of competency)
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.regdna_models import (Competency, LearningResourceCompetency, ObligationRoleMapping, Regulation,
                                RegulatoryObligation, RoleCompetencyRequirement)
from ..engine.world import World

LEVELS = {0: "No evidence", 1: "Awareness", 2: "Working knowledge", 3: "Proficient", 4: "Advanced"}
SATISFIED, GAP, MISSING = "satisfied", "verified_gap", "missing_evidence"
STATE_LABEL = {SATISFIED: "Requirement satisfied", GAP: "Verified competency gap", MISSING: "Missing assessment evidence"}
CONF_LABEL = {"stated": "Stated in source", "inferred": "Inferred", "unsupported": "Unsupported"}


# ----------------------------------------------------------------------------- stored mapping
@dataclass
class Model:
    regulations: dict[str, Regulation]
    obligations: dict[str, RegulatoryObligation]
    codes: dict[str, list[ObligationRoleMapping]]                 # obligation id -> mappings
    competencies: dict[str, Competency]
    requirements: dict[str, list[RoleCompetencyRequirement]]      # obligation id -> requirements
    resources: dict[str, list[LearningResourceCompetency]]        # competency id -> course links
    include_drafts: bool


def load(db: Session, include_drafts: bool = False) -> Model:
    """Validated rows only, or validated + draft (rejected rows never take part)."""
    ok = ("validated", "draft") if include_drafts else ("validated",)
    regs = {r.id: r for r in db.scalars(select(Regulation).where(Regulation.review_status.in_(ok)))}
    obls = {o.id: o for o in db.scalars(select(RegulatoryObligation).where(RegulatoryObligation.review_status.in_(ok)))
            if o.regulation_id in regs}
    comps = {c.id: c for c in db.scalars(select(Competency).where(Competency.review_status.in_(ok)))}
    codes: dict[str, list[ObligationRoleMapping]] = defaultdict(list)
    for m in db.scalars(select(ObligationRoleMapping).where(ObligationRoleMapping.review_status.in_(ok))):
        if m.obligation_id in obls:
            codes[m.obligation_id].append(m)
    reqs: dict[str, list[RoleCompetencyRequirement]] = defaultdict(list)
    for r in db.scalars(select(RoleCompetencyRequirement).where(RoleCompetencyRequirement.review_status.in_(ok))):
        if r.obligation_id in obls and r.competency_id in comps:
            reqs[r.obligation_id].append(r)
    res: dict[str, list[LearningResourceCompetency]] = defaultdict(list)
    for x in db.scalars(select(LearningResourceCompetency).where(LearningResourceCompetency.review_status.in_(ok))):
        if x.competency_id in comps:
            res[x.competency_id].append(x)
    return Model(regs, obls, dict(codes), comps, dict(reqs), dict(res), include_drafts)


# ----------------------------------------------------------------------------- world indexes (cached per World)
def person_roles(world: World) -> dict[str, str | None]:
    """Organizational role = PIFOR target group selected by the deterministic PIFOR rules."""
    cache = getattr(world, "_rdna_roles", None)
    if cache is None:
        cache = {}
        for p in world.pop.active_persons():
            cache[p.person_id] = world.pifor.compute(p.category, p.primary_bu, p.role).target_group
        object.__setattr__(world, "_rdna_roles", cache)
    return cache


def code_index(world: World) -> dict[str, dict[str, Any]]:
    """PIFOR code -> {person_id: official compliance Obligation} for active persons."""
    cache = getattr(world, "_rdna_codes", None)
    if cache is None:
        cache = defaultdict(dict)
        for o in world.compliance.obligations.values():
            if o.kind != "training":
                continue
            for s in o.sources:
                if s.startswith("PIFOR "):
                    cache[s[6:].strip()][o.person_id] = o
        cache = dict(cache)
        object.__setattr__(world, "_rdna_codes", cache)
    return cache


def roles_for_code(world: World, code: str) -> list[str]:
    return sorted(world.pifor.group_names[k] for k, codes in world.pifor.groups.items() if code in codes)


def bu_of(world: World, pid: str) -> str:
    e = world.compliance.employees.get(pid)
    return e.bu_bucket if e else "Unknown"


# ----------------------------------------------------------------------------- analysis
@dataclass
class PersonGap:
    person_id: str
    competency_id: str
    required: int
    demonstrated: int
    state: str
    evidence: list[dict[str, Any]]
    linked: list[dict[str, Any]]          # official compliance obligations that tie the person to the requirement
    obligations: list[str]                # regulatory obligation ids requiring the competency for this person


@dataclass
class Analysis:
    model: Model
    scope_pids: set[str]
    limited: bool = False   # manager scope or BU/role filter: hide roles with nobody in scope
    obligation_people: dict[str, set[str]] = field(default_factory=dict)   # reg obligation -> affected pids
    obligation_roles: dict[str, list[str]] = field(default_factory=dict)
    comp_required: dict[str, int] = field(default_factory=dict)
    comp_obligations: dict[str, set[str]] = field(default_factory=lambda: defaultdict(set))
    gaps: dict[tuple[str, str], PersonGap] = field(default_factory=dict)
    resources: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    coverage_gaps: list[str] = field(default_factory=list)

    def gaps_for(self, cid: str) -> list[PersonGap]:
        return [g for (pid, c), g in self.gaps.items() if c == cid]

    def counts(self, cid: str | None = None) -> dict[str, int]:
        out = {SATISFIED: 0, GAP: 0, MISSING: 0}
        for (_, c), g in self.gaps.items():
            if cid is None or c == cid:
                out[g.state] += 1
        return out

    def metrics(self) -> dict[str, Any]:
        roles = {r for oid, pids in self.obligation_people.items() if pids for r in self.obligation_roles.get(oid, [])}
        gap_people = {pid for (pid, _), g in self.gaps.items() if g.state == GAP}
        missing_people = {pid for (pid, _), g in self.gaps.items() if g.state == MISSING} - gap_people
        return {
            "active_obligations": len(self.model.obligations),
            "roles_impacted": len(roles),
            "competency_gaps": sum(1 for g in self.gaps.values() if g.state == GAP),
            "employees_requiring_training": len(gap_people),
            "employees_missing_evidence": len(missing_people),
            "employees_in_scope_affected": len({p for s in self.obligation_people.values() for p in s}),
            "coverage_gaps": len(self.coverage_gaps),
        }


def analyze(world: World, model: Model, scope: set[str] | None, *, bu: str | None = None, regulation: str | None = None,
            role: str | None = None, competency: str | None = None) -> Analysis:
    roles = person_roles(world)
    idx = code_index(world)
    active = set(roles)
    pids = active if scope is None else (active & scope)
    if bu:
        pids = {p for p in pids if bu_of(world, p) == bu}
    if role:
        pids = {p for p in pids if roles.get(p) == role}
    a = Analysis(model=model, scope_pids=pids, limited=scope is not None or bool(bu) or bool(role))

    for oid, o in model.obligations.items():
        if regulation and o.regulation_id != regulation:
            continue
        reqs = model.requirements.get(oid, [])
        if competency and not any(r.competency_id == competency for r in reqs):
            continue
        codes = [m.pifor_code for m in model.codes.get(oid, [])]
        orl = sorted({r for c in codes for r in roles_for_code(world, c)})
        if role and role not in orl:
            continue
        people = {p for c in codes for p in idx.get(c, {}) if p in pids}
        a.obligation_roles[oid] = orl
        a.obligation_people[oid] = people
        for r in reqs:
            if competency and r.competency_id != competency:
                continue
            a.comp_required[r.competency_id] = max(a.comp_required.get(r.competency_id, 0), r.required_level)
            a.comp_obligations[r.competency_id].add(oid)
            for pid in people:
                key = (pid, r.competency_id)
                g = a.gaps.get(key)
                if g is None:
                    g = a.gaps[key] = PersonGap(pid, r.competency_id, 0, 0, MISSING, [], [], [])
                g.required = max(g.required, r.required_level)
                g.obligations.append(oid)
                for c in codes:
                    ob = idx.get(c, {}).get(pid)
                    if ob and not any(x["key"] == ob.key for x in g.linked):
                        g.linked.append({"key": ob.key, "pifor": c, "course_id": ob.course_id, "title": ob.title,
                                         "compliance": ob.compliance, "training_status": ob.training_status,
                                         "target_date": ob.target_date.isoformat() if ob.target_date else None})

    # evidence: completed catalogue courses that a mapping says develop the competency
    for (pid, cid), g in a.gaps.items():
        for link in model.resources.get(cid, []):
            hit = world.evidence.earliest_completion(pid, link.course_id)
            if hit:
                d, rec = hit
                g.evidence.append({"course_id": link.course_id, "level": link.level, "completion_date": d.isoformat(),
                                   "provider": rec.provider, "source_file": rec.source_file, "source_row": rec.source_row,
                                   "mapping_status": link.review_status})
        g.demonstrated = max((e["level"] for e in g.evidence), default=0)
        overdue = any(x["compliance"] == "Non-Compliant" for x in g.linked)
        if g.demonstrated >= g.required:
            g.state = SATISFIED
        elif g.demonstrated > 0 or overdue:
            g.state = GAP
        else:
            g.state = MISSING

    for cid, req in a.comp_required.items():
        rows = []
        for link in model.resources.get(cid, []):
            c = world.wf.catalogue.get(link.course_id)
            if not c:
                continue
            rows.append({"course_id": c.course_id, "title": c.title, "provider": c.provider, "level": link.level,
                         "duration_hours": c.duration_hours, "active": bool(c.active), "url": c.external_url,
                         "covers_requirement": link.level >= req, "mapping_status": link.review_status,
                         "confidence": link.confidence, "rationale": link.rationale})
        rows.sort(key=lambda r: (not r["covers_requirement"], not r["active"], r["level"], r["duration_hours"] or 0))
        a.resources[cid] = rows
        if not any(r["covers_requirement"] and r["active"] for r in rows):
            a.coverage_gaps.append(cid)
    return a


# ----------------------------------------------------------------------------- graph
LAYERS = ["regulation", "obligation", "role", "competency", "gap", "resource"]


def _edge_status(*statuses: str) -> str:
    return "draft" if "draft" in statuses else "validated"


def graph(world: World, a: Analysis) -> dict[str, Any]:
    m = a.model
    nodes: dict[str, dict[str, Any]] = {}
    edges: list[dict[str, Any]] = []

    def node(nid: str, layer: str, label: str, **kw: Any) -> None:
        if nid not in nodes:
            nodes[nid] = {"id": nid, "layer": layer, "label": label, **kw}

    for oid in a.obligation_roles:
        o = m.obligations[oid]
        reg = m.regulations[o.regulation_id]
        node(f"reg:{reg.id}", "regulation", reg.code or reg.title, sub=reg.title, status=reg.review_status,
             confidence=reg.confidence, provenance=reg.provenance)
        node(f"obl:{oid}", "obligation", o.reference or "Obligation", sub=o.description[:140], status=o.review_status,
             confidence=o.confidence, provenance=o.provenance, people=len(a.obligation_people.get(oid, ())))
        edges.append({"id": f"e:reg:{reg.id}>obl:{oid}", "source": f"reg:{reg.id}", "target": f"obl:{oid}",
                      "rel": "HAS_OBLIGATION", "status": _edge_status(o.review_status, reg.review_status),
                      "explanation": f"{reg.code} contains this obligation"
                                     + (f" ({o.reference})" if o.reference else "")
                                     + (". Source quote verified in the cited text." if o.quote_verified else ". Quote not verified."),
                      "evidence": [{"kind": o.source_type, "ref": o.source_ref, "location": o.source_location}]})
        mappings = m.codes.get(oid, [])
        for rl in a.obligation_roles[oid]:
            people = {p for p in a.obligation_people.get(oid, ()) if person_roles(world).get(p) == rl}
            if a.limited and not people:
                continue
            node(f"role:{rl}", "role", rl, sub="PIFOR target group", status="derived")
            codes = [mp.pifor_code for mp in mappings if rl in roles_for_code(world, mp.pifor_code)]
            edges.append({"id": f"e:obl:{oid}>role:{rl}", "source": f"obl:{oid}", "target": f"role:{rl}",
                          "rel": "APPLIES_TO_ROLE", "status": _edge_status(*[mp.review_status for mp in mappings]),
                          "people": len(people),
                          "explanation": f"The obligation is covered by PIFOR {', '.join(codes)}, which the PIFOR training list "
                                         f"assigns to the target group '{rl}'. {len(people)} employee(s) in scope.",
                          "evidence": [{"kind": "pifor_list", "ref": "IFCAM_PIFOR_Training_List_2026.xlsx", "location": rl}]
                                      + [{"kind": "mapping", "ref": f"PIFOR {mp.pifor_code}", "location": mp.rationale}
                                         for mp in mappings]})
    for cid, oids in a.comp_obligations.items():
        c = m.competencies[cid]
        cnt = a.counts(cid)
        node(f"comp:{cid}", "competency", c.name, sub=f"Required level {a.comp_required[cid]} ({LEVELS[a.comp_required[cid]]})",
             status=c.review_status, confidence=c.confidence, provenance=c.provenance, gap=cnt[GAP] > 0)
        node(f"gap:{cid}", "gap", f"{cnt[GAP]} verified gap{'s' if cnt[GAP] != 1 else ''}",
             sub=f"{cnt[MISSING]} missing evidence · {cnt[SATISFIED]} satisfied", status="derived", counts=cnt,
             gap=cnt[GAP] > 0)
        role_links: dict[str, list[RoleCompetencyRequirement]] = defaultdict(list)
        for oid in oids:
            for r in m.requirements.get(oid, []):
                if r.competency_id == cid:
                    for rl in a.obligation_roles.get(oid, []):
                        if f"role:{rl}" in nodes:
                            role_links[rl].append(r)
        for rl, reqs in role_links.items():
            lvl = max(r.required_level for r in reqs)
            edges.append({"id": f"e:role:{rl}>comp:{cid}", "source": f"role:{rl}", "target": f"comp:{cid}",
                          "rel": "REQUIRES_COMPETENCY", "status": _edge_status(*[r.review_status for r in reqs]),
                          "explanation": f"'{rl}' is subject to {len(reqs)} obligation(s) requiring {c.name} at level {lvl} "
                                         f"({LEVELS[lvl]}).",
                          "evidence": [{"kind": "requirement", "ref": r.obligation_id, "location": r.rationale} for r in reqs]})
        edges.append({"id": f"e:comp:{cid}>gap:{cid}", "source": f"comp:{cid}", "target": f"gap:{cid}", "rel": "OBSERVED_GAP",
                      "status": "derived",
                      "explanation": f"Calculated from course completions in scope: {cnt[GAP]} verified gap(s), "
                                     f"{cnt[MISSING]} without assessment evidence, {cnt[SATISFIED]} satisfied.",
                      "evidence": [{"kind": "calculation", "ref": "completion evidence x resource levels", "location": None}]})
        res = a.resources.get(cid, [])
        for r in [x for x in res if x["covers_requirement"] and x["active"]][:4]:
            node(f"res:{r['course_id']}", "resource", r["title"], sub=f"{r['provider']} · level {r['level']}",
                 status=r["mapping_status"], course_id=r["course_id"])
            edges.append({"id": f"e:gap:{cid}>res:{r['course_id']}", "source": f"gap:{cid}", "target": f"res:{r['course_id']}",
                          "rel": "DEVELOPS_COMPETENCY", "status": r["mapping_status"], "learning": True,
                          "explanation": f"{r['title']} develops {c.name} up to level {r['level']} ({LEVELS[r['level']]}). "
                                         + (r["rationale"] or ""),
                          "evidence": [{"kind": "catalogue", "ref": r["course_id"], "location": r["provider"]}]})
        if cid in a.coverage_gaps:
            node(f"cov:{cid}", "resource", "No covering course", sub="Learning coverage gap", status="coverage_gap")
            edges.append({"id": f"e:gap:{cid}>cov:{cid}", "source": f"gap:{cid}", "target": f"cov:{cid}", "rel": "COVERAGE_GAP",
                          "status": "derived", "explanation": f"No active catalogue course is mapped to {c.name} at level "
                                                              f"{a.comp_required[cid]} or above.", "evidence": []})
    return {"layers": LAYERS, "nodes": list(nodes.values()), "edges": edges}

