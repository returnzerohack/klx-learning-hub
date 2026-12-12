"""Demo sessions and role-based access control (FD 2.15, 3.9).

Each session carries exactly ONE role. Training and Finance may be held by the same
fictional person, but in separate sessions whose permissions are never combined.
Access is enforced on data/actions and on the AI tools, not only on navigation.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db.models import ApproverIdentity
from .db.session import get_db
from .engine.world import World
from .settings import settings

ROLES = ("Employee", "Manager", "Training", "Finance")

DEMO_SESSIONS = {
    "Employee": "adriana.esteves.00279@example.invalid",
    "Manager": "adriana.ramos.01875@example.invalid",
    "Training": "pedro.almeida.luar.00030@example.invalid",
    "Finance": "pedro.almeida.luar.00030@example.invalid",
}


@dataclass(frozen=True)
class UserSession:
    email: str
    role: str
    person_id: str
    name: str

    @property
    def key(self) -> str:
        return self.email.lower()


COOKIE = "klx_session"
CSRF_HEADER = "x-klx-csrf"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _token_from(request: Request) -> tuple[str | None, str]:
    """(token, transport). Bearer wins (extension, scripts); the web app uses the httpOnly cookie."""
    auth = request.headers.get("authorization") or ""
    if auth.lower().startswith("bearer "):
        return auth.split(" ", 1)[1].strip(), "bearer"
    return request.cookies.get(COOKIE), "cookie"


def current_user(request: Request, db: Session = Depends(get_db)) -> UserSession:
    """Resolve the session on every request, then re-check the role against today's HR and approver data,
    so leaving the company, losing direct reports or approver rights ends access straight away."""
    from .services import accounts, state  # local: avoids import cycles

    token, transport = _token_from(request)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in.")
    row = accounts.resolve_session(db, token)
    if row is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Your session has expired. Sign in again.")
    # Cookies are sent by the browser automatically: unsafe requests must also carry a header that
    # a cross-site page cannot set without a CORS preflight (which our CORS policy refuses).
    if transport == "cookie" and request.method not in SAFE_METHODS and request.headers.get(CSRF_HEADER) != "1":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Missing CSRF header.")
    try:
        user = create_session(db, state.get_world(db), row.role, row.email)
    except HTTPException:
        accounts.revoke(db, row)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, f"Your {row.role} access is no longer valid. Sign in again.")
    request.state.auth_session = row
    return user


def require(*roles: str):
    def dep(user: UserSession = Depends(current_user)) -> UserSession:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"role {user.role} is not allowed to perform this action")
        return user
    return dep


def approver_emails(db: Session, role: str) -> set[str]:
    return {a.email.lower() for a in db.scalars(select(ApproverIdentity).where(ApproverIdentity.role == role))}


def create_session(db: Session, world: World, role: str, email: str | None) -> UserSession:
    if role not in ROLES:
        raise HTTPException(400, f"unknown role {role}")
    email = (email or DEMO_SESSIONS[role]).strip()
    p = world.pop.person_by_email(email)
    if p is None:
        raise HTTPException(404, "no current HR person for this email")
    if not p.active_on(world.ref):
        raise HTTPException(403, "person is not active on the reference date")
    if role == "Manager" and not world.pop.direct_reports(p.person_id):
        raise HTTPException(403, "this person has no active direct reports in the current HR hierarchy")
    if role in ("Training", "Finance") and p.email.lower() not in approver_emails(db, role):
        raise HTTPException(403, f"{email} is not a configured {role} identity")
    return UserSession(email=p.email, role=role, person_id=p.person_id, name=p.full_name)


# ----------------------------------------------------------------------------------------
# Data scope
# ----------------------------------------------------------------------------------------

def learning_scope(world: World, user: UserSession) -> set[str] | None:
    """Person ids whose learning/compliance data the session may read. None = whole company."""
    if user.role == "Training":
        return None
    if user.role == "Employee":
        return {user.person_id}
    if user.role == "Manager":
        return {p.person_id for p in world.pop.direct_reports(user.person_id)}
    return set()  # Finance: no learning history


def scope_ids(world: World, user: UserSession) -> set[str]:
    s = learning_scope(world, user)
    return {p.person_id for p in world.pop.active_persons()} if s is None else s


def can_view_person(world: World, user: UserSession, person_id: str) -> bool:
    s = learning_scope(world, user)
    return True if s is None else person_id in s


def assert_can_view(world: World, user: UserSession, person_id: str) -> None:
    if not can_view_person(world, user, person_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "not authorized for this employee")


def is_direct_report(world: World, manager_id: str, person_id: str) -> bool:
    return any(p.person_id == person_id for p in world.pop.direct_reports(manager_id))


def ensure_roles(user: UserSession, roles: Iterable[str]) -> None:
    if user.role not in roles:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"role {user.role} is not allowed")


def db_dep():
    return Depends(get_db)
