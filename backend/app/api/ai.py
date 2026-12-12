from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..ai.agents import ask, executive_insights
from ..ai.guardrails import sanitize_payload
from ..ai.llm import llm_status
from ..ai.tools import Toolbox
from ..db.session import get_db
from ..engine.world import World
from ..security import UserSession, current_user, require
from ..services.audit import audit_user
from .common import world_dep

router = APIRouter(prefix="/api/ai", tags=["ai"])


class ChatIn(BaseModel):
    message: str


@router.get("/status")
def status():
    return llm_status()


@router.get("/agents")
def agents(user: UserSession = Depends(current_user)):
    from ..ai.agents import agent_roster

    return agent_roster(user.role)


@router.post("/chat")
def chat(body: ChatIn, user: UserSession = Depends(current_user), world: World = Depends(world_dep), db: Session = Depends(get_db)):
    if not body.message.strip():
        raise HTTPException(400, "empty message")
    res = ask(world, user, body.message)
    audit_user(db, user, "ai.chat", entity_type="ai", entity_id=res["trace_id"],
               details={"question": body.message[:500], "agents": res["agents"], "intents": res["intents"],
                        "tools": res["tools"], "mode": res["mode"], "guardrails": res["guardrails"]})
    db.commit()
    return res


@router.get("/insights")
def insights(bu: str | None = None, category: str | None = None, user: UserSession = Depends(require("Training", "Manager")),
             world: World = Depends(world_dep), db: Session = Depends(get_db)):
    res = executive_insights(world, user, bu, category)
    audit_user(db, user, "ai.insights", entity_type="ai", entity_id="executive", details={"bu": bu, "category": category, "mode": res["mode"]})
    db.commit()
    return res


@router.get("/catalogue-suggest")
def catalogue_suggest(q: str, user: UserSession = Depends(current_user), world: World = Depends(world_dep)):
    tb = Toolbox(world, user)
    flagged: list[str] = []
    res = sanitize_payload(tb.catalogue_search(q, limit=8), flagged)
    return {"query": q, "courses": res.get("courses", []), "source_data_instructions_neutralised": flagged,
            "grounding": "Suggestions are ranked catalogue entries; URLs come from the catalogue only (no fabricated links)."}
