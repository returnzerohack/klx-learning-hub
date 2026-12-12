"""KLX Learning Hub API."""
from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .api import admin, ai, auth, intelligence, people, whatsapp, workflow
from .db.session import SessionLocal, create_all
from .services.state import get_state
from .settings import settings

logging.basicConfig(level=logging.INFO)

app = FastAPI(title="KLX Learning Hub API", version="1.0.0",
              description="Training management, deterministic compliance, IFCAM directory automation and role-aware AI.")
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

for r in (auth.router, people.router, workflow.router, admin.router, ai.router, intelligence.router, whatsapp.router):
    app.include_router(r)


@app.on_event("startup")
def _startup() -> None:
    create_all()


@app.get("/api/health")
def health():
    db = SessionLocal()
    try:
        init = get_state(db, "initialized")
    finally:
        db.close()
    if not init:
        return JSONResponse({"status": "not_initialized", "hint": "run: python -m app.cli init"}, status_code=503)
    return {"status": "ok", "initialized": init}
