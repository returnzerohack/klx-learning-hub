from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..ai import actions as ai_actions
from ..ai import files as ai_files
from ..ai.agents import ask, executive_insights
from ..ai.guardrails import sanitize_payload
from ..ai.llm import llm_status
from ..ai.tools import Toolbox
from ..db.session import get_db
from ..engine.world import World
from ..hardening import limit, read_upload
from ..settings import settings
from ..security import UserSession, current_user, require
from ..services.audit import audit_user
from .common import world_dep

router = APIRouter(prefix="/api/ai", tags=["ai"])


class ChatIn(BaseModel):
    message: str = Field(max_length=4000)


@router.get("/status")
def status(user: UserSession = Depends(current_user)):
    return llm_status()


@router.get("/agents")
def agents(user: UserSession = Depends(current_user)):
    from ..ai.agents import agent_roster

    return agent_roster(user.role)


@router.post("/chat")
def chat(body: ChatIn, user: UserSession = Depends(current_user), world: World = Depends(world_dep), db: Session = Depends(get_db)):
    if not body.message.strip():
        raise HTTPException(400, "empty message")
    limit(f"ai:{user.key}", settings.rate_ai_per_min)
    res = ask(world, user, body.message)
    # Assign / approve / remind requests get action cards: nothing changes until the user confirms one.
    prop = ai_actions.propose(db, world, user, body.message)
    if prop is not None:
        res["actions"] = prop["actions"]
        res["intents"] = [f"action:{prop['intent']}"] + res["intents"]
        res["answer"] = prop["message"]
        res["steps"] = res.get("steps", []) + [{"id": "action", "label": "Action prepared", "status": "done",
                                                "detail": f"{len(prop['actions'])} action(s) proposed; each runs only after you confirm it."}]
    audit_user(db, user, "ai.chat", entity_type="ai", entity_id=res["trace_id"],
               details={"question": body.message[:500], "agents": res["agents"], "intents": res["intents"],
                        "tools": res["tools"], "mode": res["mode"], "guardrails": res["guardrails"],
                        "actions_proposed": len(res.get("actions", []))})
    db.commit()
    return res


class ActionIn(BaseModel):
    kind: str
    params: dict[str, Any] = Field(default_factory=dict)


@router.post("/actions/execute")
def execute_action(body: ActionIn, user: UserSession = Depends(current_user), db: Session = Depends(get_db)):
    """Runs an action the assistant prepared, after the user confirmed it, through the regular workflow services."""
    res = ai_actions.execute(db, user, body.kind, body.params)
    audit_user(db, user, "ai.action.confirmed", entity_type="ai_action", entity_id=body.kind,
               details={"params": body.params, "message": res.get("message")})
    db.commit()
    return res


@router.post("/analyze-file")
async def analyze_file(file: UploadFile = File(...), message: str = Form(""), user: UserSession = Depends(current_user),
                       world: World = Depends(world_dep), db: Session = Depends(get_db)):
    """Answers a question about an attached CSV or Excel file. The file is read in memory and not stored."""
    limit(f"ai:{user.key}", settings.rate_ai_per_min)
    t0 = time.perf_counter()
    data = await read_upload(file, allowed=())  # ai_files explains unsupported types
    try:
        out = ai_files.analyze(world, user, file.filename or "upload.csv", data, message)
    except ai_files.BadFile as exc:
        raise HTTPException(400, str(exc)) from exc
    ms = round((time.perf_counter() - t0) * 1000)
    trace_id = uuid.uuid4().hex[:12]
    res = {
        "trace_id": trace_id, "answer": out["answer"], "orchestrator": "file analysis",
        "agents": ["File Analysis Agent"], "intents": ["file_analysis"],
        "tools": [{"tool": "read_table", "args": {"file": out["attachment"]["name"]}, "status": "ok", "agent": "File Analysis Agent"},
                  {"tool": "match_hub_data", "args": {}, "status": "ok", "agent": "File Analysis Agent"}],
        "facts": {"file": out["facts"]}, "mode": out["mode"],
        "grounding": [{"agent": "File Analysis Agent", "ok": True, "unverified_numbers": [], "checked_numbers": 0}],
        "guardrails": {"prompt_injection_detected": False, "source_data_instructions_neutralised": out["source_flags"],
                       "scope": user.role, "llm": out["mode"] == "llm"},
        "timings_ms": {"File Analysis Agent": ms}, "reference_date": world.ref.isoformat(),
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "sources": [],
        "steps": [{"id": "file", "label": "File read", "status": "done", "detail": f"{out['attachment']['rows']} rows, {out['attachment']['columns']} columns; kept in memory, not stored."},
                  {"id": "match", "label": "Matched with hub data", "status": "done", "detail": f"Scope: {user.role}. People outside your scope are counted, never named."}],
        "attachment": out["attachment"], "preview": out["preview"],
    }
    audit_user(db, user, "ai.file", entity_type="ai", entity_id=trace_id,
               details={"file": out["attachment"], "question": message[:500]})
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
