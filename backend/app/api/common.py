from __future__ import annotations

from datetime import date
from typing import Any, Iterable

from fastapi import Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..db.session import get_db
from ..engine.world import World
from ..security import UserSession, current_user, learning_scope
from ..services import state


def world_dep(db: Session = Depends(get_db)) -> World:
    return state.get_world(db)


def person_brief(world: World, pid: str) -> dict[str, Any]:
    p = world.pop.persons[pid]
    e = world.compliance.employees.get(pid)
    return {
        "person_id": pid, "name": p.full_name, "email": p.email, "code": p.code, "category": p.category,
        "primary_bu": p.primary_bu, "bu": e.bu_bucket if e else (p.primary_bu or "Unknown"), "role": p.role,
        "job_title": p.job_title, "team": p.get("Team"), "active": p.active_on(world.ref),
        "status": e.status if e else None, "counts": e.counts if e else None,
        "next_deadline": e.next_deadline.isoformat() if e and e.next_deadline else None,
        "eligibility_diagnostic": e.eligibility_diagnostic if e else None,
    }


def filter_people(world: World, scope: set[str] | None, *, bu: str | None = None, category: str | None = None,
                  status: str | None = None, q: str | None = None, person_id: str | None = None) -> list[str]:
    ids = []
    ql = (q or "").strip().lower()
    for p in world.pop.active_persons():
        if scope is not None and p.person_id not in scope:
            continue
        e = world.compliance.employees[p.person_id]
        if person_id and p.person_id != person_id:
            continue
        if bu and e.bu_bucket != bu:
            continue
        if category and p.category != category:
            continue
        if status and e.status != status:
            continue
        if ql and ql not in p.full_name.lower() and ql not in p.email.lower() and ql not in p.code.lower():
            continue
        ids.append(p.person_id)
    return ids


def scoped_filter(world: World, user: UserSession, **filters: Any) -> set[str]:
    scope = learning_scope(world, user)
    if user.role == "Finance":
        raise HTTPException(403, "Finance sessions have no access to learning or compliance data")
    pid = filters.get("person_id")
    if pid and scope is not None and pid not in scope:
        raise HTTPException(403, "not authorized for this employee")
    return set(filter_people(world, scope, **filters))


def csv_response(data: bytes, filename: str) -> Response:
    return Response(content=data, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


def iso(d: date | None) -> str | None:
    return d.isoformat() if d else None


def page(items: list[Any], limit: int, offset: int) -> dict[str, Any]:
    return {"total": len(items), "limit": limit, "offset": offset, "items": items[offset: offset + limit]}


def user_dep(user: UserSession = Depends(current_user)) -> UserSession:
    return user


def emails_of(world: World, ids: Iterable[str]) -> set[str]:
    return {world.pop.persons[i].email.lower() for i in ids if i in world.pop.persons}
