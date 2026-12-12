"""Accounts, passwords and sessions.

* Passwords: scrypt (memory-hard, standard library), per-password salt, constant-time compare.
* Sessions: 256-bit random tokens. Only their SHA-256 is stored, with an absolute lifetime and an
  idle timeout; signing out revokes the row, so a stolen token stops working.
* Roles come from HR and approver data at sign-in (Employee always; Manager with direct reports;
  Training / Finance for configured approvers), never from what the client asks for.
* Lockout after repeated failures; setup links (one-time, hashed, expiring) to set a first password.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import AuthSession, PasswordSetupToken, UserAccount, utcnow
from ..engine.world import World
from ..security import ROLES, UserSession, approver_emails
from ..settings import settings

MIN_PASSWORD = 12
MAX_PASSWORD = 256
LOCK_AFTER = 5
LOCK_MINUTES = 15
SETUP_HOURS = 48
SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1}

# A few of the most common passwords; longer ones are refused by the length rule anyway.
COMMON = {"password1234", "123456789012", "qwertyuiopas", "passwordpassword", "azertyuiopqs", "changemechangeme",
          "welcome12345", "letmein12345", "iloveyou1234", "administrator", "klxlearninghub", "learninghub2026"}

ROLE_SCOPE = {"Employee": "Your own records", "Manager": "Your direct reports", "Training": "Whole company",
              "Finance": "Paid approvals only"}


# --------------------------------------------------------------------------- passwords
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, dklen=32, maxmem=64 * 1024 * 1024, **SCRYPT)
    return f"scrypt${SCRYPT['n']}${SCRYPT['r']}${SCRYPT['p']}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, want = stored.split("$")
        if algo != "scrypt":
            return False
        dk = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p), dklen=32,
                            maxmem=64 * 1024 * 1024)
        return hmac.compare_digest(dk.hex(), want)
    except (ValueError, TypeError):
        return False


# Hash compared when the account doesn't exist, so a wrong email takes as long as a wrong password.
_DUMMY = hash_password(secrets.token_urlsafe(16))


def password_problems(password: str, email: str = "") -> list[str]:
    """Rules shown to the user; empty list = acceptable."""
    out = []
    if len(password) < MIN_PASSWORD:
        out.append(f"at least {MIN_PASSWORD} characters")
    if len(password) > MAX_PASSWORD:
        out.append(f"at most {MAX_PASSWORD} characters")
    if len(set(password)) < 5:
        out.append("more varied characters")
    low = password.lower()
    if low in COMMON or low.strip("0123456789!") in COMMON:
        out.append("not a common password")
    local = email.split("@")[0].lower()
    for part in [local, *local.replace("_", ".").split(".")]:
        if len(part) >= 4 and part in low:
            out.append("not containing your name or email")
            break
    return out


# --------------------------------------------------------------------------- roles
def available_roles(db: Session, world: World, email: str) -> tuple[Any, list[str]]:
    p = world.pop.person_by_email(email)
    if p is None or not p.active_on(world.ref):
        return None, []
    roles = ["Employee"]
    if world.pop.direct_reports(p.person_id):
        roles.append("Manager")
    for r in ("Training", "Finance"):
        if p.email.lower() in approver_emails(db, r):
            roles.append(r)
    return p, roles


def roles_payload(roles: list[str]) -> list[dict[str, str]]:
    return [{"role": r, "scope": ROLE_SCOPE[r]} for r in roles]


# --------------------------------------------------------------------------- sessions
def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_auth_session(db: Session, user: UserSession, *, client: str, ip: str, user_agent: str, demo: bool = False) -> tuple[str, AuthSession]:
    token = secrets.token_urlsafe(32)
    now = utcnow()
    row = AuthSession(token_hash=_hash(token), public_id=secrets.token_hex(6), email=user.email.lower(), role=user.role,
                      person_id=user.person_id, name=user.name, client=client, demo=demo, created_at=now, last_seen_at=now,
                      expires_at=now + timedelta(hours=settings.session_hours), ip=ip[:64], user_agent=(user_agent or "")[:300])
    db.add(row)
    return token, row


def resolve_session(db: Session, token: str) -> AuthSession | None:
    row = db.get(AuthSession, _hash(token))
    now = utcnow()
    if row is None or row.revoked_at is not None or row.expires_at <= now:
        return None
    if now - row.last_seen_at > timedelta(minutes=settings.session_idle_minutes):
        row.revoked_at = now
        db.commit()
        return None
    if now - row.last_seen_at > timedelta(minutes=1):  # avoid a write on every request
        row.last_seen_at = now
        db.commit()
    return row


def revoke(db: Session, row: AuthSession) -> None:
    if row.revoked_at is None:
        row.revoked_at = utcnow()


def revoke_all(db: Session, email: str, *, except_hash: str | None = None) -> int:
    n = 0
    for row in db.scalars(select(AuthSession).where(AuthSession.email == email.lower(), AuthSession.revoked_at.is_(None))):
        if row.token_hash != except_hash:
            row.revoked_at = utcnow()
            n += 1
    return n


def active_sessions(db: Session, email: str) -> list[AuthSession]:
    now = utcnow()
    rows = db.scalars(select(AuthSession).where(AuthSession.email == email.lower(), AuthSession.revoked_at.is_(None),
                                                AuthSession.expires_at > now).order_by(AuthSession.last_seen_at.desc()))
    idle = timedelta(minutes=settings.session_idle_minutes)
    return [r for r in rows if now - r.last_seen_at <= idle]


# --------------------------------------------------------------------------- password sign-in
GENERIC = "Wrong email or password."


def check_password(db: Session, email: str, password: str) -> UserAccount:
    """Raises 401 with one generic message for unknown email, wrong password or disabled account; 423 when locked."""
    acct = db.get(UserAccount, email.lower())
    now = utcnow()
    if acct is None:
        verify_password(password, _DUMMY)
        raise HTTPException(401, GENERIC)
    if acct.locked_until and acct.locked_until > now:
        minutes = max(1, int((acct.locked_until - now).total_seconds() // 60) + 1)
        raise HTTPException(423, f"Too many failed attempts. Try again in {minutes} minute{'s' if minutes != 1 else ''}, "
                                 "or ask a Training administrator for a reset link.")
    if not verify_password(password, acct.password_hash) or acct.disabled:
        acct.failed_attempts += 1
        if acct.failed_attempts >= LOCK_AFTER:
            acct.locked_until = now + timedelta(minutes=LOCK_MINUTES)
            acct.failed_attempts = 0
        db.commit()
        raise HTTPException(401, GENERIC)
    acct.failed_attempts = 0
    acct.locked_until = None
    acct.last_login_at = now
    return acct


def set_password(db: Session, email: str, password: str) -> None:
    problems = password_problems(password, email)
    if problems:
        raise HTTPException(400, "Password needs " + ", ".join(problems) + ".")
    acct = db.get(UserAccount, email.lower())
    if acct is None:
        acct = UserAccount(email=email.lower(), password_hash=hash_password(password))
        db.add(acct)
    else:
        acct.password_hash = hash_password(password)
        acct.password_changed_at = utcnow()
        acct.failed_attempts = 0
        acct.locked_until = None


# --------------------------------------------------------------------------- setup links
def create_setup_token(db: Session, email: str, created_by: str) -> tuple[str, datetime]:
    for old in db.scalars(select(PasswordSetupToken).where(PasswordSetupToken.email == email.lower(),
                                                           PasswordSetupToken.used_at.is_(None))):
        db.delete(old)
    token = secrets.token_urlsafe(32)
    expires = utcnow() + timedelta(hours=SETUP_HOURS)
    db.add(PasswordSetupToken(token_hash=_hash(token), email=email.lower(), created_by=created_by, expires_at=expires))
    return token, expires


def find_setup_token(db: Session, token: str) -> PasswordSetupToken | None:
    row = db.get(PasswordSetupToken, _hash(token or ""))
    if row is None or row.used_at is not None or row.expires_at <= utcnow():
        return None
    return row


def known_roles() -> tuple[str, ...]:
    return ROLES
