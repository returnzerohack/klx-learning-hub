"""In-application notifications (FD 2.6). External delivery is out of scope.

* The first data load records a status baseline without retrospective notifications.
* Afterwards, new business events and actual status transitions notify authorized
  affected recipients once per event (unique event_key per recipient).
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import Notification, StatusSnapshot, utcnow
from ..engine.compliance import AT_RISK, NON_COMPLIANT
from ..engine.world import World
from .audit import audit


def notify(db: Session, *, recipient_email: str, recipient_role: str, kind: str, title: str, body: str = "",
           entity_type: str | None = None, entity_id: str | None = None, event_key: str) -> bool:
    exists = db.scalar(select(Notification.id).where(Notification.event_key == event_key,
                                                     Notification.recipient_email == recipient_email.lower()))
    if exists:
        return False
    db.add(Notification(recipient_email=recipient_email.lower(), recipient_role=recipient_role, kind=kind, title=title,
                        body=body, entity_type=entity_type, entity_id=entity_id, event_key=event_key))
    audit(db, actor_email=None, actor_role="System", action="notification.created", entity_type=entity_type,
          entity_id=entity_id, subject_email=recipient_email.lower(),
          after={"kind": kind, "title": title, "recipient_role": recipient_role, "event_key": event_key})
    return True


def manager_email_of(world: World, person_id: str) -> str | None:
    mid = world.pop.manager_of.get(person_id)
    if mid and world.pop.is_active(mid):
        return world.pop.persons[mid].email
    return None


def sync_status_transitions(db: Session, world: World, *, notify_changes: bool) -> dict[str, int]:
    """Compare current obligation statuses with the stored snapshot. New At Risk /
    Non-Compliant transitions notify the employee and their direct manager."""
    existing = {s.obligation_key: s for s in db.scalars(select(StatusSnapshot))}
    created = transitions = 0
    allow = notify_changes and world.params.notify_risk_transitions
    for o in world.compliance.obligations.values():
        p = world.pop.persons[o.person_id]
        snap = existing.get(o.key)
        if snap is None:
            db.add(StatusSnapshot(obligation_key=o.key, person_email=p.email.lower(), status=o.compliance, transitions=0))
            changed, seq = (o.compliance in (AT_RISK, NON_COMPLIANT)), 1
        elif snap.status != o.compliance:
            snap.transitions += 1
            snap.status, snap.updated_at = o.compliance, utcnow()
            changed, seq = (o.compliance in (AT_RISK, NON_COMPLIANT)), snap.transitions
            transitions += 1
        else:
            continue
        if not (allow and changed):
            continue
        due = o.target_date.isoformat() if o.target_date else "n/a"
        key = f"risk:{o.key}:{seq}:{o.compliance}"
        title = f"{o.title}: {o.compliance}"
        body = f"Obligation now {o.compliance} (target {due}, reference date {world.ref.isoformat()})."
        if notify(db, recipient_email=p.email, recipient_role="Employee", kind="risk_transition", title=title, body=body,
                  entity_type="obligation", entity_id=o.key, event_key=key):
            created += 1
        m = manager_email_of(world, o.person_id)
        if m and notify(db, recipient_email=m, recipient_role="Manager", kind="risk_transition",
                        title=f"{p.full_name} - {title}", body=body, entity_type="obligation", entity_id=o.key, event_key=key):
            created += 1
    return {"notifications": created, "transitions": transitions}
