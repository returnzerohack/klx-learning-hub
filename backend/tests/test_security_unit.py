"""Security building blocks that need no dataset (these also run in CI without the participant data)."""
from __future__ import annotations

import io
import zipfile

import pytest
from fastapi import HTTPException

from app import hardening
from app.services import accounts


def test_password_hashing_is_salted_and_verifiable():
    h1, h2 = accounts.hash_password("correct horse battery"), accounts.hash_password("correct horse battery")
    assert h1 != h2 and h1.startswith("scrypt$")
    assert "correct horse" not in h1
    assert accounts.verify_password("correct horse battery", h1)
    assert not accounts.verify_password("correct horse batterY", h1)
    assert not accounts.verify_password("x", "garbage") and not accounts.verify_password("x", "md5$1$2$3$aa$bb")


@pytest.mark.parametrize("pw,problem", [
    ("short1!", "at least 12"),
    ("aaaaaaaaaaaaaaaa", "varied"),
    ("password1234", "common"),
    ("adriana-strong-pass-77", "name or email"),
])
def test_password_rules_reject(pw, problem):
    assert any(problem in p for p in accounts.password_problems(pw, "adriana.brito@example.invalid"))


def test_password_rules_accept_passphrase():
    assert accounts.password_problems("violet harbour trumpet 9", "adriana.brito@example.invalid") == []


def test_rate_limiter_blocks_then_names_wait():
    rl = hardening.RateLimiter()
    for _ in range(3):
        rl.hit("k", 3)
    with pytest.raises(HTTPException) as e:
        rl.hit("k", 3)
    assert e.value.status_code == 429 and int(e.value.headers["Retry-After"]) >= 1
    rl.hit("other", 3)  # keys are independent
    rl.reset()
    rl.hit("k", 3)


def _xlsx(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in entries.items():
            z.writestr(name, data)
    return buf.getvalue()


def test_workbook_zip_bomb_refused():
    hardening.check_workbook(_xlsx({"xl/workbook.xml": b"<x/>"}))
    with pytest.raises(ValueError):
        hardening.check_workbook(_xlsx({"xl/sheet.xml": b"0" * 30_000_000}))  # tiny compressed, huge unpacked
    with pytest.raises(ValueError):
        hardening.check_workbook(b"not a zip")


def test_production_refuses_weak_configuration(monkeypatch):
    import dataclasses

    bad = dataclasses.replace(hardening.settings, env="production", secret_key="change-me", demo_login=True, cors_origins="*")
    monkeypatch.setattr(hardening, "settings", bad)
    assert len(hardening.production_problems()) == 3
    good = dataclasses.replace(bad, secret_key="x" * 48, demo_login=False, cors_origins="https://hub.example.com")
    monkeypatch.setattr(hardening, "settings", good)
    assert hardening.production_problems() == []


class _Req:
    def __init__(self, peer, fwd=None):
        self.client = type("C", (), {"host": peer})()
        self.headers = {"x-forwarded-for": fwd} if fwd else {}


def test_forwarded_for_trusted_only_from_local_proxies():
    assert hardening.client_ip(_Req("127.0.0.1", "203.0.113.9, 10.0.0.1")) == "203.0.113.9"
    assert hardening.client_ip(_Req("172.18.0.3", "203.0.113.9")) == "203.0.113.9"  # docker network
    assert hardening.client_ip(_Req("8.8.8.8", "1.2.3.4")) == "8.8.8.8"  # spoofed from the internet


def test_device_free_tokens_are_random_and_hashed():
    from app.security import UserSession

    class FakeDb:
        def add(self, row):
            self.row = row

    db = FakeDb()
    u = UserSession(email="A@x.invalid", role="Employee", person_id="P1", name="A")
    t1, row = accounts.create_auth_session(db, u, client="web", ip="1.1.1.1", user_agent="ua")
    t2, _ = accounts.create_auth_session(db, u, client="web", ip="1.1.1.1", user_agent="ua")
    assert t1 != t2 and len(t1) >= 40
    assert row.token_hash != t1 and len(row.token_hash) == 64 and row.email == "a@x.invalid"
