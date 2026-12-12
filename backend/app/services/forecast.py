"""Compliance intelligence: recomputed history, projection, on-time estimate and risk register.

No business rule changes here. A status "as of" a date d applies the FD 3.6 rules of
engine/compliance.py with reference date d to the obligations of the current workforce, using
only the completion evidence dated on or before d:

* training: completed on/before d -> Compliant; no target -> Compliant; target before d ->
  Non-Compliant; d inside the warning window -> At Risk; otherwise Compliant;
* certification: d after expiry -> Non-Compliant; inside the warning window -> At Risk.

Before the reference date an obligation counts only once it existed (holder's entry date,
assignment date, certificate obtained date). After it, nothing new is assumed to be completed:
that is the deterministic no-action projection. On the reference date itself the official
statuses are returned, so every series meets the dashboards exactly.

The statistical layer is kept apart: the share of past-due training obligations that were
completed on time when they were still open the same number of days before their deadline.
"""
from __future__ import annotations

import bisect
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Iterable

from ..engine.compliance import (AT_RISK, COMPLIANT, IN_PROGRESS, NON_COMPLIANT, NOT_APPLICABLE, UNRESOLVED,
                                 rate_block)
from ..engine.kpis import provider_coverage
from ..engine.world import World

RISK_ORDER = ["Critical", "High", "Medium", "Low"]
HIGH_DAYS = 15
METHOD_HISTORY = ("Recomputed: the FD rules evaluated at each date for the current workforce, using only completion "
                  "evidence dated up to that day. It is not a stored history.")
METHOD_PROJECTION = "No-action projection: deadlines and expiries pass and nothing more is completed."
METHOD_ESTIMATE = ("Statistical estimate: share of past-due training obligations that were completed on time when they "
                   "were still open the same number of days before their deadline.")


@dataclass
class _Obl:
    key: str
    pid: str
    kind: str
    title: str
    course_id: str | None
    target: date | None
    window: int
    done: date | None
    start: date | None
    chain: list[Any] | None
    official: str
    source_type: str


def _cert_counts(c: Any, d: date) -> bool:
    return c.validation_state == "Validated" and c.role_relevant and (c.validated_at is None or c.validated_at <= d)


def _source_type(sources: list[str]) -> str:
    kinds = []
    if any(s.startswith("PIFOR") for s in sources):
        kinds.append("PIFOR")
    if any(s.startswith("Assignment") for s in sources):
        kinds.append("Assignment")
    if any(s.startswith("Certification") for s in sources):
        kinds.append("Certification")
    return " + ".join(kinds) or "Other"


def _prepared(world: World) -> dict[str, list[_Obl]]:
    cache = getattr(world, "_forecast_obls", None)
    if cache is not None:
        return cache
    asg = {a.assignment_id: a for a in world.wf.assignments}
    certs = {c.cert_id: c for c in world.wf.certifications}
    by_pid: dict[str, list[_Obl]] = defaultdict(list)
    for o in world.compliance.obligations.values():
        p = world.pop.persons[o.person_id]
        start: date | None = None
        chain = None
        if o.kind == "training":
            starts: list[date | None] = []
            for s in o.sources:
                if s.startswith("Assignment "):
                    a = asg.get(s.split(" ", 1)[1])
                    starts.append(a.assigned_date if a else None)
                else:
                    starts.append(p.entry_date)
            start = None if any(x is None for x in starts) or not starts else min(starts)  # type: ignore[type-var]
        else:
            chain = [certs[s.split(" ", 1)[1]] for s in o.sources if s.split(" ", 1)[1] in certs]
            obtained = [c.obtained for c in chain if c.obtained]
            start = min(obtained) if obtained else None
        by_pid[o.person_id].append(_Obl(
            key=o.key, pid=o.person_id, kind=o.kind, title=o.title, course_id=o.course_id, target=o.target_date,
            window=o.window_days, done=o.completion_date, start=start, chain=chain, official=o.compliance,
            source_type=_source_type(o.sources)))
    out = dict(by_pid)
    object.__setattr__(world, "_forecast_obls", out)
    return out


def _status_at(o: _Obl, d: date, ref: date) -> str | None:
    """Status of one obligation as of d, or None when it did not exist yet."""
    if d == ref:
        return o.official
    if d < ref and o.start is not None and o.start > d and o.kind == "training":
        return None
    if o.kind == "training":
        if o.done and o.done <= d:
            return COMPLIANT
        if o.target is None:
            return COMPLIANT
        if o.target < d:
            return NON_COMPLIANT
        return AT_RISK if d >= o.target - timedelta(days=o.window) else COMPLIANT
    expiry = o.target
    if d < ref:
        current = None
        for c in o.chain or []:
            if c.obtained and c.obtained <= d and _cert_counts(c, d):
                current = c
        if current is None:
            return None
        expiry = current.expiry
    if expiry is None:
        return COMPLIANT
    if d > expiry:
        return NON_COMPLIANT
    return AT_RISK if d >= expiry - timedelta(days=o.window) else COMPLIANT


def snapshot(world: World, ids: Iterable[str], d: date) -> dict[str, Any]:
    """Obligation and employee rates for the scope as of d (official values on the reference date)."""
    ref = world.ref
    obls = _prepared(world)
    o_status: Counter = Counter()
    t_total = t_done = 0
    e_status: Counter = Counter()
    for pid in ids:
        p = world.pop.persons[pid]
        if d < ref and p.entry_date and p.entry_date > d:
            continue
        sts = []
        for o in obls.get(pid, []):
            s = _status_at(o, d, ref)
            if s is None:
                continue
            sts.append(s)
            o_status[s] += 1
            if o.kind == "training":
                t_total += 1
                if o.done and o.done <= d:
                    t_done += 1
        if d == ref:
            e = world.compliance.employees.get(pid)
            est = e.status if e else NOT_APPLICABLE
        elif NON_COMPLIANT in sts:
            est = NON_COMPLIANT
        elif not p.bu_supported:
            est = UNRESOLVED
        elif AT_RISK in sts:
            est = AT_RISK
        elif sts:
            est = COMPLIANT
        else:
            est = NOT_APPLICABLE
        e_status[est] += 1
    den = sum(o_status.values())
    concerned = e_status[COMPLIANT] + e_status[AT_RISK] + e_status[NON_COMPLIANT]
    return {
        "date": d.isoformat(),
        "projection": d > ref,
        "obligation_rate": rate_block(o_status[COMPLIANT] + o_status[AT_RISK], den),
        "employee_rate": rate_block(concerned - e_status[NON_COMPLIANT], concerned),
        "training_completion": rate_block(t_done, t_total),
        "obligation_status": {s: o_status[s] for s in (COMPLIANT, AT_RISK, NON_COMPLIANT)},
        "employee_status": {s: e_status[s] for s in (COMPLIANT, AT_RISK, NON_COMPLIANT, UNRESOLVED, NOT_APPLICABLE)},
    }


def _month_end(y: int, m: int) -> date:
    return (date(y + (m == 12), 1 if m == 12 else m + 1, 1)) - timedelta(days=1)


def series_dates(ref: date, back: int, forward: int) -> list[date]:
    out = []
    for k in range(-back, forward + 1):
        idx = ref.year * 12 + ref.month - 1 + k
        me = _month_end(idx // 12, idx % 12 + 1)
        if me != ref and (k != 0 or me > ref):
            out.append(me)
    out.append(ref)
    return sorted(set(out))


def trend(world: World, ids: set[str], back: int = 12, forward: int = 3, compare_days: int = 30) -> dict[str, Any]:
    ref = world.ref
    points = [snapshot(world, ids, d) for d in series_dates(ref, back, forward)]
    prev = snapshot(world, ids, ref - timedelta(days=compare_days))
    cur = next(p for p in points if p["date"] == ref.isoformat())
    return {"reference_date": ref.isoformat(), "points": points, "current": cur, "previous": prev,
            "compare_days": compare_days, "method": {"history": METHOD_HISTORY, "projection": METHOD_PROJECTION}}


def completions_by_month(world: World, ids: set[str], months: int = 24) -> dict[str, Any]:
    ref = world.ref
    first = date(ref.year - (months // 12), ref.month, 1)
    per: dict[str, Counter] = defaultdict(Counter)
    for o in world.compliance.obligations.values():
        if o.person_id not in ids or o.kind != "training" or not o.completion_date or o.completion_date < first:
            continue
        prov = o.evidence[0]["provider"] if o.evidence else "Unknown"
        per[o.completion_date.strftime("%Y-%m")][prov] += 1
    labels = []
    idx = first.year * 12 + first.month - 1
    end_idx = ref.year * 12 + ref.month - 1
    while idx <= end_idx:
        labels.append(f"{idx // 12:04d}-{idx % 12 + 1:02d}")
        idx += 1
    cov = provider_coverage(world.wf.activities)
    return {"months": [{"month": m, "total": sum(per[m].values()), "by_provider": dict(per[m])} for m in labels],
            "coverage": cov,
            "note": "Completions of mandatory training obligations, dated by completion evidence. Each provider only "
                    "covers its supplied period (see coverage), so months outside a provider's coverage are not zero "
                    "activity, just missing data."}


# ------------------------------------------------------------------------------------- estimates
def _base(world: World) -> list[int]:
    cache = getattr(world, "_forecast_base", None)
    if cache is not None:
        return cache
    ref = world.ref
    s = []
    for o in world.compliance.obligations.values():
        if o.kind != "training" or not o.target_date or o.target_date >= ref:
            continue
        if o.completion_date and o.completion_date <= o.target_date:
            s.append((o.target_date - o.completion_date).days)
        else:
            s.append(-1)
    s.sort()
    object.__setattr__(world, "_forecast_base", s)
    return s


def on_time_estimate(world: World, days_left: int) -> dict[str, Any]:
    """P(completed by the deadline | still open `days_left` days before it), from past-due obligations."""
    s = _base(world)
    d = max(0, int(days_left))
    n = bisect.bisect_left(s, d)
    ok = n - bisect.bisect_left(s, 0)
    return {"probability": round(ok / n, 4) if n else None, "completed_on_time": ok, "sample": n, "days_left": d}


def base_rate_table(world: World) -> list[dict[str, Any]]:
    return [on_time_estimate(world, d) | {"label": f"open {d} days before the deadline"} for d in (7, 15, 30, 60, 90)]


def projection(world: World, ids: set[str], horizon: int) -> dict[str, Any]:
    ref = world.ref
    d = ref + timedelta(days=horizon)
    det = snapshot(world, ids, d)
    expected = 0.0
    becoming = 0
    for pid in ids:
        for o in _prepared(world).get(pid, []):
            if o.kind != "training" or o.done or not o.target or not (ref <= o.target < d):
                continue
            becoming += 1
            expected += on_time_estimate(world, (o.target - ref).days)["probability"] or 0.0
    num, den = det["obligation_rate"]["numerator"], det["obligation_rate"]["denominator"]
    est_rate = (num + expected) / den * 100 if den else None
    return {"horizon_days": horizon, "date": d.isoformat(), "deterministic": det,
            "obligations_reaching_deadline": becoming, "expected_on_time_completions": round(expected, 1),
            "estimate": {"obligation_rate": None if est_rate is None else round(est_rate, 2),
                         "display": "N/A" if est_rate is None else f"{est_rate:.2f}%", "method": METHOD_ESTIMATE}}


# ------------------------------------------------------------------------------------- risk register
def _manager_name(world: World, pid: str) -> tuple[str | None, str | None]:
    mid = world.pop.manager_of.get(pid)
    if mid and world.pop.is_active(mid):
        return mid, world.pop.persons[mid].full_name
    return None, None


def risk_rows(world: World, ids: set[str], horizon: int = 90) -> list[dict[str, Any]]:
    ref = world.ref
    until = ref + timedelta(days=horizon)
    comp = world.compliance
    out = []
    for pid in ids:
        p = world.pop.persons[pid]
        e = comp.employees.get(pid)
        mid, mname = _manager_name(world, pid)
        for o in comp.obligations_of(pid):
            if o.target_date is None or (o.kind == "training" and o.completion_date):
                continue
            days = (o.target_date - ref).days
            if o.compliance == NON_COMPLIANT:
                tier = "Critical"
            elif o.target_date <= until:
                tier = "High" if days <= HIGH_DAYS else ("Medium" if o.compliance == AT_RISK else "Low")
            else:
                continue
            est = None
            if o.kind == "training" and tier != "Critical":
                est = on_time_estimate(world, days)
            if o.kind == "certification":
                action, code = ((f"Expired on {o.target_date.isoformat()}: renew the certification", "renew") if tier == "Critical"
                                else (f"Schedule the renewal before {o.target_date.isoformat()}", "renew"))
            elif tier == "Critical":
                action, code = f"Overdue since {o.target_date.isoformat()}: escalate to the manager", "escalate"
            elif o.training_status == IN_PROGRESS:
                pct = f"{o.progress:.0f}% done" if o.progress is not None else "in progress"
                action, code = f"Follow up ({pct}) before the deadline", "follow_up"
            elif tier in ("High", "Medium"):
                action, code = "Send a reminder: not started", "remind"
            else:
                start = o.at_risk_from.isoformat() if o.at_risk_from else "unavailable"
                action, code = f"Monitor: enters the warning window on {start}", "monitor"
            out.append({
                "key": o.key, "person_id": pid, "name": p.full_name, "bu": e.bu_bucket if e else (p.primary_bu or "Unknown"),
                "team": p.get("Team"), "job_title": p.job_title, "manager_id": mid, "manager": mname,
                "title": o.title, "course_id": o.course_id, "kind": o.kind, "source_type": _source_type(o.sources),
                "target_date": o.target_date.isoformat(), "days_to_deadline": days, "compliance": o.compliance,
                "training_status": o.training_status, "progress": o.progress, "risk": tier,
                "on_time_estimate": est, "action": action, "action_code": code,
            })
    out.sort(key=lambda r: (RISK_ORDER.index(r["risk"]), r["days_to_deadline"] if r["risk"] != "Critical" else -r["days_to_deadline"], r["name"]))
    return out


def filter_rows(rows: list[dict[str, Any]], *, view: str = "upcoming", bu: str | None = None, manager: str | None = None,
                status: str | None = None, risk: str | None = None, kind: str | None = None, window: int | None = None,
                q: str | None = None) -> list[dict[str, Any]]:
    ql = (q or "").strip().lower()
    out = []
    for r in rows:
        if view == "upcoming" and r["risk"] == "Critical":
            continue
        if view == "overdue" and r["risk"] != "Critical":
            continue
        if bu and r["bu"] != bu:
            continue
        if manager and r["manager_id"] != manager:
            continue
        if status and r["compliance"] != status:
            continue
        if risk and r["risk"] != risk:
            continue
        if kind and r["kind"] != kind:
            continue
        if window is not None and r["risk"] != "Critical" and r["days_to_deadline"] > window:
            continue
        if ql and ql not in r["name"].lower() and ql not in r["title"].lower():
            continue
        out.append(r)
    return out


def horizon_buckets(rows: list[dict[str, Any]], ref: date, weeks_back: int = 8, weeks_forward: int = 13) -> list[dict[str, Any]]:
    """Open obligations by deadline week around the reference date (signature 'deadline horizon')."""
    buckets = []
    for w in range(-weeks_back, weeks_forward):
        start = ref + timedelta(days=7 * w)
        buckets.append({"week": w, "start": start.isoformat(), "end": (start + timedelta(days=6)).isoformat(),
                        "Critical": 0, "High": 0, "Medium": 0, "Low": 0})
    for r in rows:
        w = (r["days_to_deadline"]) // 7
        if -weeks_back <= w < weeks_forward:
            buckets[w + weeks_back][r["risk"]] += 1
    return buckets


def summary(world: World, ids: set[str]) -> dict[str, Any]:
    ref = world.ref
    rows = risk_rows(world, ids, horizon=90)
    certs = [r for r in rows if r["kind"] == "certification" and r["risk"] != "Critical"]
    expiring = {h: sum(1 for r in certs if r["days_to_deadline"] <= h) for h in (30, 60, 90)}
    tiers = Counter(r["risk"] for r in rows)
    return {
        "reference_date": ref.isoformat(),
        "current": snapshot(world, ids, ref),
        "projections": [projection(world, ids, h) for h in (30, 60, 90)],
        "certifications": {"expiring_within": expiring,
                           "expired": sum(1 for r in rows if r["kind"] == "certification" and r["risk"] == "Critical")},
        "risk_tiers": {t: tiers.get(t, 0) for t in RISK_ORDER},
        "high_priority": tiers.get("High", 0),
        "employees_with_high_priority": len({r["person_id"] for r in rows if r["risk"] == "High"}),
        "due_within": {h: sum(1 for r in rows if r["risk"] != "Critical" and r["days_to_deadline"] <= h) for h in (15, 30, 60, 90)},
        "base_rates": base_rate_table(world),
        "horizon": horizon_buckets(rows, ref),
        "definitions": {
            "Critical": "Non-Compliant today: the deadline or expiry has passed.",
            "High": f"Not completed and due within {HIGH_DAYS} days.",
            "Medium": "Inside the warning window, due later than that.",
            "Low": "Due within the horizon but not yet in the warning window.",
        },
        "method": {"history": METHOD_HISTORY, "projection": METHOD_PROJECTION, "estimate": METHOD_ESTIMATE},
    }


# ------------------------------------------------------------------------------------- remediation plan
def plan(world: World, role: str, ids: set[str], horizon: int = 30) -> dict[str, Any]:
    rows = risk_rows(world, ids, horizon=horizon)
    due = [r for r in rows if r["risk"] != "Critical"]
    overdue = [r for r in rows if r["risk"] == "Critical"]
    certs_due = [r for r in due if r["kind"] == "certification"]
    trainings_due = [r for r in due if r["kind"] == "training"]
    findings = []
    if certs_due:
        findings.append({"tone": "warning", "count": len(certs_due),
                         "text": f"{len(certs_due)} certification{'s' if len(certs_due) != 1 else ''} expire within {horizon} days."})
    if trainings_due:
        people = len({r['person_id'] for r in trainings_due})
        findings.append({"tone": "warning", "count": len(trainings_due),
                         "text": f"{len(trainings_due)} mandatory training obligation{'s' if len(trainings_due) != 1 else ''} fall due within {horizon} days for {people} employee{'s' if people != 1 else ''}."})
    if overdue:
        people = len({r['person_id'] for r in overdue})
        findings.append({"tone": "critical", "count": len(overdue),
                         "text": f"{people} employee{'s are' if people != 1 else ' is'} already overdue on {len(overdue)} obligation{'s' if len(overdue) != 1 else ''}."})

    def people_of(rs: list[dict[str, Any]]) -> list[dict[str, Any]]:
        agg: dict[str, dict[str, Any]] = {}
        for r in rs:
            a = agg.setdefault(r["person_id"], {"person_id": r["person_id"], "name": r["name"], "bu": r["bu"],
                                                 "manager": r["manager"], "manager_id": r["manager_id"], "items": 0,
                                                 "next_deadline": r["target_date"]})
            a["items"] += 1
            a["next_deadline"] = min(a["next_deadline"], r["target_date"])
        return sorted(agg.values(), key=lambda x: (x["next_deadline"], x["name"]))

    actions = []
    if role == "Manager":
        rs = people_of(due + overdue)
        if rs:
            actions.append({"id": "remind_reports", "label": f"Send reminders to {len(rs)} direct report{'s' if len(rs) != 1 else ''}",
                            "detail": f"Each employee with items overdue or due within {horizon} days gets an in-app reminder from you.",
                            "effect": "Creates one notification per employee and one audit event per reminder.",
                            "recipients": rs, "recipient_count": len(rs)})
    elif role == "Training":
        rs = people_of([r for r in rows if r["kind"] == "training"])
        managers = {r["manager_id"] for r in rs if r["manager_id"]}
        if rs:
            actions.append({"id": "notify_managers",
                            "label": f"Notify {len(managers)} manager{'s' if len(managers) != 1 else ''} about {len(rs)} employee{'s' if len(rs) != 1 else ''}",
                            "detail": f"Managers receive one summary of their direct reports with training overdue or due within {horizon} days.",
                            "effect": "Creates one notification per manager and an audit event for the approved plan. Employees without an active manager are listed as skipped.",
                            "recipients": rs, "recipient_count": len(rs), "manager_count": len(managers)})
        cs = people_of(certs_due + [r for r in overdue if r["kind"] == "certification"])
        if cs:
            actions.append({"id": "notify_cert_holders",
                            "label": f"Ask {len(cs)} employee{'s' if len(cs) != 1 else ''} to renew certifications",
                            "detail": f"Holders of certifications expired or expiring within {horizon} days receive a renewal reminder.",
                            "effect": "Creates one notification per certification and an audit event for the approved plan.",
                            "recipients": cs, "recipient_count": len(cs)})
    return {"reference_date": world.ref.isoformat(), "horizon_days": horizon, "findings": findings, "actions": actions,
            "approval_note": "Nothing is sent until an authorized user reviews and approves the plan. Each approval is audited."}
