"""Actions the assistant can prepare: assign, approve/reject requests, remind, approve plan actions, enrol.

The assistant never acts on its own. `propose` reads the question, resolves the course, people and
requests inside the user's scope, and returns action cards. Nothing changes until the user clicks
Confirm, which calls `execute`. `execute` runs the same service functions as the regular screens, so
every permission check, audit event and notification is identical to doing it by hand.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date, timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import RequestRow
from ..engine.world import World
from ..security import UserSession, approver_emails, is_direct_report
from ..services import state
from ..services import workflows as wfs
from .tools import Toolbox

MAX_CARDS = 8


def _fold(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s.lower()).strip()


ASSIGN_RE = re.compile(r"\b(assign|assigner|assigne|affect|attribu|recommend|recommand|recommende|suggest to)\w*")
ENROL_RE = re.compile(r"\b(enrol|enroll|inscri|sign me up|register me)\w*")
APPROVE_RE = re.compile(r"\b(approv|approuv|accept|valid|ok the|greenlight)\w*")
REJECT_RE = re.compile(r"\b(reject|rejet|refus|decline|deny|denie)\w*")
REMIND_RE = re.compile(r"\b(remind|relanc|rappel|nudge|ping)\w*")
REQUEST_RE = re.compile(r"\b(request|demande|requete|approval|pending)\w*")
PLAN_RE = re.compile(r"\b(plan|remediation|escalat|follow.?up)\w*")
TEAM_RE = re.compile(r"\b(my team|my reports|my direct reports|mon equipe|mes collaborateurs|everyone|all of them|team)\b")
MANDATORY_RE = re.compile(r"\b(mandatory|obligatoire|required|compulsory|must)\b")
RECO_RE = re.compile(r"\b(recommend|recommand|suggest|optional|optionnel)\w*")
REQ_ID_RE = re.compile(r"\b(r\d{3,})\b", re.I)
COURSE_ID_RE = re.compile(r"\b(c\d{4,6})\b", re.I)
ISO_DATE_RE = re.compile(r"\b(20\d{2})-(\d{1,2})-(\d{1,2})\b")
FR_DATE_RE = re.compile(r"\b(\d{1,2})/(\d{1,2})/(20\d{2})\b")
IN_DAYS_RE = re.compile(r"\b(?:in|within|dans|sous)\s+(\d{1,3})\s*(day|jour|week|semaine|month|mois)s?\b")

STOP = {"the", "a", "an", "course", "training", "formation", "le", "la", "les", "un", "une", "cours", "to", "for", "please",
        "pls", "can", "you", "could", "mandatory", "obligatoire", "as", "recommendation", "recommended", "of", "de", "du", "des",
        "in", "on", "me", "my", "team", "reports", "by", "with", "and", "et", "a", "au", "aux", "pour"}


def detect(question: str, role: str) -> str | None:
    q = _fold(question)
    if REMIND_RE.search(q) and role in ("Manager",):
        return "remind"
    if (APPROVE_RE.search(q) or REJECT_RE.search(q)) and PLAN_RE.search(q) and role in ("Manager", "Training"):
        return "plan"
    if (APPROVE_RE.search(q) or REJECT_RE.search(q)) and (REQUEST_RE.search(q) or REQ_ID_RE.search(q)) \
            and role in ("Manager", "Training", "Finance"):
        return "decide"
    if ENROL_RE.search(q) and role == "Employee":
        return "enrol"
    if ASSIGN_RE.search(q) and role in ("Manager", "Training"):
        # "recommend me a course" is a question for the recommendation agent, not an action
        if RECO_RE.search(q) and not ASSIGN_RE.search(re.sub(RECO_RE, "", q)) and re.search(r"\b(me|moi|for me|pour moi)\b", q):
            return None
        return "assign"
    return None


# --------------------------------------------------------------------------- resolvers
def _people_in(world: World, tb: Toolbox, q: str) -> list[str]:
    """People of the user's scope named in the question (full name, last+first, or email)."""
    hits: list[tuple[int, str]] = []
    for pid in tb.scope_ids():
        p = world.pop.persons[pid]
        name = _fold(p.full_name)
        if not name:
            continue
        toks = name.split()
        email = (p.email or "").lower()
        if (email and email in q) or name in q or (len(toks) >= 2 and f"{toks[-1]} {toks[0]}" in q):
            hits.append((q.find(toks[0]) if toks[0] in q else 0, pid))
    return [pid for _, pid in sorted(hits)]


def _strip_people(world: World, q: str, pids: list[str]) -> str:
    for pid in pids:
        p = world.pop.persons[pid]
        q = q.replace(_fold(p.full_name), " ").replace((p.email or "").lower(), " ")
        toks = _fold(p.full_name).split()
        if len(toks) >= 2:
            q = q.replace(f"{toks[-1]} {toks[0]}", " ")
    return q


def _bus_in(world: World, q: str) -> list[str]:
    bus = sorted({p.primary_bu for p in world.pop.active_persons() if p.primary_bu})
    return [b for b in bus if re.search(rf"\b{re.escape(_fold(b))}\b", q)]


def _course(world: World, tb: Toolbox, q: str, original: str) -> dict[str, Any] | None:
    m = COURSE_ID_RE.search(original)
    if m:
        cid = m.group(1).upper()
        c = world.wf.catalogue.get(cid)
        if c:
            return {"course_id": cid, "title": c.title, "provider": c.provider, "active": c.active,
                    "cost_eur": c.cost_eur, "duration_hours": c.duration_hours}
    quoted = re.findall(r"[\"“«']([^\"”»']{3,})[\"”»']", original)
    text = quoted[0] if quoted else q
    text = re.sub(ASSIGN_RE, " ", text)
    text = re.sub(ENROL_RE, " ", text)
    text = re.sub(r"\b(" + "|".join(map(re.escape, STOP)) + r")\b", " ", _fold(text))
    text = ISO_DATE_RE.sub(" ", FR_DATE_RE.sub(" ", IN_DAYS_RE.sub(" ", text)))
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) < 3:
        return None
    res = tb.catalogue_search(text, limit=1)
    courses = res.get("courses") or []
    if not courses:
        return None
    c = courses[0]
    return {"course_id": c["course_id"], "title": c["title"], "provider": c["provider"], "active": True,
            "cost_eur": c.get("cost_eur"), "duration_hours": c.get("duration_hours")}


def _target_date(world: World, q: str) -> tuple[str, bool]:
    m = ISO_DATE_RE.search(q)
    try:
        if m:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3))).isoformat(), True
        m = FR_DATE_RE.search(q)
        if m:
            return date(int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat(), True
    except ValueError:
        pass
    m = IN_DAYS_RE.search(q)
    if m:
        n = int(m.group(1)) * {"day": 1, "jour": 1, "week": 7, "semaine": 7, "month": 30, "mois": 30}[m.group(2)]
        return (world.ref + timedelta(days=n)).isoformat(), True
    return (world.ref + timedelta(days=30)).isoformat(), False


def _card(kind: str, title: str, detail: str, params: dict[str, Any], *, tone: str = "default",
          editable: list[str] | None = None) -> dict[str, Any]:
    return {"kind": kind, "title": title, "detail": detail, "params": params, "tone": tone, "editable": editable or []}


# --------------------------------------------------------------------------- proposals
def propose(db: Session, world: World, user: UserSession, question: str) -> dict[str, Any] | None:
    kind = detect(question, user.role)
    if not kind:
        return None
    q = _fold(question)
    tb = Toolbox(world, user)
    fn = {"assign": _propose_assign, "decide": _propose_decide, "remind": _propose_remind,
          "plan": _propose_plan, "enrol": _propose_enrol}[kind]
    out = fn(db, world, user, tb, q, question)
    out["intent"] = kind
    return out


def _propose_assign(db, world, user, tb, q, original):
    pids = _people_in(world, tb, q)
    bus = _bus_in(world, q) if user.role == "Training" else []
    team = bool(TEAM_RE.search(q))
    if user.role == "Manager" and (team or not pids):
        if team:
            pids = [p.person_id for p in world.pop.direct_reports(user.person_id)]
    course = _course(world, tb, _strip_people(world, q, pids), original)
    missing = []
    if not course:
        missing.append("which course (its name in quotes, or its ID such as C00043)")
    if not pids and not bus:
        missing.append("who should get it (a name from your scope" + (", a BU" if user.role == "Training" else ", or \"my team\"") + ")")
    if missing:
        return {"actions": [], "message": "I can prepare that assignment, but I need " + " and ".join(missing) + "."}
    if not course["active"]:
        return {"actions": [], "message": f"**{course['title']}** is deactivated, so it can't be assigned."}
    # "assign" means an obligation unless the user says recommend / suggest / optional
    mandatory = bool(MANDATORY_RE.search(q)) or not RECO_RE.search(q)
    typ = "Mandatory" if mandatory else "Recommendation"
    target, explicit = _target_date(world, q)
    who = ", ".join(world.pop.persons[p].full_name for p in pids[:4]) + (f" and {len(pids) - 4} more" if len(pids) > 4 else "")
    if bus:
        who = (who + "; " if who else "") + "everyone in " + ", ".join(bus)
    params = {"course_id": course["course_id"], "type": typ, "target_date": target if mandatory else None,
              "person_ids": pids or None, "bus": bus or None}
    detail = f"{course['course_id']} · {course['provider']}. " + (
        f"Mandatory, target date {target}{'' if explicit else ' (default: 30 days, change it below)'}." if mandatory
        else "Recommendation: optional, doesn't affect compliance. Switch it to mandatory below to make it an obligation.")
    title = f"{'Assign' if mandatory else 'Recommend'} “{course['title']}” to {who}"
    card = _card("assign", title, detail, params, editable=["type", "target_date"])
    return {"actions": [card], "message": f"I've prepared this assignment. Check it, then **Confirm** to create it."}


def _pending_for(db: Session, world: World, user: UserSession) -> list[RequestRow]:
    reports = {p.email.lower() for p in world.pop.direct_reports(user.person_id)} if user.role == "Manager" else set()
    if user.role in ("Training", "Finance") and user.email.lower() not in approver_emails(db, user.role):
        return []
    out = []
    for r in db.scalars(select(RequestRow).order_by(RequestRow.request_id)):
        st = world.request_states.get(r.request_id, {})
        if st.get("state") != "Pending" or st.get("current_stage") != user.role:
            continue
        if user.role == "Manager" and r.email.lower() not in reports:
            continue
        out.append(r)
    return out


def _propose_decide(db, world, user, tb, q, original):
    decision = "Rejected" if REJECT_RE.search(q) else "Approved"
    pending = _pending_for(db, world, user)
    if user.role in ("Training", "Finance") and user.email.lower() not in approver_emails(db, user.role):
        return {"actions": [], "message": f"Your account isn't a configured **{user.role}** approver, so you can't decide requests. "
                                          "A Training administrator can add you under Access."}
    ids = {m.upper() for m in REQ_ID_RE.findall(original)}
    pids = _people_in(world, tb, q)
    emails = {world.pop.persons[p].email.lower() for p in pids}
    chosen = [r for r in pending if (not ids or r.request_id.upper() in ids) and (not emails or r.email.lower() in emails)]
    if ids and not chosen:
        return {"actions": [], "message": f"{', '.join(sorted(ids))} isn't waiting for a {user.role} decision from you."}
    if not chosen:
        return {"actions": [], "message": f"No request is waiting for your {user.role} decision right now."}
    cards = []
    for r in chosen[:MAX_CARDS]:
        p = world.pop.person_by_email(r.email)
        c = world.wf.catalogue.get(r.course_id or "")
        title = r.title or (c.title if c else r.course_id) or r.request_id
        cost = f"€{r.cost_eur:,.0f}" if (r.cost_eur or 0) > 0 else "free"
        cards.append(_card("decide", f"{'Approve' if decision == 'Approved' else 'Reject'} {r.request_id}: {title}",
                           f"Requested by {p.full_name if p else r.email} · {cost}"
                           + (f" · “{r.justification[:120]}”" if r.justification else ""),
                           {"request_id": r.request_id, "decision": decision},
                           tone="danger" if decision == "Rejected" else "default", editable=["comment"]))
    more = f" ({len(chosen) - MAX_CARDS} more are on the Approvals page.)" if len(chosen) > MAX_CARDS else ""
    return {"actions": cards, "message": f"{len(cards)} request{'s' if len(cards) != 1 else ''} wait for your decision. "
                                          f"Confirm each one, or all at once.{more}"}


def _propose_remind(db, world, user, tb, q, original):
    pids = _people_in(world, tb, q)
    if not pids and TEAM_RE.search(q):
        from ..services import forecast as fc

        p = fc.plan(world, user.role, tb.scope_ids(), 30)
        act = next((a for a in p["actions"] if a["id"] == "remind_reports"), None)
        if not act:
            return {"actions": [], "message": "None of your direct reports has training overdue or due within 30 days."}
        return {"actions": [_card("plan", act["label"], act["detail"], {"action_id": "remind_reports", "horizon": 30},
                                  editable=["note"])],
                "message": "Here's the reminder for everyone who needs one. Confirm to send it."}
    pids = [p for p in pids if is_direct_report(world, user.person_id, p)]
    if not pids:
        return {"actions": [], "message": "Who should I remind? Name one of your direct reports, or say \"remind my team\"."}
    cards = [_card("remind", f"Remind {world.pop.persons[p].full_name}",
                   "Sends an in-app reminder about their overdue and upcoming training.", {"person_id": p}, editable=["note"])
             for p in pids[:MAX_CARDS]]
    return {"actions": cards, "message": "Reminder ready. Add a note if you like, then confirm."}


def _propose_plan(db, world, user, tb, q, original):
    from ..services import forecast as fc

    p = fc.plan(world, user.role, tb.scope_ids(), 30)
    if not p["actions"]:
        return {"actions": [], "message": "The remediation plan has no action for your scope right now."}
    cards = [_card("plan", a["label"], f"{a['detail']} {a['effect']}", {"action_id": a["id"], "horizon": 30}, editable=["note"])
             for a in p["actions"]]
    return {"actions": cards, "message": "These are the actions of the current remediation plan. Each one runs only when you confirm it."}


def _propose_enrol(db, world, user, tb, q, original):
    course = _course(world, tb, q, original)
    if not course:
        return {"actions": [], "message": "Which course? Give its name in quotes or its ID (for example C00043)."}
    if (course.get("cost_eur") or 0) > 0:
        return {"actions": [], "message": f"**{course['title']}** costs €{course['cost_eur']:,.0f}, so it needs a training request "
                                          "(Manager, Training then Finance approval). Open the catalogue to submit one."}
    return {"actions": [_card("enrol", f"Enrol in “{course['title']}”",
                              f"{course['course_id']} · {course['provider']} · free, voluntary: no approval needed.",
                              {"course_id": course["course_id"]})],
            "message": "Free course, so you can enrol directly. Confirm to start."}


# --------------------------------------------------------------------------- execution
ROLES_FOR = {"assign": ("Manager", "Training"), "decide": ("Manager", "Training", "Finance"), "remind": ("Manager",),
             "plan": ("Manager", "Training"), "enrol": ("Employee",)}


def execute(db: Session, user: UserSession, kind: str, params: dict[str, Any]) -> dict[str, Any]:
    if kind not in ROLES_FOR:
        raise HTTPException(400, f"unknown action {kind}")
    if user.role not in ROLES_FOR[kind]:
        raise HTTPException(403, f"role {user.role} can't do this")
    p = params or {}
    if kind == "assign":
        typ = p.get("type") if p.get("type") in ("Mandatory", "Recommendation") else "Recommendation"
        target = p.get("target_date") if typ == "Mandatory" else None
        if user.role == "Training":
            res = wfs.bulk_assign(db, user, course_id=p["course_id"], type=typ, target_date=target,
                                  person_ids=p.get("person_ids"), bus=p.get("bus"))
            return {"ok": True, "message": f"{res['created']} assignment(s) created"
                                           + (f", {res['skipped_existing']} already had it" if res["skipped_existing"] else "") + ".",
                    "result": res, "href": "/assignments"}
        world = state.get_world(db)
        created, skipped, refused = 0, 0, []
        for pid in p.get("person_ids") or []:
            if not is_direct_report(world, user.person_id, pid):
                refused.append(pid)
                continue
            r = wfs.manager_assign(db, user, person_id=pid, course_id=p["course_id"], type=typ, target_date=target)
            created += 1 if r["created"] else 0
            skipped += 0 if r["created"] else 1
        if refused and not created and not skipped:
            raise HTTPException(403, "managers can only assign to their direct reports")
        return {"ok": True, "message": f"{created} assignment(s) created" + (f", {skipped} already had it" if skipped else "") + ".",
                "href": "/assignments"}
    if kind == "decide":
        res = wfs.decide_request(db, user, p["request_id"], p.get("decision", "Approved"), p.get("comment") or None)
        nxt = f", now at the {res['current_stage']} stage" if res.get("state") == "Pending" else ""
        return {"ok": True, "message": f"{p['request_id']} {p.get('decision', 'Approved').lower()}: {res.get('state', '').lower()}{nxt}.",
                "result": res, "href": "/requests"}
    if kind == "remind":
        world = state.get_world(db)
        if not is_direct_report(world, user.person_id, p["person_id"]):
            raise HTTPException(403, "reminders can only be sent to your direct reports")
        wfs.send_reminder(db, user, p["person_id"], p.get("note") or None)
        return {"ok": True, "message": f"Reminder sent to {world.pop.persons[p['person_id']].full_name}.", "href": "/people"}
    if kind == "plan":
        from ..api.intelligence import ApproveIn, approve_plan

        res = approve_plan(ApproveIn(action_id=p["action_id"], horizon=int(p.get("horizon") or 30), note=p.get("note") or None),
                           user=user, db=db)
        n = res.get("executed", 0)
        return {"ok": True, "message": f"Done: {n} notification(s) sent" + (f", {len(res['skipped'])} skipped" if res.get("skipped") else "") + ".",
                "result": res, "href": "/compliance"}
    if kind == "enrol":
        res = wfs.self_enrol(db, user, p["course_id"])
        return {"ok": True, "message": "You're enrolled." if res["enrolled"] else "You're already enrolled in this course.",
                "result": res, "href": "/my-learning"}
    raise HTTPException(400, "unsupported action")
