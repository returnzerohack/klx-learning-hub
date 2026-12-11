from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db.session import get_db
from ..engine.world import World
from ..security import DEMO_SESSIONS, ROLES, UserSession, create_session, current_user, issue_token
from ..services.audit import audit
from .common import world_dep

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    role: str
    email: str | None = None


@router.get("/demo-sessions")
def demo_sessions(world: World = Depends(world_dep)):
    out = []
    for role in ROLES:
        p = world.pop.person_by_email(DEMO_SESSIONS[role])
        out.append({"role": role, "email": DEMO_SESSIONS[role], "name": p.full_name if p else None,
                    "note": {"Employee": "own learning, requests and certification registration",
                             "Manager": "direct reports only: risks, deadlines, reminders, approvals",
                             "Training": "organization-wide administration, IFCAM, configuration",
                             "Finance": "relevant paid approvals only"}[role]})
    return out


@router.post("/login")
def login(body: LoginIn, db: Session = Depends(get_db), world: World = Depends(world_dep)):
    s = create_session(db, world, body.role, body.email)
    audit(db, actor_email=s.email, actor_role=s.role, action="session.started", entity_type="session", entity_id=s.role)
    db.commit()
    return {"token": issue_token(s), "user": s.__dict__}


@router.get("/me")
def me(user: UserSession = Depends(current_user)):
    return user.__dict__
