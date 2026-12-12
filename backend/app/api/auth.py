"""Sign-in, sessions, passwords and setup links.

Web app: the session token lives in an httpOnly, SameSite=Lax cookie that page scripts can't read.
Extension and scripts: ask for client="api" to receive a bearer token instead.
"""
from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db.models import AuthSession, UserAccount, utcnow
from ..db.session import get_db
from ..engine.world import World
from ..hardening import client_ip, limit
from ..security import COOKIE, DEMO_SESSIONS, ROLES, UserSession, create_session, current_user, require
from ..services import accounts
from ..services.audit import audit
from ..settings import settings
from .common import world_dep

router = APIRouter(prefix="/api/auth", tags=["auth"])

ROLE_NOTE = {"Employee": "own learning, requests and certification registration",
             "Manager": "direct reports only: risks, deadlines, reminders, approvals",
             "Training": "organization-wide administration, IFCAM, configuration",
             "Finance": "relevant paid approvals only"}


class LoginIn(BaseModel):
    email: str | None = Field(default=None, max_length=200)
    password: str | None = Field(default=None, max_length=accounts.MAX_PASSWORD)
    role: str | None = None
    client: str = "web"  # web | api
    remember: bool = False


class RoleIn(BaseModel):
    role: str


class PasswordIn(BaseModel):
    current_password: str = Field(max_length=accounts.MAX_PASSWORD)
    new_password: str = Field(max_length=accounts.MAX_PASSWORD)


class SetupIn(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=accounts.MAX_PASSWORD)


class SetupLinkIn(BaseModel):
    email: str = Field(max_length=200)


# --------------------------------------------------------------------------- helpers
def _start(db: Session, request: Request, response: Response, user: UserSession, *, client: str, demo: bool,
           remember: bool = False, method: str) -> dict:
    client = "api" if client == "api" else "web"
    token, row = accounts.create_auth_session(db, user, client=client, ip=client_ip(request),
                                              user_agent=request.headers.get("user-agent", ""), demo=demo)
    if remember and not demo:
        row.expires_at = utcnow() + timedelta(days=7)
    audit(db, actor_email=user.email, actor_role=user.role, action="session.started", entity_type="session",
          entity_id=row.public_id, after={"method": method, "client": client, "ip": row.ip})
    db.commit()
    out: dict = {"user": user.__dict__, "expires_at": row.expires_at.isoformat() + "Z", "session_id": row.public_id}
    if client == "api":
        out["token"] = token
    else:
        response.set_cookie(COOKIE, token, httponly=True, secure=settings.cookie_secure, samesite="lax", path="/",
                            max_age=int((row.expires_at - utcnow()).total_seconds()))
    return out


def _session_row(request: Request) -> AuthSession:
    return request.state.auth_session


def _clear_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/", secure=settings.cookie_secure, httponly=True, samesite="lax")


# --------------------------------------------------------------------------- public
@router.get("/config")
def config():
    """What the sign-in page needs: which methods are on and the password rules."""
    return {"demo_login": settings.demo_login, "password_min": accounts.MIN_PASSWORD,
            "session_hours": settings.session_hours, "idle_minutes": settings.session_idle_minutes}


@router.get("/demo-sessions")
def demo_sessions(world: World = Depends(world_dep)):
    if not settings.demo_login:
        raise HTTPException(404, "Demo sign-in is turned off.")
    out = []
    for role in ROLES:
        p = world.pop.person_by_email(DEMO_SESSIONS[role])
        out.append({"role": role, "email": DEMO_SESSIONS[role], "name": p.full_name if p else None, "note": ROLE_NOTE[role]})
    return out


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db), world: World = Depends(world_dep)):
    ip = client_ip(request)
    limit(f"login:ip:{ip}", settings.rate_login_per_min)

    # One-click demo sessions (development data only).
    if body.password is None:
        if not settings.demo_login:
            raise HTTPException(401, "Enter your email and password.")
        if body.role not in ROLES:
            raise HTTPException(400, "Choose a role.")
        user = create_session(db, world, body.role, body.email)
        return _start(db, request, response, user, client=body.client, demo=True, method="demo")

    email = (body.email or "").strip().lower()
    if not email or "@" not in email:
        raise HTTPException(400, "Enter the email address you use at work.")
    limit(f"login:acct:{email}", settings.rate_login_per_min)
    try:
        accounts.check_password(db, email, body.password)
    except HTTPException as e:
        audit(db, actor_email=email, actor_role="-", action="session.failed", entity_type="session", entity_id=email,
              after={"ip": ip, "status": e.status_code})
        db.commit()
        raise
    person, roles = accounts.available_roles(db, world, email)
    if person is None or not roles:
        audit(db, actor_email=email, actor_role="-", action="session.failed", entity_type="session", entity_id=email,
              after={"ip": ip, "reason": "not active"})
        db.commit()
        raise HTTPException(403, "Your account has no active access in the HR data. Contact the Training team.")
    if body.role is None and len(roles) > 1:
        db.commit()  # keep the reset failure counter
        return {"status": "choose_role", "name": person.full_name, "roles": accounts.roles_payload(roles)}
    role = body.role or roles[0]
    if role not in roles:
        raise HTTPException(403, f"You don't have {role} access.")
    user = create_session(db, world, role, email)
    return _start(db, request, response, user, client=body.client, demo=False, remember=body.remember, method="password")


@router.get("/setup/{token}")
def setup_info(token: str, request: Request, db: Session = Depends(get_db), world: World = Depends(world_dep)):
    limit(f"setup:ip:{client_ip(request)}", settings.rate_login_per_min)
    row = accounts.find_setup_token(db, token)
    if row is None:
        raise HTTPException(404, "This link is invalid or has expired. Ask a Training administrator for a new one.")
    p = world.pop.person_by_email(row.email)
    return {"email": row.email, "name": p.full_name if p else row.email, "expires_at": row.expires_at.isoformat() + "Z",
            "existing": db.get(UserAccount, row.email) is not None, "password_min": accounts.MIN_PASSWORD}


@router.post("/setup")
def setup_password(body: SetupIn, request: Request, db: Session = Depends(get_db)):
    limit(f"setup:ip:{client_ip(request)}", settings.rate_login_per_min)
    row = accounts.find_setup_token(db, body.token)
    if row is None:
        raise HTTPException(404, "This link is invalid or has expired. Ask a Training administrator for a new one.")
    accounts.set_password(db, row.email, body.password)
    row.used_at = utcnow()
    n = accounts.revoke_all(db, row.email)
    audit(db, actor_email=row.email, actor_role="-", action="password.set", entity_type="account", entity_id=row.email,
          after={"via": "setup link", "sessions_revoked": n})
    db.commit()
    return {"ok": True, "email": row.email}


# --------------------------------------------------------------------------- signed in
@router.get("/me")
def me(request: Request, user: UserSession = Depends(current_user), db: Session = Depends(get_db), world: World = Depends(world_dep)):
    row = _session_row(request)
    _, roles = accounts.available_roles(db, world, user.email)
    return {**user.__dict__, "roles": roles if not row.demo else [user.role], "demo": row.demo,
            "has_password": db.get(UserAccount, user.email.lower()) is not None,
            "expires_at": row.expires_at.isoformat() + "Z", "session_id": row.public_id}


@router.post("/logout")
def logout(request: Request, response: Response, user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    row = _session_row(request)
    accounts.revoke(db, row)
    audit(db, actor_email=user.email, actor_role=user.role, action="session.ended", entity_type="session", entity_id=row.public_id)
    db.commit()
    _clear_cookie(response)
    return {"ok": True}


@router.post("/switch-role")
def switch_role(body: RoleIn, request: Request, response: Response, user: UserSession = Depends(current_user),
                db: Session = Depends(get_db), world: World = Depends(world_dep)):
    """Move to another role this person holds, without typing the password again. The old session ends."""
    row = _session_row(request)
    if row.demo:
        raise HTTPException(400, "Demo sessions switch role from the sign-in page.")
    _, roles = accounts.available_roles(db, world, user.email)
    if body.role not in roles:
        raise HTTPException(403, f"You don't have {body.role} access.")
    accounts.revoke(db, row)
    new = create_session(db, world, body.role, user.email)
    return _start(db, request, response, new, client=row.client, demo=False, method="switch-role")


@router.get("/sessions")
def sessions(request: Request, user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    me_id = _session_row(request).public_id
    return [{"id": r.public_id, "role": r.role, "client": r.client, "created_at": r.created_at.isoformat() + "Z",
             "last_seen_at": r.last_seen_at.isoformat() + "Z", "expires_at": r.expires_at.isoformat() + "Z",
             "ip": r.ip, "user_agent": r.user_agent, "current": r.public_id == me_id}
            for r in accounts.active_sessions(db, user.email)]


@router.delete("/sessions/{public_id}")
def end_session(public_id: str, request: Request, response: Response, user: UserSession = Depends(current_user),
                db: Session = Depends(get_db)):
    target = next((r for r in accounts.active_sessions(db, user.email) if r.public_id == public_id), None)
    if target is None:
        raise HTTPException(404, "Session not found.")
    accounts.revoke(db, target)
    audit(db, actor_email=user.email, actor_role=user.role, action="session.revoked", entity_type="session", entity_id=public_id)
    db.commit()
    if target.public_id == _session_row(request).public_id:
        _clear_cookie(response)
    return {"ok": True}


@router.post("/logout-others")
def logout_others(request: Request, user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    n = accounts.revoke_all(db, user.email, except_hash=_session_row(request).token_hash)
    audit(db, actor_email=user.email, actor_role=user.role, action="session.revoked", entity_type="session", entity_id="others",
          after={"count": n})
    db.commit()
    return {"revoked": n}


@router.post("/password")
def change_password(body: PasswordIn, request: Request, user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    limit(f"password:{user.key}", settings.rate_login_per_min)
    if db.get(UserAccount, user.key) is None:
        raise HTTPException(400, "This account has no password yet. Use the setup link from your Training team.")
    accounts.check_password(db, user.key, body.current_password)
    if body.current_password == body.new_password:
        raise HTTPException(400, "Choose a password different from the current one.")
    accounts.set_password(db, user.key, body.new_password)
    n = accounts.revoke_all(db, user.key, except_hash=_session_row(request).token_hash)
    audit(db, actor_email=user.email, actor_role=user.role, action="password.changed", entity_type="account",
          entity_id=user.key, after={"sessions_revoked": n})
    db.commit()
    return {"ok": True, "sessions_revoked": n}


class StrengthIn(BaseModel):
    password: str = Field(default="", max_length=accounts.MAX_PASSWORD)
    email: str = Field(default="", max_length=200)


@router.post("/check-password")
def check_password_strength(body: StrengthIn):
    """Live feedback for the password field. Nothing is stored or logged."""
    return {"problems": accounts.password_problems(body.password, body.email)}


# --------------------------------------------------------------------------- administration (Training)
@router.post("/setup-links")
def create_setup_link(body: SetupLinkIn, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db),
                      world: World = Depends(world_dep)):
    email = body.email.strip().lower()
    person, roles = accounts.available_roles(db, world, email)
    if person is None:
        raise HTTPException(404, "No active person with this email in the HR data.")
    token, expires = accounts.create_setup_token(db, email, user.email)
    audit(db, actor_email=user.email, actor_role=user.role, action="password.link_created", entity_type="account",
          entity_id=email, after={"expires_at": expires.isoformat()})
    db.commit()
    return {"email": email, "name": person.full_name, "roles": roles, "expires_at": expires.isoformat() + "Z",
            "url": f"{settings.public_url.rstrip('/')}/setup-password?token={token}", "token": token}


@router.get("/accounts")
def list_accounts(user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    from sqlalchemy import select

    now = utcnow()
    return [{"email": a.email, "created_at": a.created_at.isoformat() + "Z",
             "last_login_at": a.last_login_at.isoformat() + "Z" if a.last_login_at else None,
             "locked": bool(a.locked_until and a.locked_until > now), "disabled": a.disabled}
            for a in db.scalars(select(UserAccount).order_by(UserAccount.email))]


@router.post("/accounts/{email}/disable")
def disable_account(email: str, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    acct = db.get(UserAccount, email.lower())
    if acct is None:
        raise HTTPException(404, "No account for this email.")
    if acct.email == user.key:
        raise HTTPException(400, "You can't disable your own account.")
    acct.disabled = True
    n = accounts.revoke_all(db, acct.email)
    audit(db, actor_email=user.email, actor_role=user.role, action="account.disabled", entity_type="account",
          entity_id=acct.email, after={"sessions_revoked": n})
    db.commit()
    return {"ok": True}


@router.post("/accounts/{email}/enable")
def enable_account(email: str, user: UserSession = Depends(require("Training")), db: Session = Depends(get_db)):
    acct = db.get(UserAccount, email.lower())
    if acct is None:
        raise HTTPException(404, "No account for this email.")
    acct.disabled = False
    acct.locked_until = None
    acct.failed_attempts = 0
    audit(db, actor_email=user.email, actor_role=user.role, action="account.enabled", entity_type="account", entity_id=acct.email)
    db.commit()
    return {"ok": True}
