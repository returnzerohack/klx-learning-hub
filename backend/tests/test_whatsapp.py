"""WhatsApp channel: signed webhook, one-time linking, answers in the linked session's scope,
actions only after an explicit confirm, duplicate deliveries ignored, CSV documents analysed."""
from __future__ import annotations

import hashlib
import hmac
import json

import pytest

from app.services import whatsapp as wa

SECRET = "test-app-secret"
PHONE = "351910000001"


@pytest.fixture()
def outbox(monkeypatch):
    for k, v in {"WHATSAPP_TOKEN": "t", "WHATSAPP_PHONE_NUMBER_ID": "123", "WHATSAPP_APP_SECRET": SECRET,
                 "WHATSAPP_VERIFY_TOKEN": "verify-me", "WHATSAPP_DISPLAY_NUMBER": "+351 210 000 000"}.items():
        monkeypatch.setenv(k, v)
    sent: list[dict] = []
    monkeypatch.setattr(wa, "post", lambda path, payload: sent.append(payload))
    return sent


_n = iter(range(1, 10_000))


def deliver(api, text=None, *, doc=None, phone=PHONE, mid=None, sign=True):
    msg = {"from": phone, "id": mid or f"wamid.{next(_n)}", "type": "text", "text": {"body": text}}
    if doc:
        msg = {"from": phone, "id": mid or f"wamid.{next(_n)}", "type": "document", "document": doc}
    body = json.dumps({"entry": [{"changes": [{"value": {"messages": [msg]}}]}]}).encode()
    sig = "sha256=" + hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest() if sign else "sha256=00"
    return api.c.post("/api/whatsapp/webhook", content=body, headers={"X-Hub-Signature-256": sig, "Content-Type": "application/json"})


def texts(outbox):
    return [m["text"]["body"] if m["type"] == "text" else m["interactive"]["body"]["text"] for m in outbox]


def link(api, outbox, role="Manager", phone=PHONE):
    code = api.post(role, "/api/whatsapp/link-code").json()
    assert code["deep_link"] == f"https://wa.me/351210000000?text=LINK%20{code['code']}"
    deliver(api, code["message"], phone=phone)
    assert "Linked" in texts(outbox)[-1]
    return code


def test_whatsapp_webhook_security(api, outbox):
    assert api.c.get("/api/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "42"}).text == "42"
    assert api.c.get("/api/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "42"}).status_code == 403
    assert deliver(api, "hello", sign=False).status_code == 401
    assert outbox == []
    # unknown number: told how to link, nothing else
    assert deliver(api, "who is at risk?").status_code == 200
    assert "isn't linked" in texts(outbox)[-1]


def test_whatsapp_link_codes(api, outbox):
    code = link(api, outbox)
    st = api.get("Manager", "/api/whatsapp/status").json()
    assert st["configured"] and st["links"][0]["phone"].endswith("001") and "910" not in st["links"][0]["phone"]
    # a code works once
    deliver(api, code["message"], phone="351910000002")
    assert "invalid or expired" in texts(outbox)[-1]
    # links are per user and role: the employee doesn't see the manager's number
    assert api.get("Employee", "/api/whatsapp/status").json()["links"] == []
    assert api.c.delete("/api/whatsapp/links/0001", headers=api.h("Employee")).status_code == 404
    assert api.c.delete("/api/whatsapp/links/0001", headers=api.h("Manager")).status_code == 200
    deliver(api, "help")
    assert "isn't linked" in texts(outbox)[-1]


def test_whatsapp_actions_need_confirm(api, outbox):
    link(api, outbox)
    team = api.get("Manager", "/api/people?limit=1").json()["items"][0]
    deliver(api, f"remind {team['name']}")
    assert "confirm 1" in texts(outbox)[-2] and outbox[-1]["type"] == "interactive"
    deliver(api, "cancel")
    assert "nothing was changed" in texts(outbox)[-1]
    deliver(api, "confirm 1")  # nothing pending any more: nothing runs
    assert not any(t.startswith("✅") for t in texts(outbox))
    deliver(api, f"remind {team['name']}")
    mid = "wamid.confirm-once"
    deliver(api, "confirm all", mid=mid)
    assert texts(outbox)[-1].startswith("✅ 1. Reminder sent")
    n = len(outbox)
    deliver(api, "confirm all", mid=mid)  # WhatsApp retry of the same message: ignored
    assert len(outbox) == n


def test_whatsapp_scope_and_questions(api, outbox):
    link(api, outbox, role="Employee", phone="351910000009")
    deliver(api, "approve pending requests", phone="351910000009")
    assert "confirm 1" not in texts(outbox)[-1]  # employees can't approve: no action offered
    deliver(api, "open compliance", phone="351910000009")
    assert texts(outbox)[-1].startswith("Compliance center: http")
    deliver(api, "what are my pending mandatory trainings?", phone="351910000009")
    assert texts(outbox)[-1] and "**" not in texts(outbox)[-1]


def test_whatsapp_csv_document(api, outbox, monkeypatch):
    link(api, outbox)
    people = api.get("Manager", "/api/people?limit=2").json()["items"]
    csv = "Email,Hours\n" + "\n".join(f"{p['email']},{i + 1}" for i, p in enumerate(people))
    monkeypatch.setattr(wa, "download_media", lambda mid: (csv.encode(), "text/csv"))
    deliver(api, doc={"id": "media1", "filename": "hours.csv"})
    out = texts(outbox)[-1]
    assert "hours.csv" in out and "2 in your scope" in out
    deliver(api, doc={"id": "media2", "filename": "slides.pdf"})
    assert ".csv and .xlsx" in texts(outbox)[-1]
