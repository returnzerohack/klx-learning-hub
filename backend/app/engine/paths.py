"""Learning Path progress (FD 2.17, 3.8): completed mandatory modules / total mandatory
modules x 100. A module counts once whatever the number of attempts; optional modules
never change the denominator; a zero-module path yields N/A and a validation error."""
from __future__ import annotations

from collections import defaultdict
from typing import Any

from .compliance import Evidence
from .inputs import PathAssignment, PathModule
from .population import Population


def path_definitions(modules: list[PathModule], paths: dict[str, str] | None = None) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for pid, name in (paths or {}).items():
        out[pid] = {"path_id": pid, "name": name, "modules": []}
    for m in sorted(modules, key=lambda x: (x.path_id, x.sequence, x.module_id)):
        d = out.setdefault(m.path_id, {"path_id": m.path_id, "name": m.path_name, "modules": []})
        d["modules"].append({"module_id": m.module_id, "course_id": m.course_id, "mandatory": m.mandatory, "sequence": m.sequence})
    for d in out.values():
        mand = [m for m in d["modules"] if m["mandatory"]]
        d["mandatory_modules"] = len(mand)
        d["valid"] = len(mand) > 0
        d["validation_error"] = None if mand else "path has no mandatory modules; progress is N/A"
    return out


def path_progress(pop: Population, modules: list[PathModule], assignments: list[PathAssignment], ev: Evidence,
                  person_ids: set[str] | None = None, paths: dict[str, str] | None = None) -> list[dict[str, Any]]:
    defs = path_definitions(modules, paths)
    out = []
    for a in assignments:
        r = pop.resolve(a.email)
        pid = r.person_id if r.ok else None
        if person_ids is not None and pid not in person_ids:
            continue
        d = defs.get(a.path_id)
        mods_out = []
        completed_mand = 0
        if d:
            for m in d["modules"]:
                comp = ev.earliest_completion(pid, m["course_id"]) if pid else None
                prog = ev.progress.get((pid, m["course_id"])) if pid else None
                status = "Completed" if comp else ("In Progress" if (prog or 0) > 0 else "Not Started")
                if comp and m["mandatory"]:
                    completed_mand += 1
                mods_out.append({**m, "status": status, "progress": prog,
                                 "evidence": ({"provider": comp[1].provider, "source_file": comp[1].source_file,
                                               "source_row": comp[1].source_row, "completion_date": comp[0].isoformat()}
                                              if comp else None)})
        total = d["mandatory_modules"] if d else 0
        progress = (completed_mand / total * 100) if total else None
        if total == 0:
            status = "N/A"
        elif completed_mand == total:
            status = "Completed"
        elif completed_mand > 0 or any(m["status"] != "Not Started" for m in mods_out):
            status = "In Progress"
        else:
            status = "Not Started"
        out.append({"path_assignment_id": a.path_assignment_id, "email": a.email, "person_id": pid,
                    "identity_status": r.status, "path_id": a.path_id, "path_name": d["name"] if d else None,
                    "assigned_date": a.assigned_date.isoformat() if a.assigned_date else None,
                    "target_date": a.target_date.isoformat() if a.target_date else None,
                    "completed_mandatory": completed_mand, "total_mandatory": total,
                    "progress": progress, "progress_display": "N/A" if progress is None else f"{progress:.2f}%",
                    "status": status, "validation_error": (d or {}).get("validation_error") if d else "unknown path",
                    "modules": mods_out})
    return out


def path_progress_for_definition(modules_def: list[dict[str, Any]], completed_course_ids: set[str]) -> dict[str, Any]:
    """Pure helper used by tests: modules_def = [{course_id, mandatory}], returns progress/N-A."""
    mand = [m for m in modules_def if m["mandatory"]]
    if not mand:
        return {"progress": None, "display": "N/A", "status": "N/A", "validation_error": "path has no mandatory modules"}
    done = len({m["course_id"] for m in mand if m["course_id"] in completed_course_ids})
    p = done / len(mand) * 100
    return {"progress": p, "display": f"{p:.2f}%", "status": "Completed" if done == len(mand) else ("In Progress" if done else "Not Started"),
            "validation_error": None}


def group_by_path(rows: list[dict[str, Any]]) -> dict[str, dict[str, int]]:
    agg: dict[str, dict[str, int]] = defaultdict(lambda: {"Completed": 0, "In Progress": 0, "Not Started": 0, "N/A": 0})
    for r in rows:
        agg[r["path_id"]][r["status"]] += 1
    return dict(agg)
