"""Learning platform access (FD 2.11): an association evidenced by activity is kept
distinct from a licence/entitlement. No supplied entitlement => Unknown. Activity alone
never grants access."""
from __future__ import annotations

from collections import defaultdict
from typing import Any

from .activity import ActivityRecord
from .inputs import PlatformAccess
from .population import Population

PLATFORMS = ["IFCAM", "LinkedIn", "Pluralsight"]


def platform_overview(pop: Population, activities: list[ActivityRecord], access: list[PlatformAccess],
                      person_ids: set[str]) -> dict[str, list[dict[str, Any]]]:
    assoc: dict[tuple[str, str], dict[str, Any]] = {}
    for a in activities:
        if a.person_id not in person_ids:
            continue
        prov = a.provider if a.provider != "Supplementary" else None
        if prov is None:
            continue
        k = (a.person_id, prov)
        d = assoc.setdefault(k, {"records": 0, "last_activity": None})
        d["records"] += 1
        if a.activity_date and (d["last_activity"] is None or a.activity_date.isoformat() > d["last_activity"]):
            d["last_activity"] = a.activity_date.isoformat()
    ent: dict[tuple[str, str], PlatformAccess] = {}
    for e in access:
        r = pop.resolve(e.email)
        if r.ok and r.person_id in person_ids:
            ent[(r.person_id, e.provider)] = e
    out: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for pid in sorted(person_ids):
        for prov in PLATFORMS:
            a = assoc.get((pid, prov))
            e = ent.get((pid, prov))
            out[pid].append({
                "provider": prov,
                "association": "Associated by activity" if a else "No activity observed",
                "activity_records": a["records"] if a else 0,
                "last_activity": a["last_activity"] if a else None,
                "entitlement": e.state if e else "Unknown",
                "entitlement_source": f"Platform_Access {e.access_id}" if e else "no entitlement record supplied",
                "renewal_date": e.renewal_date.isoformat() if e and e.renewal_date else None,
            })
    return dict(out)
