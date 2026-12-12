"""Deterministic, scope-bound tools used by the agents. The session scope is captured
server-side when the toolbox is created: the model can never widen it through arguments.
All values come from the same World that feeds the dashboards (FD 2.12 / 2.13)."""
from __future__ import annotations

import math
import re
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any, Callable

from ..engine.compliance import AT_RISK, COMPLETED, NON_COMPLIANT, compliance_rates, rates_by_bu, training_level_rates
from ..engine.world import World
from ..security import UserSession, learning_scope

NOT_AUTHORIZED = {"status": "not_authorized",
                  "message": "This information is outside the session's authorized scope and cannot be shared."}


def _fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", (s or "").lower()) if not unicodedata.combining(c))


def _tok(s: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", _fold(s)) if len(t) > 1]


@dataclass
class Toolbox:
    world: World
    user: UserSession
    calls: list[dict[str, Any]] = field(default_factory=list)

    # ------------------------------------------------------------------ scope helpers
    @property
    def scope(self) -> set[str] | None:
        return learning_scope(self.world, self.user)

    def scope_ids(self) -> set[str]:
        s = self.scope
        return {p.person_id for p in self.world.pop.active_persons()} if s is None else s

    def _log(self, name: str, args: dict[str, Any], result: Any) -> Any:
        status = result.get("status") if isinstance(result, dict) else "ok"
        self.calls.append({"tool": name, "args": args, "status": status or "ok"})
        return result

    def _obl(self, o) -> dict[str, Any]:
        return {"title": o.title, "kind": o.kind, "target_date": o.target_date.isoformat() if o.target_date else None,
                "compliance": o.compliance, "training_status": o.training_status,
                "completion_date": o.completion_date.isoformat() if o.completion_date else None,
                "source": ", ".join(o.sources[:3])}

    def _person_card(self, pid: str) -> dict[str, Any]:
        p = self.world.pop.persons[pid]
        e = self.world.compliance.employees.get(pid)
        return {"name": p.full_name, "bu": e.bu_bucket if e else None, "status": e.status if e else None,
                "next_deadline": e.next_deadline.isoformat() if e and e.next_deadline else None,
                "non_compliant_obligations": e.counts[NON_COMPLIANT] if e else None,
                "at_risk_obligations": e.counts[AT_RISK] if e else None}

    # ------------------------------------------------------------------ tools
    def my_compliance(self) -> dict[str, Any]:
        if self.user.role != "Employee":
            return self._log("my_compliance", {}, {"status": "not_applicable", "message": "personal view is for Employee sessions"})
        pid = self.user.person_id
        e = self.world.compliance.employees.get(pid)
        obls = self.world.compliance.obligations_of(pid)
        pending = [self._obl(o) for o in sorted(obls, key=lambda x: (x.target_date or self.world.ref))
                   if o.training_status != COMPLETED and o.kind == "training"]
        certs = [self._obl(o) for o in obls if o.kind == "certification"]
        upcoming = [o for o in obls if o.training_status != COMPLETED and o.target_date and o.target_date >= self.world.ref]
        nxt = min(upcoming, key=lambda o: o.target_date) if upcoming else None
        res = {"status": "ok", "reference_date": self.world.ref.isoformat(),
               "employee_status": e.status if e else "unavailable",
               "eligibility_note": e.eligibility_diagnostic if e else None,
               "obligation_counts": e.counts if e else None,
               "rates": compliance_rates(self.world.compliance, {pid}),
               "pending_mandatory_training": pending[:40], "pending_total": len(pending),
               "certification_obligations": certs,
               "next_deadline": ({"title": nxt.title, "target_date": nxt.target_date.isoformat(), "compliance": nxt.compliance}
                                 if nxt else None),
               "next_deadline_note": None if nxt else "no upcoming deadline on or after the reference date (overdue items are listed as Non-Compliant)"}
        return self._log("my_compliance", {}, res)

    def my_recommendations(self) -> dict[str, Any]:
        if self.user.role != "Employee":
            return self._log("my_recommendations", {}, {"status": "not_applicable"})
        email = self.user.email.lower()
        recs = [a for a in self.world.wf.assignments if a.email.lower() == email and a.type == "Recommendation"]
        out = []
        for a in recs:
            c = self.world.wf.catalogue.get(a.course_id)
            out.append({"course_id": a.course_id, "title": c.title if c else None, "provider": c.provider if c else None,
                        "url": c.external_url if c else None, "status": a.status})
        sugg = self.suggest_for_person(self.user.person_id, limit=5)
        return self._log("my_recommendations", {}, {"status": "ok", "manager_recommendations": out,
                                                    "grounded_suggestions": sugg.get("courses", [])})

    def team_compliance(self) -> dict[str, Any]:
        if self.user.role != "Manager":
            return self._log("team_compliance", {}, {"status": "not_applicable", "message": "team view is for Manager sessions"})
        ids = self.scope_ids()
        rates = compliance_rates(self.world.compliance, ids)
        at_risk = [self._person_card(i) for i in sorted(ids, key=lambda x: self.world.pop.persons[x].full_name)
                   if self.world.compliance.employees[i].status == AT_RISK]
        nc = [self._person_card(i) for i in sorted(ids, key=lambda x: self.world.pop.persons[x].full_name)
              if self.world.compliance.employees[i].status == NON_COMPLIANT]
        return self._log("team_compliance", {}, {"status": "ok", "reference_date": self.world.ref.isoformat(),
                                                 "team_size": len(ids), "rates": rates, "at_risk_reports": at_risk,
                                                 "non_compliant_reports": nc[:60], "non_compliant_total": len(nc)})

    def find_person(self, query: str) -> dict[str, Any]:
        q = _fold(query).strip()
        if not q:
            return self._log("find_person", {"query": query}, {"status": "not_found"})
        ids = self.scope_ids()
        hits = [pid for pid in ids if q in _fold(self.world.pop.persons[pid].full_name) or q == self.world.pop.persons[pid].email.lower()]
        if not hits:
            # never reveal whether someone outside the scope exists
            return self._log("find_person", {"query": query}, NOT_AUTHORIZED)
        return self._log("find_person", {"query": query}, {"status": "ok", "matches": [self._person_card(h) | {"person_id": h} for h in hits[:10]]})

    def employee_compliance(self, person_query: str) -> dict[str, Any]:
        f = self.find_person(person_query)
        if f.get("status") != "ok":
            return self._log("employee_compliance", {"person": person_query}, NOT_AUTHORIZED)
        pid = f["matches"][0]["person_id"]
        obls = self.world.compliance.obligations_of(pid)
        res = {"status": "ok", "employee": self._person_card(pid),
               "obligations": [self._obl(o) for o in sorted(obls, key=lambda o: (o.compliance != NON_COMPLIANT, o.target_date or self.world.ref))][:40]}
        return self._log("employee_compliance", {"person": person_query}, res)

    def company_compliance(self, bu: str | None = None, category: str | None = None) -> dict[str, Any]:
        if self.user.role != "Training":
            return self._log("company_compliance", {"bu": bu}, NOT_AUTHORIZED)
        ids = {p.person_id for p in self.world.pop.active_persons()
               if (not bu or self.world.compliance.employees[p.person_id].bu_bucket == bu) and (not category or p.category == category)}
        res = {"status": "ok", "reference_date": self.world.ref.isoformat(), "filters": {"bu": bu, "category": category},
               "rates": compliance_rates(self.world.compliance, ids),
               "by_bu": [{"bu": r["bu"], "employees": r["active_employees"], "obligation_rate": r["obligation_rate"]["display"],
                          "employee_rate": r["employee_rate"]["display"], "non_compliant_employees": r["employee_status"][NON_COMPLIANT],
                          "at_risk_employees": r["employee_status"][AT_RISK], "unresolved": r["employee_status"]["Unresolved"]}
                         for r in rates_by_bu(self.world.compliance, self.world.pop, ids)]}
        return self._log("company_compliance", {"bu": bu, "category": category}, res)

    def overdue_training(self, bu: str | None = None) -> dict[str, Any]:
        if self.user.role not in ("Training", "Manager"):
            return self._log("overdue_training", {}, NOT_AUTHORIZED)
        ids = self.scope_ids()
        per_course: Counter = Counter()
        per_bu: Counter = Counter()
        total = 0
        for o in self.world.compliance.obligations.values():
            if o.person_id not in ids or o.kind != "training" or o.compliance != NON_COMPLIANT:
                continue
            e = self.world.compliance.employees[o.person_id]
            if bu and e.bu_bucket != bu:
                continue
            total += 1
            per_course[o.title] += 1
            per_bu[e.bu_bucket] += 1
        return self._log("overdue_training", {"bu": bu}, {"status": "ok", "reference_date": self.world.ref.isoformat(),
                                                           "overdue_training_obligations": total,
                                                           "by_course": per_course.most_common(15),
                                                           "by_bu": per_bu.most_common()})

    def ifcam_changes(self) -> dict[str, Any]:
        if self.user.role != "Training":
            return self._log("ifcam_changes", {}, NOT_AUTHORIZED)
        r = self.world.ifcam
        exc = Counter(e["code"] for e in r.exceptions)
        samples = defaultdict(list)
        for e in r.exceptions:
            if len(samples[e["code"]]) < 3:
                samples[e["code"]].append({"external_id": e.get("external_id"), "message": e.get("message")})
        mv = [{"movement_id": m["movement_id"], "scenario": m["scenario"], "status": m.get("status")} for m in self.world.pop.movement_log]
        return self._log("ifcam_changes", {}, {"status": "ok", "stats": {k: v for k, v in r.stats.items() if k != "exceptions_by_code"},
                                               "exceptions_by_code": dict(exc), "exception_examples": dict(samples),
                                               "movements": mv, "quarantined": r.quarantined})

    def kpis(self, bu: str | None = None, category: str | None = None) -> dict[str, Any]:
        if self.user.role not in ("Training", "Manager"):
            return self._log("kpis", {}, NOT_AUTHORIZED)
        if self.user.role == "Manager" and (bu or category):
            bu = category = None
        ids = {i for i in self.scope_ids() if (not bu or self.world.compliance.employees[i].bu_bucket == bu)
               and (not category or self.world.pop.persons[i].category == category)}
        k = self.world.kpis(ids)
        slim = {kk: k[kk] for kk in ("interval", "population", "training_requests", "implemented_trainings", "approved_requests",
                                     "implementation_rate", "training_status", "total_training_hours", "average_training_hours",
                                     "distinct_courses", "individual_participations", "coverage", "trend_note")}
        slim["compliance"] = {kk: k["compliance"][kk] for kk in ("obligation_rate", "training_obligation_rate", "employee_rate", "employee_status")}
        slim["compliance_by_bu"] = [{"bu": b["bu"], "obligation_rate": b["obligation_rate"]["display"],
                                     "employee_rate": b["employee_rate"]["display"], "employees": b["active_employees"]}
                                    for b in k["compliance_by_bu"]]
        return self._log("kpis", {"bu": bu, "category": category}, {"status": "ok", "scope": self.user.role, **slim})

    def risk_forecast(self, days: int = 30) -> dict[str, Any]:
        """Predictive compliance: which currently non-overdue obligations become Non-Compliant
        within N days if nothing is completed (deterministic projection of the same rules)."""
        if self.user.role not in ("Training", "Manager", "Employee"):
            return self._log("risk_forecast", {"days": days}, NOT_AUTHORIZED)
        days = max(1, min(int(days or 30), 365))
        ids = self.scope_ids()
        horizon = self.world.ref + timedelta(days=days)
        people: dict[str, list] = defaultdict(list)
        causes: Counter = Counter()
        for o in self.world.compliance.obligations.values():
            if o.person_id not in ids or o.compliance == NON_COMPLIANT or o.training_status == COMPLETED:
                continue
            if o.target_date and o.target_date < horizon:
                people[o.person_id].append(o)
                if o.kind == "certification":
                    causes["expiring certifications"] += 1
                elif any(s.startswith("Assignment") for s in o.sources):
                    causes["mandatory assignments due"] += 1
                else:
                    causes["PIFOR mandatory trainings due"] += 1
        rows = []
        for pid, obls in sorted(people.items(), key=lambda kv: min(o.target_date for o in kv[1])):
            p = self.world.pop.persons[pid]
            rows.append({"name": p.full_name, "bu": self.world.compliance.employees[pid].bu_bucket,
                         "items": [{"title": o.title, "kind": o.kind, "target_date": o.target_date.isoformat(),
                                    "current_status": o.compliance} for o in sorted(obls, key=lambda o: o.target_date)]})
        actions = []
        if causes.get("expiring certifications"):
            actions.append("Schedule certification renewals and register the renewal for Training validation.")
        if causes.get("PIFOR mandatory trainings due") or causes.get("mandatory assignments due"):
            actions.append("Ask the employees to complete the listed mandatory trainings before their target dates.")
        if self.user.role == "Manager" and rows:
            actions.append("Send reminders to the listed direct reports from the team dashboard.")
        if self.user.role == "Training" and rows:
            actions.append("Notify the responsible managers of the employees listed.")
        priority = "High" if len(rows) >= 10 else ("Medium" if rows else "Low")
        return self._log("risk_forecast", {"days": days}, {
            "status": "ok", "reference_date": self.world.ref.isoformat(), "horizon_end": horizon.isoformat(),
            "employees_at_risk_of_non_compliance": len(rows), "causes": dict(causes), "employees": rows[:50],
            "already_non_compliant_employees": sum(1 for i in ids if self.world.compliance.employees[i].status == NON_COMPLIANT),
            "proposed_actions": actions, "priority": priority,
            "method": "deterministic projection: incomplete obligations whose target/expiry date falls before the horizon",
            "approval_note": "Proposed actions require approval by an authorized manager or Training administrator."})

    def compliance_trend(self, days: int = 30) -> dict[str, Any]:
        """How compliance changed over the last N days in scope: the FD rules recomputed at the earlier date for the
        current workforce (see services/forecast.py). Not a provider-activity trend."""
        if self.user.role not in ("Training", "Manager", "Employee"):
            return self._log("compliance_trend", {"days": days}, NOT_AUTHORIZED)
        from ..services import forecast as fc

        days = max(7, min(int(days or 30), 365))
        ids = self.scope_ids()
        ref = self.world.ref
        start = ref - timedelta(days=days)
        prev, cur = fc.snapshot(self.world, ids, start), fc.snapshot(self.world, ids, ref)
        newly: Counter = Counter()
        newly_bu: Counter = Counter()
        completed = 0
        for pid in ids:
            e = self.world.compliance.employees.get(pid)
            for o in self.world.compliance.obligations_of(pid):
                if o.completion_date and start < o.completion_date <= ref:
                    completed += 1
                if o.compliance == NON_COMPLIANT and o.target_date and start <= o.target_date < ref:
                    newly[o.title] += 1
                    newly_bu[e.bu_bucket if e else "Unknown"] += 1
        pr, cr = prev["obligation_rate"]["rate"], cur["obligation_rate"]["rate"]
        series = [fc.snapshot(self.world, ids, d) for d in fc.series_dates(ref, 6, 0) if d <= ref]
        res = {"status": "ok", "reference_date": ref.isoformat(), "compare_date": start.isoformat(), "days": days,
               "scope_employees": len(ids),
               "previous": {"obligation_rate": prev["obligation_rate"], "employee_rate": prev["employee_rate"],
                            "employee_status": prev["employee_status"]},
               "current": {"obligation_rate": cur["obligation_rate"], "employee_rate": cur["employee_rate"],
                           "employee_status": cur["employee_status"]},
               "delta_points": None if pr is None or cr is None else round(cr - pr, 2),
               "newly_overdue_obligations": sum(newly.values()), "newly_overdue_by_course": newly.most_common(5),
               "newly_overdue_by_bu": newly_bu.most_common(5) if self.user.role == "Training" else [],
               "completed_in_period": completed,
               "series": [{"date": s["date"], "obligation_rate": s["obligation_rate"]["display"],
                           "employee_rate": s["employee_rate"]["display"]} for s in series],
               "method": fc.METHOD_HISTORY}
        return self._log("compliance_trend", {"days": days}, res)

    def gap_courses(self, limit: int = 8) -> dict[str, Any]:
        """Catalogue courses that would close the most open (overdue or at-risk) training obligations in scope."""
        if self.user.role not in ("Training", "Manager"):
            return self._log("gap_courses", {}, NOT_AUTHORIZED)
        ids = self.scope_ids()
        per: dict[str, dict[str, Any]] = {}
        for o in self.world.compliance.obligations.values():
            if (o.person_id not in ids or o.kind != "training" or o.training_status == COMPLETED or not o.course_id
                    or o.compliance not in (NON_COMPLIANT, AT_RISK)):
                continue
            d = per.setdefault(o.course_id, {"open": 0, "overdue": 0, "at_risk": 0, "people": set()})
            d["open"] += 1
            d["overdue" if o.compliance == NON_COMPLIANT else "at_risk"] += 1
            d["people"].add(o.person_id)
        out = []
        for cid, d in sorted(per.items(), key=lambda kv: (-kv[1]["open"], kv[0]))[:limit]:
            c = self.world.wf.catalogue.get(cid)
            out.append({"course_id": cid, "title": c.title if c else cid, "provider": c.provider if c else None,
                        "url": c.external_url if c else None, "duration_hours": c.duration_hours if c else None,
                        "open": d["open"], "overdue": d["overdue"], "at_risk": d["at_risk"], "employees": len(d["people"]),
                        "reason": f"closes {d['open']} open obligation(s) for {len(d['people'])} employee(s) in your scope"})
        return self._log("gap_courses", {"limit": limit}, {"status": "ok", "reference_date": self.world.ref.isoformat(),
                                                            "courses": out})

    # ------------------------------------------------------------------ catalogue retrieval
    def _course_docs(self) -> dict[str, list[str]]:
        cache = getattr(self.world, "_course_docs", None)
        if cache is not None:
            return cache
        extra: dict[str, list[str]] = defaultdict(list)
        for a in self.world.wf.activities:
            if a.course_id and a.provider in ("LinkedIn", "Pluralsight"):
                extra[a.course_id].append(a.title)
        docs = {}
        for cid, c in self.world.wf.catalogue.items():
            docs[cid] = _tok(" ".join([c.title, c.title, c.description, c.category, c.provider] + extra.get(cid, [])[:3]))
        object.__setattr__(self.world, "_course_docs", docs)
        return docs

    def catalogue_search(self, query: str, limit: int = 8, active_only: bool = True) -> dict[str, Any]:
        docs = self._course_docs()
        q = _tok(query)
        if not q:
            return self._log("catalogue_search", {"query": query}, {"status": "ok", "courses": []})
        n = len(docs)
        df = Counter(t for d in docs.values() for t in set(d))
        scores = []
        for cid, d in docs.items():
            c = self.world.wf.catalogue[cid]
            if active_only and not c.active:
                continue
            tf = Counter(d)
            s = sum((tf[t] / (1 + len(d) / 20)) * math.log(1 + n / (1 + df[t])) for t in q if t in tf)
            if s > 0:
                scores.append((s, cid))
        scores.sort(key=lambda x: (-x[0], x[1]))
        out = []
        for s, cid in scores[:limit]:
            c = self.world.wf.catalogue[cid]
            out.append({"course_id": cid, "title": c.title, "provider": c.provider, "category": c.category,
                        "duration_hours": c.duration_hours, "cost_eur": c.cost_eur, "url": c.external_url,
                        "description": c.description, "score": round(s, 3),
                        "grounding": "catalogue entry (URL from catalogue; synthetic navigation fixture)"})
        return self._log("catalogue_search", {"query": query}, {"status": "ok", "courses": out})

    def suggest_for_person(self, person_id: str, limit: int = 5) -> dict[str, Any]:
        if self.scope is not None and person_id not in self.scope:
            return self._log("suggest_for_person", {"person_id": person_id}, NOT_AUTHORIZED)
        obls = self.world.compliance.obligations_of(person_id)
        gaps = [o for o in obls if o.kind == "training" and o.training_status != COMPLETED]
        out = []
        for o in sorted(gaps, key=lambda x: (x.compliance != NON_COMPLIANT, x.target_date or self.world.ref))[:limit]:
            c = self.world.wf.catalogue.get(o.course_id or "")
            if c:
                out.append({"course_id": c.course_id, "title": c.title, "provider": c.provider, "url": c.external_url,
                            "reason": f"open obligation ({o.compliance}, target {o.target_date.isoformat() if o.target_date else 'unavailable'})"})
        titles = " ".join(a.title for a in self.world.activities_of(person_id)[-20:])
        if len(out) < limit and titles:
            done = {a.course_id for a in self.world.activities_of(person_id)}
            for c in self.catalogue_search(titles, limit=limit * 3).get("courses", []):
                if c["course_id"] in done or any(x["course_id"] == c["course_id"] for x in out):
                    continue
                out.append({**c, "reason": "related to your recent learning activity"})
                if len(out) >= limit:
                    break
        return self._log("suggest_for_person", {"person_id": person_id}, {"status": "ok", "courses": out})

    # ------------------------------------------------------------------ registry for LLM tool use
    def registry(self) -> dict[str, tuple[Callable[..., Any], dict[str, Any], str]]:
        s = {"type": "object", "properties": {}, "additionalProperties": False}
        reg: dict[str, tuple[Callable[..., Any], dict[str, Any], str]] = {
            "risk_forecast": (self.risk_forecast, {"type": "object", "properties": {"days": {"type": "integer", "minimum": 1, "maximum": 365}}},
                              "Employees/obligations that will become Non-Compliant within N days if not completed (in scope)."),
            "catalogue_search": (self.catalogue_search, {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]},
                                 "Search the course catalogue (grounded; returns catalogue URLs only)."),
            "employee_compliance": (self.employee_compliance, {"type": "object", "properties": {"person_query": {"type": "string"}}, "required": ["person_query"]},
                                    "Compliance details for one employee by name/email, only if inside the session scope."),
        }
        if self.user.role in ("Employee", "Manager", "Training"):
            reg["compliance_trend"] = (self.compliance_trend, {"type": "object", "properties": {"days": {"type": "integer", "minimum": 7, "maximum": 365}}},
                                       "How compliance changed over the last N days in scope (FD rules recomputed at the earlier date).")
        if self.user.role in ("Manager", "Training"):
            reg["gap_courses"] = (self.gap_courses, s, "Catalogue courses that would close the most open obligations in scope.")
        if self.user.role == "Employee":
            reg["my_compliance"] = (self.my_compliance, s, "The employee's own status, pending mandatory training and next deadline.")
            reg["my_recommendations"] = (self.my_recommendations, s, "Manager recommendations and grounded course suggestions for the employee.")
        if self.user.role == "Manager":
            reg["team_compliance"] = (self.team_compliance, s, "Direct-report compliance (same values as the team dashboard).")
            reg["overdue_training"] = (self.overdue_training, s, "Overdue (Non-Compliant) training obligations in scope.")
            reg["kpis"] = (self.kpis, s, "Team KPI dictionary values.")
        if self.user.role == "Training":
            reg["company_compliance"] = (self.company_compliance, {"type": "object", "properties": {"bu": {"type": "string"}, "category": {"type": "string", "enum": ["KLx_Int", "KLx_Ext"]}}},
                                         "Company and BU compliance (same values as the Training dashboard).")
            reg["overdue_training"] = (self.overdue_training, {"type": "object", "properties": {"bu": {"type": "string"}}}, "Overdue training obligations by course and BU.")
            reg["ifcam_changes"] = (self.ifcam_changes, s, "Latest IFCAM directory synchronization results and exceptions.")
            reg["kpis"] = (self.kpis, {"type": "object", "properties": {"bu": {"type": "string"}, "category": {"type": "string"}}}, "Executive KPI dictionary values.")
        return reg
