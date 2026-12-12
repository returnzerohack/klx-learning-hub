"""Additive intelligence endpoints (UI brief v2): consistency with the dashboards, scope
enforcement, approval-gated remediation, AI provenance and the import dry run.
These are not FD acceptance cases, so they do not feed the test execution report."""
from __future__ import annotations

import csv
import io


def test_intel_trend_matches_dashboards(api):
    tr = api.get("Training", "/api/compliance/trend").json()
    company = api.get("Training", "/api/dashboard/company").json()
    assert tr["current"]["obligation_rate"] == company["rates"]["obligation_rate"]
    assert tr["current"]["employee_rate"] == company["rates"]["employee_rate"]
    dates = [p["date"] for p in tr["points"]]
    assert dates == sorted(dates) and tr["reference_date"] in dates
    assert all(p["projection"] == (p["date"] > tr["reference_date"]) for p in tr["points"])
    assert tr["method"]["history"].startswith("Recomputed")
    team = api.get("Manager", "/api/dashboard/team").json()
    mt = api.get("Manager", "/api/compliance/trend").json()
    assert mt["current"]["obligation_rate"] == team["rates"]["obligation_rate"]
    assert mt["scope"]["employees"] == team["team_size"]


def test_intel_forecast_scope(api, world):
    assert api.get("Finance", "/api/compliance/forecast").status_code == 403
    assert api.get("Finance", "/api/compliance/risks").status_code == 403
    me = api.user("Employee")
    rows = api.get("Employee", "/api/compliance/risks", params={"view": "all", "limit": 500}).json()["items"]
    assert rows and {r["person_id"] for r in rows} == {me["person_id"]}
    w = world()
    mgr = api.user("Manager")
    reports = {p.person_id for p in w.pop.direct_reports(mgr["person_id"])}
    mrows = api.get("Manager", "/api/compliance/risks", params={"view": "all", "limit": 500}).json()
    assert mrows["total"] > 0 and {r["person_id"] for r in mrows["items"]} <= reports
    fc = api.get("Training", "/api/compliance/forecast").json()
    assert fc["scope"]["company"] is True
    assert sum(fc["risk_tiers"].values()) == api.get("Training", "/api/compliance/risks", params={"view": "all"}).json()["total"]
    p30 = fc["projections"][0]
    assert p30["horizon_days"] == 30 and p30["deterministic"]["projection"] is True
    assert 0 <= p30["estimate"]["obligation_rate"] - p30["deterministic"]["obligation_rate"]["rate"] < 5
    br = fc["base_rates"]
    assert all(b["sample"] > 0 and 0 <= b["probability"] <= 1 for b in br)


def test_intel_risk_filters_and_export(api):
    up = api.get("Training", "/api/compliance/risks", params={"view": "upcoming", "limit": 500}).json()
    assert all(r["risk"] != "Critical" and r["days_to_deadline"] >= 0 for r in up["items"])
    od = api.get("Training", "/api/compliance/risks", params={"view": "overdue", "limit": 5}).json()
    assert od["total"] > 0 and all(r["compliance"] == "Non-Compliant" for r in od["items"])
    win = api.get("Training", "/api/compliance/risks", params={"view": "upcoming", "window": 15, "limit": 500}).json()
    assert all(r["days_to_deadline"] <= 15 for r in win["items"])
    certs = api.get("Training", "/api/compliance/risks", params={"view": "all", "kind": "certification", "limit": 500}).json()
    assert certs["total"] and all(r["kind"] == "certification" and r["on_time_estimate"] is None for r in certs["items"])
    r = api.get("Manager", "/api/compliance/risks.csv", params={"view": "all"})
    assert r.status_code == 200 and "@" not in r.content.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0][:3] == ["PersonId", "Code", "PrimaryBU"]
    audit = api.get("Manager", "/api/audit", params={"action": "export.downloaded"}).json()["items"]
    assert any(e["entity_id"] == "risk_register" for e in audit)


def test_intel_remediation_requires_approval_role(api):
    plan = api.get("Manager", "/api/compliance/plan", params={"horizon": 30}).json()
    action = next(a for a in plan["actions"] if a["id"] == "remind_reports")
    target = action["recipients"][0]
    assert api.post("Employee", "/api/compliance/plan/approve", json={"action_id": "remind_reports"}).status_code == 403
    assert api.post("Manager", "/api/compliance/plan/approve", json={"action_id": "notify_managers"}).status_code == 400
    res = api.post("Manager", "/api/compliance/plan/approve",
                   json={"action_id": "remind_reports", "horizon": 30, "person_ids": [target["person_id"]]}).json()
    assert res["executed"] == 1
    audit = api.get("Manager", "/api/audit", params={"action": "remediation.approved"}).json()["items"]
    assert audit and audit[0]["after"]["employees"] == [target["person_id"]]
    tplan = api.get("Training", "/api/compliance/plan", params={"horizon": 30}).json()
    ids = {a["id"] for a in tplan["actions"]}
    assert {"notify_managers", "notify_cert_holders"} <= ids
    holders = next(a for a in tplan["actions"] if a["id"] == "notify_cert_holders")["recipients"]
    one = holders[0]["person_id"]
    res = api.post("Training", "/api/compliance/plan/approve",
                   json={"action_id": "notify_cert_holders", "horizon": 30, "person_ids": [one]}).json()
    assert res["executed"] >= 1


def test_intel_assistant_provenance_and_routing(api):
    a = api.post("Manager", "/api/ai/chat", json={"message": "Explain the compliance decrease in my team over the last month"}).json()
    assert "compliance_trend" in a["facts"]["compliance"]
    assert a["reference_date"] and a["generated_at"] and a["sources"]
    labels = [s["label"] for s in a["steps"]]
    assert labels[0] == "Request received" and labels[-1] == "Final response" and "Grounding check" in labels
    assert all("agent" in t for t in a["tools"])
    b = api.post("Training", "/api/ai/chat", json={"message": "Which employees are at risk next month?"}).json()
    assert b["facts"]["compliance"]["risk_forecast"]["horizon_end"]
    c = api.post("Manager", "/api/ai/chat", json={"message": "Recommend training to reduce compliance risks"}).json()
    assert c["facts"]["recommendation"]["gap_courses"]["courses"]
    assert "risk_forecast" in c["facts"]["compliance"]
    roster = api.get("Employee", "/api/ai/agents").json()
    avail = {x["key"]: x["available"] for x in roster["agents"]}
    assert avail["ifcam"] is False and avail["compliance"] is True and roster["examples"]
    ins = api.get("Training", "/api/ai/insights").json()
    assert ins["highlights"] and all(h["text"] and h["evidence"] for h in ins["highlights"])


def test_intel_data_sources_and_preview(api, baseline):
    assert api.get("Manager", "/api/data/sources").status_code == 403
    ds = api.get("Training", "/api/data/sources").json()
    keys = {s["key"] for s in ds["sources"]}
    assert {"hr", "ifcam_extract", "linkedin", "pluralsight"} <= keys
    li = next(s for s in ds["sources"] if s["key"] == "linkedin")
    assert li["last_import"] and li["coverage"]["last"]
    import os
    from pathlib import Path

    from app.engine.sources import locate

    path = locate(Path(os.environ["KLX_DATA_DIR"]), "linkedin")
    with open(path, "rb") as fh:
        res = api.post("Training", "/api/imports/preview", files={"file": (path.name, fh, "text/csv")}, data={"provider": "LinkedIn"}).json()
    assert res["ok"] and res["would_insert"] == 0 and res["duplicates"] == res["rows"]
    bad = api.post("Training", "/api/imports/preview", files={"file": ("x.csv", b"a,b\n1,2\n", "text/csv")}, data={"provider": "LinkedIn"}).json()
    assert bad["ok"] is False and bad["missing_headers"]
    assert api.post("Employee", "/api/imports/preview", files={"file": ("x.csv", b"a\n", "text/csv")}, data={"provider": "LinkedIn"}).status_code == 403


def test_intel_catalogue_and_recommendations(api):
    ci = api.get("Employee", "/api/catalogue/insights").json()
    assert ci["skills"] and ci["mandatory"] and isinstance(ci["my_obligations"], dict)
    assert api.get("Employee", "/api/recommendations/me").json()["status"] == "ok"
    assert api.get("Manager", "/api/recommendations/me").status_code == 403


def test_intel_upload_excel_and_delimiters(api):
    """Excel workbooks and CSVs saved with another delimiter import exactly like the original export."""
    import os
    from datetime import datetime
    from pathlib import Path

    import openpyxl

    from app.engine.sources import locate
    from app.engine.util import parse_linkedin_ts

    path = locate(Path(os.environ["KLX_DATA_DIR"]), "linkedin")
    with open(path, encoding="utf-8-sig", newline="") as fh:
        rows = list(csv.reader(fh))
    ts_cols = {i for i, h in enumerate(rows[0]) if h.endswith("(PST/PDT)")}

    # .xlsx with real date cells: preview must see every row as already imported (identical parse)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(rows[0])
    for r in rows[1:]:
        cells: list = []
        for i, v in enumerate(r):
            ts = parse_linkedin_ts(v) if i in ts_cols else None
            cells.append(ts if isinstance(ts, datetime) else v)
        ws.append(cells)
    buf = io.BytesIO()
    wb.save(buf)
    xlsx = buf.getvalue()
    mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    res = api.post("Training", "/api/imports/preview", files={"file": ("linkedin.xlsx", xlsx, mime)}, data={"provider": "LinkedIn"}).json()
    assert res["ok"] and res["rows"] == len(rows) - 1
    assert res["would_insert"] == 0 and res["duplicates"] == res["rows"]

    # semicolon CSV (Excel, FR locale) for a comma provider is rewritten, not refused
    semi = io.StringIO()
    csv.writer(semi, delimiter=";").writerows(rows)
    res = api.post("Training", "/api/imports/preview", files={"file": ("li_semicolon.csv", semi.getvalue().encode(), "text/csv")},
                   data={"provider": "LinkedIn"}).json()
    assert res["ok"] and res["duplicates"] == res["rows"]

    # an actual import from Excel is idempotent too
    up = api.post("Training", "/api/imports/upload", files={"file": ("linkedin.xlsx", xlsx, mime)}, data={"provider": "LinkedIn"})
    assert up.status_code == 200 and up.json()["rows_inserted"] == 0 and up.json()["file_name"] == "linkedin.xlsx.csv"

    # unsupported formats get a clear message
    for name in ("old.xls", "notes.pdf"):
        r = api.post("Training", "/api/imports/preview", files={"file": (name, b"x", "application/octet-stream")}, data={"provider": "LinkedIn"})
        assert r.status_code == 400 and ("xlsx" in r.json()["detail"])
