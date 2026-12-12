"""WhatsApp channel for the assistant (Meta WhatsApp Business Cloud API).

People link their WhatsApp number from the web app (Settings > WhatsApp: a one-time code they send
as "LINK 123456"). After that, every message from the number is answered by the same assistant,
with the same role and scope as the session that created the code:

* questions -> the supervisor/specialist agents (same answer as in the app);
* "assign …", "approve pending requests", "remind …" -> numbered actions; nothing runs until the
  user replies "confirm 1", "confirm all" or taps the Confirm button;
* a CSV / Excel document -> the file analysis of the app;
* "open compliance" -> a link to that screen; "help", "unlink".

The webhook signature (X-Hub-Signature-256, HMAC of the body with the app secret) is checked on
every call, and message ids are de-duplicated because WhatsApp retries deliveries.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import os
import re
import secrets
from datetime import timedelta
from typing import Any, Callable

import httpx
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import WhatsAppLink, WhatsAppLinkCode, WhatsAppMessageSeen, utcnow
from ..security import UserSession, create_session
from ..settings import settings
from . import state
from .audit import audit_user

log = logging.getLogger("klx.whatsapp")
GRAPH = "https://graph.facebook.com/v21.0"
MAX_TEXT = 4000  # WhatsApp limit is 4096 characters
CODE_TTL = timedelta(minutes=15)


def cfg(name: str) -> str:
    return os.environ.get(name, "").strip()


def configured() -> bool:
    return bool(cfg("WHATSAPP_TOKEN") and cfg("WHATSAPP_PHONE_NUMBER_ID") and cfg("WHATSAPP_APP_SECRET"))


def digits(phone: str) -> str:
    return re.sub(r"\D", "", phone or "")


def mask(phone: str) -> str:
    d = digits(phone)
    return f"+{d[:3]} ••• {d[-3:]}" if len(d) > 6 else "+•••"


# --------------------------------------------------------------------------- transport (replaceable in tests)
def _graph_post(path: str, payload: dict[str, Any]) -> None:
    r = httpx.post(f"{GRAPH}/{path}", json=payload, timeout=15,
                   headers={"Authorization": f"Bearer {cfg('WHATSAPP_TOKEN')}"})
    if r.status_code >= 300:
        log.warning("WhatsApp send failed: %s %s", r.status_code, r.text[:300])


def _graph_media(media_id: str) -> tuple[bytes, str]:
    h = {"Authorization": f"Bearer {cfg('WHATSAPP_TOKEN')}"}
    meta = httpx.get(f"{GRAPH}/{media_id}", headers=h, timeout=15).json()
    data = httpx.get(meta["url"], headers=h, timeout=30, follow_redirects=True).content
    return data, meta.get("mime_type", "")


post: Callable[[str, dict[str, Any]], None] = _graph_post
download_media: Callable[[str], tuple[bytes, str]] = _graph_media


def send_text(to: str, body: str) -> None:
    for chunk in _chunks(body):
        post(f"{cfg('WHATSAPP_PHONE_NUMBER_ID')}/messages",
             {"messaging_product": "whatsapp", "to": to, "type": "text", "text": {"body": chunk, "preview_url": False}})


def send_buttons(to: str, body: str, buttons: list[tuple[str, str]]) -> None:
    """Up to 3 reply buttons (id, title ≤ 20 chars) under a short text."""
    post(f"{cfg('WHATSAPP_PHONE_NUMBER_ID')}/messages", {
        "messaging_product": "whatsapp", "to": to, "type": "interactive",
        "interactive": {"type": "button", "body": {"text": body[:1024]},
                        "action": {"buttons": [{"type": "reply", "reply": {"id": i, "title": t[:20]}} for i, t in buttons[:3]]}},
    })


def _chunks(text: str) -> list[str]:
    text = text.strip() or "…"
    out = []
    while len(text) > MAX_TEXT:
        cut = text.rfind("\n", 0, MAX_TEXT)
        cut = cut if cut > MAX_TEXT // 2 else MAX_TEXT
        out.append(text[:cut])
        text = text[cut:].lstrip()
    return out + [text]


# --------------------------------------------------------------------------- webhook security
def verify_signature(body: bytes, header: str | None) -> bool:
    secret = cfg("WHATSAPP_APP_SECRET")
    if not secret or not header or not header.startswith("sha256="):
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header.split("=", 1)[1])


# --------------------------------------------------------------------------- linking
def new_link_code(db: Session, user: UserSession) -> dict[str, Any]:
    now = utcnow()
    for old in db.scalars(select(WhatsAppLinkCode).where(WhatsAppLinkCode.email == user.email, WhatsAppLinkCode.role == user.role,
                                                         WhatsAppLinkCode.used_at.is_(None))):
        db.delete(old)
    code = f"{secrets.randbelow(1_000_000):06d}"
    while db.get(WhatsAppLinkCode, code):
        code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(WhatsAppLinkCode(code=code, email=user.email, role=user.role, expires_at=now + CODE_TTL))
    audit_user(db, user, "whatsapp.link_code", entity_type="whatsapp", entity_id=user.role)
    db.commit()
    number = digits(cfg("WHATSAPP_DISPLAY_NUMBER"))
    return {"code": code, "expires_at": (now + CODE_TTL).isoformat() + "Z", "message": f"LINK {code}",
            "number": f"+{number}" if number else None,
            "deep_link": f"https://wa.me/{number}?text=LINK%20{code}" if number else None}


def links_of(db: Session, user: UserSession) -> list[dict[str, Any]]:
    rows = db.scalars(select(WhatsAppLink).where(WhatsAppLink.email == user.email, WhatsAppLink.role == user.role))
    return [{"id": r.phone[-4:], "phone": mask(r.phone), "linked_at": r.linked_at.isoformat() + "Z",
             "last_message_at": r.last_message_at.isoformat() + "Z" if r.last_message_at else None} for r in rows]


def unlink(db: Session, user: UserSession, suffix: str) -> None:
    rows = [r for r in db.scalars(select(WhatsAppLink).where(WhatsAppLink.email == user.email, WhatsAppLink.role == user.role))
            if r.phone.endswith(suffix)]
    if len(rows) != 1:
        raise HTTPException(404, "no linked number matches")
    db.delete(rows[0])
    audit_user(db, user, "whatsapp.unlinked", entity_type="whatsapp", entity_id=mask(rows[0].phone))
    db.commit()


def _session_for(db: Session, link: WhatsAppLink) -> UserSession | None:
    try:
        return create_session(db, state.get_world(db), link.role, link.email)
    except HTTPException:
        return None  # person left, lost their reports or approver rights: the link no longer grants anything


# --------------------------------------------------------------------------- inbound
HELP = ("*ReturnZero on WhatsApp*\n"
        "• Ask anything: _who is at risk next month?_\n"
        "• Act: _assign C00043 to Ana Silva by 2027-03-31_, _approve pending requests_, _remind my team_. "
        "I list the actions; reply *confirm 1*, *confirm all* or *cancel*.\n"
        "• Send a CSV or Excel file to get a summary.\n"
        "• _open compliance_ sends a link to that screen.\n"
        "• *unlink* disconnects this number.")


def handle_webhook(db: Session, payload: dict[str, Any]) -> int:
    """Processes every message in a webhook payload. Returns how many were handled."""
    n = 0
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            for msg in (change.get("value") or {}).get("messages") or []:
                mid = msg.get("id")
                if not mid or db.get(WhatsAppMessageSeen, mid):
                    continue
                db.add(WhatsAppMessageSeen(message_id=mid))
                db.commit()
                try:
                    handle_message(db, msg)
                except Exception:  # noqa: BLE001 - one bad message must not block the others
                    log.exception("WhatsApp message %s failed", mid)
                    db.rollback()
                    send_text(digits(msg.get("from", "")), "Sorry, something went wrong on my side. Please try again.")
                n += 1
    return n


def _text_of(msg: dict[str, Any]) -> str:
    t = msg.get("type")
    if t == "text":
        return (msg.get("text") or {}).get("body", "")
    if t == "interactive":
        i = msg.get("interactive") or {}
        return ((i.get("button_reply") or i.get("list_reply") or {}).get("id") or "").replace(":", " ")
    if t == "button":
        return (msg.get("button") or {}).get("payload") or (msg.get("button") or {}).get("text", "")
    return ""


def handle_message(db: Session, msg: dict[str, Any]) -> None:
    phone = digits(msg.get("from", ""))
    text = _text_of(msg).strip()
    low = text.lower()

    m = re.fullmatch(r"(?:link|lier|connect)\s*(\d{6})", low)
    if m:
        return _link(db, phone, m.group(1))

    link = db.get(WhatsAppLink, phone)
    if not link:
        return send_text(phone, "Hi, I'm ReturnZero, the KLX Learning Hub assistant. This number isn't linked yet.\n"
                                "In the hub, open *Settings › WhatsApp*, get a code, then send it here as *LINK 123456*.")
    user = _session_for(db, link)
    if not user:
        return send_text(phone, "Your hub access for this role has ended, so I can't answer. Link again from the hub if needed.")
    link.last_message_at = utcnow()
    db.commit()

    if low in ("help", "aide", "?", "menu"):
        return send_text(phone, HELP)
    if low in ("unlink", "stop", "delier", "délier"):
        db.delete(link)
        audit_user(db, user, "whatsapp.unlinked", entity_type="whatsapp", entity_id=mask(phone), details={"by": "whatsapp"})
        db.commit()
        return send_text(phone, "Done, this number is no longer linked. Your data in the hub is unchanged.")
    if msg.get("type") == "document":
        return _document(db, phone, user, msg.get("document") or {})
    if re.fullmatch(r"(cancel|annuler|no|non)", low):
        link.pending = []
        db.commit()
        return send_text(phone, "Cancelled, nothing was changed.")
    m = re.fullmatch(r"(?:confirm|confirmer|ok|yes|oui)(?:\s+(all|tout|\d+(?:\s*[, ]\s*\d+)*))?", low)
    if m and link.pending:
        return _confirm(db, phone, user, link, m.group(1))
    if not text:
        return send_text(phone, "I can read text messages and CSV or Excel files. Send *help* for examples.")
    return _ask(db, phone, user, link, text)


def _link(db: Session, phone: str, code: str) -> None:
    row = db.get(WhatsAppLinkCode, code)
    if not row or row.used_at or row.expires_at < utcnow():
        return send_text(phone, "That code is invalid or expired. Get a new one in the hub under Settings › WhatsApp.")
    row.used_at = utcnow()
    link = db.get(WhatsAppLink, phone) or WhatsAppLink(phone=phone)
    link.email, link.role, link.pending, link.linked_at = row.email, row.role, [], utcnow()
    link = db.merge(link)
    db.flush()
    user = _session_for(db, link)
    if not user:
        db.rollback()
        return send_text(phone, "This hub account can't be used right now, so the number wasn't linked.")
    link.name = user.name
    audit_user(db, user, "whatsapp.linked", entity_type="whatsapp", entity_id=mask(phone))
    db.commit()
    send_text(phone, f"Linked ✅ Hi {user.name.split()[0]}, you're connected as *{user.role}*. "
                     "Ask me anything, or send *help* for examples.")


def _ask(db: Session, phone: str, user: UserSession, link: WhatsAppLink, text: str) -> None:
    from ..ai import actions as ai_actions
    from ..ai.agents import ask

    screen = _screen(text, user.role)
    if screen:
        return send_text(phone, f"{screen[1]}: {settings.public_url.rstrip('/')}{screen[0]}")
    world = state.get_world(db)
    res = ask(world, user, text)
    prop = ai_actions.propose(db, world, user, text)
    audit_user(db, user, "ai.chat", entity_type="ai", entity_id=res["trace_id"],
               details={"channel": "whatsapp", "question": text[:500], "intents": res["intents"], "mode": res["mode"],
                        "actions_proposed": len(prop["actions"]) if prop else 0})
    if prop is None:
        link.pending = []
        db.commit()
        return send_text(phone, to_whatsapp(res["answer"]))
    link.pending = prop["actions"]
    db.commit()
    acts = prop["actions"]
    if not acts:
        return send_text(phone, to_whatsapp(prop["message"]))
    lines = [to_whatsapp(prop["message"]), ""]
    for i, a in enumerate(acts, 1):
        lines.append(f"*{i}.* {a['title']}\n   _{a['detail']}_")
    lines.append("")
    lines.append("Reply *confirm 1*" + (", *confirm 1,3* or *confirm all*" if len(acts) > 1 else "") + ", or *cancel*.")
    send_text(phone, "\n".join(lines))
    send_buttons(phone, "Nothing changes until you confirm.",
                 [("confirm all", "Confirm all" if len(acts) > 1 else "Confirm"), ("cancel", "Cancel")])


def _confirm(db: Session, phone: str, user: UserSession, link: WhatsAppLink, which: str | None) -> None:
    from ..ai import actions as ai_actions

    pending = list(link.pending or [])
    if not which or which in ("all", "tout"):
        idx = list(range(len(pending))) if (which or len(pending) == 1) else []
        if not idx:
            return send_text(phone, f"Which one? Reply *confirm 1* to *confirm {len(pending)}*, or *confirm all*.")
    else:
        idx = sorted({int(x) - 1 for x in re.split(r"[\s,]+", which) if x})
        if any(i < 0 or i >= len(pending) for i in idx):
            return send_text(phone, f"There are {len(pending)} action(s). Reply with numbers from 1 to {len(pending)}.")
    results = []
    for i in idx:
        a = pending[i]
        try:
            r = ai_actions.execute(db, user, a["kind"], a["params"])
            audit_user(db, user, "ai.action.confirmed", entity_type="ai_action", entity_id=a["kind"],
                       details={"channel": "whatsapp", "params": a["params"], "message": r.get("message")})
            db.commit()
            results.append(f"✅ {i + 1}. {r['message']}")
        except HTTPException as exc:
            db.rollback()
            results.append(f"⚠️ {i + 1}. {exc.detail}")
    db.refresh(link)
    link.pending = [a for j, a in enumerate(pending) if j not in idx]
    db.commit()
    tail = f"\n\n{len(link.pending)} action(s) still waiting: reply *confirm all* or *cancel*." if link.pending else ""
    send_text(phone, "\n".join(results) + tail)


def _document(db: Session, phone: str, user: UserSession, doc: dict[str, Any]) -> None:
    from ..ai import files as ai_files

    name = doc.get("filename") or "file.csv"
    if not re.search(r"\.(csv|txt|xlsx|xlsm)$", name, re.I):
        return send_text(phone, "I can analyse .csv and .xlsx files. Please send one of those.")
    data, _ = download_media(doc["id"])
    try:
        out = ai_files.analyze(state.get_world(db), user, name, data, doc.get("caption") or "")
    except ai_files.BadFile as exc:
        return send_text(phone, f"I couldn't read that file: {exc}")
    audit_user(db, user, "ai.file", entity_type="ai", entity_id=name, details={"channel": "whatsapp", "file": out["attachment"]})
    db.commit()
    send_text(phone, to_whatsapp(out["answer"]))


SCREENS = {
    "/dashboard": ("Overview", ["dashboard", "overview", "home"]), "/compliance": ("Compliance center", ["compliance", "conformite"]),
    "/requests": ("Approvals and requests", ["approvals", "requests", "demandes"]), "/assignments": ("Assignments", ["assignments"]),
    "/catalogue": ("Catalogue", ["catalogue", "catalog", "courses"]), "/people": ("Employees", ["team", "employees", "people"]),
    "/my-learning": ("My learning", ["my learning", "learning"]), "/certifications": ("Certifications", ["certifications"]),
    "/insights": ("Insights", ["insights", "kpis"]), "/ifcam": ("IFCAM center", ["ifcam"]),
    "/data-sources": ("Data sources", ["data sources", "imports"]), "/settings": ("Settings", ["settings"]),
}


def _screen(text: str, role: str) -> tuple[str, str] | None:
    m = re.fullmatch(r"(?:open|go to|show me|ouvre|ouvrir)\s+(?:the |my |la |le |les )?(.+?)(?: page| screen| center)?[?.!]*",
                     text.strip().lower())
    if not m:
        return None
    q = m.group(1)
    for href, (label, words) in SCREENS.items():
        if q in words or any(w in q for w in words):
            return href, label
    return None


def to_whatsapp(md: str) -> str:
    """Markdown answer -> WhatsApp formatting (*bold*, _italic_, plain links)."""
    base = settings.public_url.rstrip("/")
    s = re.sub(r"\[([^\]]+)\]\((/[^)]*)\)", lambda m: f"{m.group(1)} ({base}{m.group(2)})", md)
    s = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1 (\2)", s)
    s = re.sub(r"(?<!\*)\*(?!\*)([^*\n]+)(?<!\*)\*(?!\*)", r"_\1_", s)  # *italic* -> _italic_
    s = re.sub(r"\*\*([^*]+)\*\*", r"*\1*", s)  # **bold** -> *bold*
    s = re.sub(r"^#{1,6}\s*(.+)$", r"*\1*", s, flags=re.M)
    s = re.sub(r"^\s*[-*]\s+", "• ", s, flags=re.M)
    s = re.sub(r"^>\s?", "", s, flags=re.M)
    s = s.replace("\n---\n", "\n")
    return s.strip()
