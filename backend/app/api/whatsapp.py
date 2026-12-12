"""WhatsApp channel: webhook for Meta, and link management for signed-in users."""
from __future__ import annotations

import json

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from ..db.session import SessionLocal, get_db
from ..security import UserSession, current_user
from ..services import whatsapp as wa

router = APIRouter(prefix="/api/whatsapp", tags=["whatsapp"])


@router.get("/status")
def status(user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    number = wa.digits(wa.cfg("WHATSAPP_DISPLAY_NUMBER"))
    return {"configured": wa.configured(), "number": f"+{number}" if number else None, "links": wa.links_of(db, user)}


@router.post("/link-code")
def link_code(user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    if not wa.configured():
        raise HTTPException(503, "WhatsApp isn't set up on this server yet (see docs/WHATSAPP.md).")
    return wa.new_link_code(db, user)


@router.delete("/links/{suffix}")
def unlink(suffix: str, user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    wa.unlink(db, user, suffix)
    return {"ok": True}


@router.get("/webhook", response_class=PlainTextResponse)
def verify(mode: str = Query("", alias="hub.mode"), token: str = Query("", alias="hub.verify_token"),
           challenge: str = Query("", alias="hub.challenge")):
    """Meta calls this once when the webhook URL is saved."""
    expected = wa.cfg("WHATSAPP_VERIFY_TOKEN")
    if mode == "subscribe" and expected and token == expected:
        return challenge
    raise HTTPException(403, "verification failed")


def _process(payload: dict) -> None:
    db = SessionLocal()
    try:
        wa.handle_webhook(db, payload)
    finally:
        db.close()


@router.post("/webhook")
async def receive(request: Request, background: BackgroundTasks):
    """Messages from WhatsApp. Answered in the background so Meta gets its 200 right away."""
    body = await request.body()
    if not wa.verify_signature(body, request.headers.get("X-Hub-Signature-256")):
        raise HTTPException(401, "bad signature")
    try:
        payload = json.loads(body or b"{}")
    except ValueError as exc:
        raise HTTPException(400, "invalid JSON") from exc
    background.add_task(_process, payload)
    return {"ok": True}
