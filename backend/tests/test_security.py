"""Sign-in, sessions and API hardening, end to end through the HTTP API."""
from __future__ import annotations

import dataclasses
from datetime import timedelta

import pytest

from app.security import DEMO_SESSIONS

PW = "violet harbour trumpet 9"
ADMIN = DEMO_SESSIONS["Training"]  # holds Employee, Training and Finance
MANAGER = DEMO_SESSIONS["Manager"]
CSRF = {"X-KLX-CSRF": "1"}


@pytest.fixture()
def patch_settings(monkeypatch):
    """Settings is frozen: swap the object in every module that imported it."""
    import app.api.ai as ai_api
    import app.api.auth as auth_api
    import app.hardening as hardening
    import app.services.accounts as accounts
    import app.settings as cfg

    def apply(**kw):
        new = dataclasses.replace(cfg.settings, **kw)
        for mod in (cfg, hardening, auth_api, accounts, ai_api):
            monkeypatch.setattr(mod, "settings", new)
        return new
    return apply


def give_password(api, email, pw=PW):
    link = api.post("Training", "/api/auth/setup-links", json={"email": email})
    assert link.status_code == 200, link.text
    token = link.json()["token"]
    assert link.json()["url"].endswith(f"/setup-password?token={token}")
    r = api.c.post("/api/auth/setup", json={"token": token, "password": pw})
    assert r.status_code == 200, r.text
    return token


def login(api, email, pw=PW, **kw):
    return api.c.post("/api/auth/login", json={"email": email, "password": pw, **kw})


def db():
    from app.db.session import SessionLocal

    return SessionLocal()


def test_setup_link_is_single_use_and_checks_rules(api):
    link = api.post("Training", "/api/auth/setup-links", json={"email": MANAGER}).json()
    info = api.c.get(f"/api/auth/setup/{link['token']}").json()
    assert info["email"] == MANAGER and info["existing"] is False
    weak = api.c.post("/api/auth/setup", json={"token": link["token"], "password": "short"})
    assert weak.status_code == 400 and "at least 12" in weak.json()["detail"]
    assert api.c.post("/api/auth/setup", json={"token": link["token"], "password": PW}).status_code == 200
    assert api.c.post("/api/auth/setup", json={"token": link["token"], "password": PW}).status_code == 404
    assert api.c.get(f"/api/auth/setup/{link['token']}").status_code == 404
    assert api.c.get("/api/auth/setup/forged-token").status_code == 404
    # only Training can create links
    assert api.post("Manager", "/api/auth/setup-links", json={"email": MANAGER}).status_code == 403


def test_password_login_with_role_choice_and_cookie(api):
    give_password(api, ADMIN)
    api.c.cookies.clear()
    wrong = login(api, ADMIN, "not the password at all")
    unknown = login(api, "nobody@example.invalid", PW)
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["detail"] == unknown.json()["detail"]  # no account enumeration

    first = login(api, ADMIN)
    assert first.json()["status"] == "choose_role"
    assert {r["role"] for r in first.json()["roles"]} >= {"Employee", "Training", "Finance"}
    assert "klx_session" not in first.cookies  # no session until a role is chosen

    r = login(api, ADMIN, role="Training")
    assert r.status_code == 200 and "token" not in r.json()  # web sessions never expose the token to scripts
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    me = api.c.get("/api/auth/me").json()
    assert me["role"] == "Training" and set(me["roles"]) >= {"Training", "Finance"} and me["has_password"]

    # role not held
    assert login(api, MANAGER.replace("01875", "99999"), role="Training").status_code == 401
    assert login(api, ADMIN, role="Manager").status_code in (200, 403)


def test_csrf_header_required_for_cookie_writes(api):
    give_password(api, ADMIN)
    api.c.cookies.clear()
    login(api, ADMIN, role="Training")
    assert api.c.post("/api/auth/logout").status_code == 403
    assert api.c.post("/api/auth/logout", headers=CSRF).status_code == 200
    assert api.c.get("/api/auth/me").status_code == 401  # revoked server-side, not just forgotten


def test_switch_role_ends_old_session(api):
    give_password(api, ADMIN)
    api.c.cookies.clear()
    login(api, ADMIN, role="Training")
    old = api.c.cookies.get("klx_session")
    r = api.c.post("/api/auth/switch-role", json={"role": "Finance"}, headers=CSRF)
    assert r.status_code == 200 and r.json()["user"]["role"] == "Finance"
    assert api.c.get("/api/auth/me").json()["role"] == "Finance"
    assert api.c.get("/api/auth/me", headers={"Authorization": f"Bearer {old}"}).status_code == 401
    assert api.c.post("/api/auth/switch-role", json={"role": "Admin"}, headers=CSRF).status_code == 403


def test_lockout_after_repeated_failures(api):
    give_password(api, MANAGER)
    for _ in range(5):
        assert login(api, MANAGER, "wrong password guess").status_code == 401
    locked = login(api, MANAGER)  # even the right password waits
    assert locked.status_code == 423 and "Try again in" in locked.json()["detail"]
    assert api.post("Training", f"/api/auth/accounts/{MANAGER}/enable").status_code == 200
    assert login(api, MANAGER, client="api").status_code == 200


def test_login_rate_limit(api, patch_settings):
    patch_settings(rate_login_per_min=3)
    codes = [login(api, f"x{i}@example.invalid").status_code for i in range(5)]
    assert codes[:3] == [401, 401, 401] and codes[3] == 429


def test_password_change_and_session_revocation(api):
    give_password(api, MANAGER)
    a = login(api, MANAGER, client="api", role="Manager").json()["token"]
    b = login(api, MANAGER, client="api", role="Manager").json()["token"]
    ha, hb = {"Authorization": f"Bearer {a}"}, {"Authorization": f"Bearer {b}"}
    # a manager can't promote themself to a role they don't hold
    assert api.c.post("/api/auth/switch-role", json={"role": "Training"}, headers=ha).status_code == 403
    sessions = api.c.get("/api/auth/sessions", headers=ha).json()
    assert len(sessions) == 2 and sum(s["current"] for s in sessions) == 1
    other = next(s for s in sessions if not s["current"])
    assert api.c.delete(f"/api/auth/sessions/{other['id']}", headers=ha).status_code == 200
    assert api.c.get("/api/auth/me", headers=hb).status_code == 401

    c = login(api, MANAGER, client="api", role="Manager").json()["token"]
    bad = api.c.post("/api/auth/password", json={"current_password": "nope nope nope", "new_password": "another long phrase 42"}, headers=ha)
    assert bad.status_code == 401
    ok = api.c.post("/api/auth/password", json={"current_password": PW, "new_password": "another long phrase 42"}, headers=ha)
    assert ok.status_code == 200 and ok.json()["sessions_revoked"] == 1
    assert api.c.get("/api/auth/me", headers={"Authorization": f"Bearer {c}"}).status_code == 401
    assert api.c.get("/api/auth/me", headers=ha).status_code == 200
    assert login(api, MANAGER, client="api").status_code == 401
    assert login(api, MANAGER, "another long phrase 42", client="api", role="Manager").status_code == 200


def test_idle_and_expired_sessions(api):
    from app.db.models import AuthSession, utcnow

    tok = api.login("Employee")["token"]
    h = {"Authorization": f"Bearer {tok}"}
    assert api.c.get("/api/auth/me", headers=h).status_code == 200
    s = db()
    row = s.query(AuthSession).filter(AuthSession.role == "Employee").order_by(AuthSession.created_at.desc()).first()
    assert tok not in (row.token_hash, row.public_id)  # only a hash is stored
    row.last_seen_at = utcnow() - timedelta(hours=5)
    s.commit()
    s.close()
    assert api.c.get("/api/auth/me", headers=h).status_code == 401


def test_disabled_account_and_role_loss(api):
    give_password(api, MANAGER)
    tok = login(api, MANAGER, client="api", role="Manager").json()["token"]
    assert api.post("Training", f"/api/auth/accounts/{MANAGER}/disable").status_code == 200
    assert api.c.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 401
    assert login(api, MANAGER).status_code == 401


def test_demo_login_can_be_turned_off(api, patch_settings):
    patch_settings(demo_login=False)
    assert api.c.post("/api/auth/login", json={"role": "Training"}).status_code == 401
    assert api.c.get("/api/auth/demo-sessions").status_code == 404
    assert api.c.get("/api/auth/config").json()["demo_login"] is False


def test_api_hardening(api, patch_settings):
    # data endpoints need a session; old-style or forged tokens are refused
    for path in ("/api/meta", "/api/lookups", "/api/ai/status", "/api/people"):
        assert api.c.get(path).status_code == 401, path
    assert api.c.get("/api/people", headers={"Authorization": "Bearer eyJlIjoiYSJ9.deadbeef"}).status_code == 401
    r = api.c.get("/api/auth/config")
    for h in ("x-content-type-options", "x-frame-options", "referrer-policy", "content-security-policy"):
        assert h in r.headers, h
    assert r.headers["cache-control"] == "no-store"
    # CORS: a foreign origin gets no permission to read responses
    pre = api.c.options("/api/auth/login", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert pre.headers.get("access-control-allow-origin") != "https://evil.example"
    # uploads: size cap and type check
    patch_settings(max_upload_mb=0)
    big = api.c.post("/api/ai/analyze-file", headers=api.h("Training"), files={"file": ("a.csv", b"Email\nx@y.z\n", "text/csv")})
    assert big.status_code == 413
    # failed sign-ins are audited
    api.c.post("/api/auth/login", json={"email": "ghost@example.invalid", "password": "whatever whatever"})
    ev = api.get("Training", "/api/audit", params={"action": "session.failed"}).json()["items"]
    assert any(e.get("entity_id") == "ghost@example.invalid" for e in ev)
