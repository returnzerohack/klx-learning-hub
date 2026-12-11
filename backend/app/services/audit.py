"""Append-only audit trail (FD 2.14). Recalculations never delete or overwrite events."""
from __future__ import annotations

import json
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import Session

from ..db.models import AuditEvent


def _jsonable(v: Any) -> Any:
    if v is None:
        return None
    return json.loads(json.dumps(v, default=lambda o: o.isoformat() if isinstance(o, (date, datetime)) else str(o)))


def audit(db: Session, *, actor_email: str | None, actor_role: str | None, action: str, entity_type: str | None = None,
          entity_id: str | None = None, subject_email: str | None = None, before: Any = None, after: Any = None,
          source_file: str | None = None, source_row: int | None = None, details: Any = None) -> AuditEvent:
    ev = AuditEvent(actor_email=actor_email, actor_role=actor_role, action=action, entity_type=entity_type,
                    entity_id=entity_id, subject_email=(subject_email or None), before=_jsonable(before),
                    after=_jsonable(after), source_file=source_file, source_row=source_row, details=_jsonable(details))
    db.add(ev)
    return ev


def audit_user(db: Session, user, action: str, **kw: Any) -> AuditEvent:
    return audit(db, actor_email=user.email if user else None, actor_role=user.role if user else "System", action=action, **kw)
