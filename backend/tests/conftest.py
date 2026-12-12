"""Acceptance-test harness implementing FD 4.1:
1. initialize a clean environment once and save the baseline snapshot;
2. run every case on an isolated copy of that snapshot;
3. the report records CaseID, result, actor/role, observed outcome and evidence."""
from __future__ import annotations

import json
import os
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
PROJECT = BACKEND.parent
TMP = Path(tempfile.mkdtemp(prefix="klx-at-"))

os.environ.setdefault("KLX_DATA_DIR", os.environ.get("KLX_DATA_DIR", ""))
if not os.environ["KLX_DATA_DIR"]:
    for cand in (PROJECT / "data", PROJECT.parent / "KLX_Hackathon_2026_V4.0_Participants_Clarificado 2" / "Participants"):
        if cand.exists():
            os.environ["KLX_DATA_DIR"] = str(cand)
            break
os.environ["DATABASE_URL"] = f"sqlite:///{(TMP / 'baseline.db').as_posix()}"
os.environ["KLX_OUTPUTS_DIR"] = str(TMP / "outputs")
os.environ["KLX_SNAPSHOTS_DIR"] = str(TMP / "snapshots")
os.environ["LLM_PROVIDER"] = os.environ.get("KLX_TEST_LLM", "none")  # deterministic by default
os.environ["KLX_ENV"] = "development"
os.environ["KLX_DEMO_LOGIN"] = "1"  # the acceptance cases use one-click role sessions
os.environ["KLX_RATE_LOGIN_PER_MIN"] = "100000"  # rate limits are tested on their own (test_security.py)
os.environ["KLX_RATE_AI_PER_MIN"] = "100000"
sys.path.insert(0, str(BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

from app.db import session as dbs  # noqa: E402
from app.services import state  # noqa: E402

REPORT: dict[str, dict] = {}
STARTED = time.time()


@pytest.fixture(scope="session")
def baseline():
    from app.services.seed import initialize

    if not os.environ.get("KLX_DATA_DIR") or not Path(os.environ["KLX_DATA_DIR"]).exists():
        pytest.skip("participant datasets not available (set KLX_DATA_DIR); running the unit tests only")

    summary = initialize(write_outputs=True, snapshot_name="baseline")
    dbs.configure().dispose()
    return {"db": TMP / "baseline.db", "summary": summary, "outputs": TMP / "outputs"}


_counter = {"n": 0}


@pytest.fixture()
def client(baseline):
    """Isolated copy of the initialized baseline for one case (FD 4.1 step 2)."""
    _counter["n"] += 1
    path = TMP / f"case_{_counter['n']:02d}.db"
    src = sqlite3.connect(baseline["db"])
    dst = sqlite3.connect(path)
    src.backup(dst)
    src.close()
    dst.close()
    dbs.configure(f"sqlite:///{path.as_posix()}")
    state.invalidate()
    from app.hardening import limiter
    from app.main import app

    limiter.reset()
    with TestClient(app) as c:
        yield c
    dbs.configure().dispose()
    state.invalidate()


class Api:
    def __init__(self, c: TestClient):
        self.c = c
        self.sessions: dict[str, dict] = {}

    def login(self, role: str, email: str | None = None) -> dict:
        r = self.c.post("/api/auth/login", json={"role": role, "client": "api", **({"email": email} if email else {})})
        assert r.status_code == 200, r.text
        d = r.json()
        d["headers"] = {"Authorization": f"Bearer {d['token']}"}
        self.sessions[role] = d
        return d

    def h(self, role: str) -> dict:
        if role not in self.sessions:
            self.login(role)
        return self.sessions[role]["headers"]

    def user(self, role: str) -> dict:
        self.h(role)
        return self.sessions[role]["user"]

    def get(self, role: str, url: str, **kw):
        return self.c.get(url, headers=self.h(role), **kw)

    def post(self, role: str, url: str, json=None, **kw):
        return self.c.post(url, headers=self.h(role), json=json, **kw)

    def put(self, role: str, url: str, json=None):
        return self.c.put(url, headers=self.h(role), json=json)

    def patch(self, role: str, url: str, json=None):
        return self.c.patch(url, headers=self.h(role), json=json)


@pytest.fixture()
def api(client) -> Api:
    return Api(client)


@pytest.fixture()
def world(client):
    db = dbs.SessionLocal()
    try:
        yield lambda: state.get_world(db)
    finally:
        db.close()


@pytest.fixture()
def evidence(request):
    case = request.node.name.split("_")[1].upper()
    entry = REPORT.setdefault(case, {"case": case, "title": request.node.function.__doc__ or "", "roles": set(),
                                     "observed": [], "evidence": {}, "result": "NOT RUN"})

    class E:
        def role(self, *roles):
            entry["roles"].update(roles)

        def observe(self, text: str):
            entry["observed"].append(text)

        def add(self, key: str, value):
            entry["evidence"][key] = value

    return E()


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    rep = outcome.get_result()
    if rep.when != "call" and not (rep.when == "setup" and rep.failed):
        return
    if not item.name.startswith("test_at"):
        return
    case = item.name.split("_")[1].upper()
    entry = REPORT.setdefault(case, {"case": case, "title": item.function.__doc__ or "", "roles": set(), "observed": [],
                                     "evidence": {}, "result": "NOT RUN"})
    entry["result"] = "PASS" if rep.passed else ("FAIL" if rep.failed else "SKIPPED")
    if rep.failed:
        entry["failure"] = str(rep.longrepr)[-1500:]


def pytest_sessionfinish(session, exitstatus):
    if not REPORT:
        return
    out_dir = Path(os.environ.get("KLX_TEST_REPORT_DIR", PROJECT / "docs"))
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = [REPORT[k] for k in sorted(REPORT)]
    for r in rows:
        r["roles"] = sorted(r["roles"]) if isinstance(r["roles"], set) else r["roles"]
    passed = sum(1 for r in rows if r["result"] == "PASS")
    lines = ["# Test execution report - KLX Learning Hub", "",
             f"Generated {time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime())} by `pytest tests/` "
             f"(duration {time.time() - STARTED:.0f} s). Each case ran on an isolated copy of the initialized baseline "
             "(FD 4.1); baseline outputs were not edited.", "",
             f"**Result: {passed} / {len(rows)} cases passed.**", "",
             "| CaseID | Result | Actor / role | Observed outcome |", "|---|---|---|---|"]
    for r in rows:
        obs = "<br>".join(o.replace("|", "\\|") for o in r["observed"]) or "-"
        lines.append(f"| {r['case']} | {r['result']} | {', '.join(r['roles']) or '-'} | {obs} |")
    lines += ["", "## Evidence", ""]
    for r in rows:
        lines += [f"### {r['case']} - {r['title'].strip()}", "", f"Result: **{r['result']}**", ""]
        if r.get("failure"):
            lines += ["```", r["failure"], "```", ""]
        if r["evidence"]:
            lines += ["```json", json.dumps(r["evidence"], indent=2, default=str, ensure_ascii=False)[:6000], "```", ""]
    (out_dir / "TEST_EXECUTION_REPORT.md").write_text("\n".join(lines), encoding="utf-8")
    (out_dir / "test_execution_report.json").write_text(json.dumps(rows, indent=2, default=str, ensure_ascii=False), encoding="utf-8")
