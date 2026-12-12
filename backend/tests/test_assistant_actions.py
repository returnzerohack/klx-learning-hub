"""Assistant actions: proposals stay in scope, nothing runs before confirmation, execution uses the
regular workflow rules; attached CSV / Excel files are profiled and matched inside the user's scope."""
from __future__ import annotations

import io


def _chat(api, role, q):
    r = api.post(role, "/api/ai/chat", json={"message": q})
    assert r.status_code == 200, r.text
    return r.json()


def test_assistant_assign_needs_confirmation(api):
    team = api.get("Manager", "/api/people?limit=2").json()["items"]
    course = api.get("Training", "/api/catalogue?limit=3").json()
    course = (course["items"] if isinstance(course, dict) else course)[1]
    before = api.get("Manager", "/api/assignments").json()
    n_before = len(before["items"] if isinstance(before, dict) else before)

    res = _chat(api, "Manager", f"Assign {course['course_id']} to {team[0]['name']} by 2027-03-31")
    assert res["intents"][0] == "action:assign"
    (card,) = res["actions"]
    assert card["params"] == {"course_id": course["course_id"], "type": "Mandatory", "target_date": "2027-03-31",
                              "person_ids": [team[0]["person_id"]], "bus": None}
    after = api.get("Manager", "/api/assignments").json()
    assert len(after["items"] if isinstance(after, dict) else after) == n_before  # proposing changes nothing

    # wrong role is refused; the manager's confirmation creates it; a repeat is idempotent
    assert api.post("Employee", "/api/ai/actions/execute", json={"kind": "assign", "params": card["params"]}).status_code == 403
    ok = api.post("Manager", "/api/ai/actions/execute", json={"kind": "assign", "params": card["params"]})
    assert ok.status_code == 200 and ok.json()["message"].startswith("1 assignment")
    again = api.post("Manager", "/api/ai/actions/execute", json={"kind": "assign", "params": card["params"]}).json()
    assert again["message"].startswith("0 assignment")

    # a manager cannot use the action endpoint to reach someone outside their reports
    outsider = next(p for p in api.get("Training", "/api/people?limit=400").json()["items"]
                    if p["person_id"] not in {t["person_id"] for t in api.get("Manager", "/api/people?limit=400").json()["items"]})
    bad = api.post("Manager", "/api/ai/actions/execute", json={"kind": "assign", "params": {**card["params"], "person_ids": [outsider["person_id"]]}})
    assert bad.status_code == 403


def test_assistant_recommend_and_questions(api):
    q = _chat(api, "Manager", "recommend me a course on python")
    assert not q.get("actions") and not q["intents"][0].startswith("action:")
    missing = _chat(api, "Manager", "assign something")
    assert missing["actions"] == [] and "need" in missing["answer"]


def test_assistant_approve_requests(api):
    res = _chat(api, "Training", "approve pending requests")
    assert res["actions"], res["answer"]
    card = res["actions"][0]
    assert card["kind"] == "decide" and card["params"]["decision"] == "Approved"
    rid = card["params"]["request_id"]
    ok = api.post("Training", "/api/ai/actions/execute", json={"kind": "decide", "params": card["params"]})
    assert ok.status_code == 200, ok.text
    assert rid not in {a["params"]["request_id"] for a in _chat(api, "Training", "approve pending requests")["actions"]}
    assert api.post("Training", "/api/ai/actions/execute", json={"kind": "decide", "params": card["params"]}).status_code == 409
    rej = _chat(api, "Training", f"reject request {rid}")
    assert rej["actions"] == []


def test_assistant_remind_and_plan(api):
    team = api.get("Manager", "/api/people?limit=1").json()["items"]
    res = _chat(api, "Manager", f"remind {team[0]['name']}")
    (card,) = res["actions"]
    ok = api.post("Manager", "/api/ai/actions/execute", json={"kind": "remind", "params": {**card["params"], "note": "Please finish this week."}})
    assert ok.status_code == 200 and "Reminder sent" in ok.json()["message"]
    plan = _chat(api, "Training", "approve the remediation plan")
    assert {a["params"]["action_id"] for a in plan["actions"]} <= {"notify_managers", "notify_cert_holders"}


def test_assistant_analyzes_csv(api):
    people = api.get("Manager", "/api/people?limit=3").json()["items"]
    lines = ["Email;Hours;Completed", *[f"{p['email']};{i + 1.5};2026-11-0{i + 1}" for i, p in enumerate(people)],
             "someone.else@example.invalid;2;2026-11-05"]
    files = {"file": ("team.csv", io.BytesIO("\n".join(lines).encode()), "text/csv")}
    r = api.c.post("/api/ai/analyze-file", headers=api.h("Manager"), files=files, data={"message": "summarise"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["attachment"] == {"name": "team.csv", "rows": 4, "columns": 3, "provider_export": None}
    ppl = d["facts"]["file"]["hub_matches"]["people"]
    assert ppl["in_your_scope"] == 3 and ppl["outside_scope_or_unknown"] == 1
    assert "someone.else" not in d["answer"]
    hours = next(c for c in d["facts"]["file"]["columns"] if c["name"] == "Hours")
    assert hours["type"] == "number" and hours["sum"] == 9.5
    bad = api.c.post("/api/ai/analyze-file", headers=api.h("Manager"), files={"file": ("x.pdf", io.BytesIO(b"%PDF"), "application/pdf")})
    assert bad.status_code == 400
