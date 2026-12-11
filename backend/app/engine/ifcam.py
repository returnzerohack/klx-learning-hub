"""Deterministic IFCAM directory synchronization (FD 2.3, 3.5, 3.10).

Produces the import-ready 28-column directory and the field-level Change Report by
comparing the *normalized* previous directory with the reconciled current population.
Schema normalization (renames, default columns, trimming, PIFOR token normalization,
language defaults) is reported as diagnostics and never as business changes.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from .params import EngineParams
from .pifor import PiforEngine, normalize_tokens
from .population import Person, Population
from .util import SourceTable, clean, csv_text, fmt_dmy

CANONICAL_HEADERS: list[str] = [
    "ExternalId", "Login", "LastName", "FirstName", "Mail", "Import_DomainExternalId",
    "Structures.Structure.ExternalId", "Import_CodeProfils", "Prefix", "PositionTitle", "JobStartedOn#",
    "Category", "ManagerExternalId#", "Code", "PasswordClear!", "Gender", "BornOn", "DomainStartedOn#",
    "StartedOn#", "FinishedOn#", "Language!", "OptionalField1", "OptionalField2", "OptionalField3",
    "OptionalField4#", "OptionalEnumField4#", "OptionalField5", "ImportName",
]

PREVIOUS_HEADER_RENAMES: dict[str, str] = {
    "ExternalID": "ExternalId",
    "Email": "Mail",
    "JobStartedOn": "JobStartedOn#",
    "ManagerExternalId": "ManagerExternalId#",
    "DomainStartedOn": "DomainStartedOn#",
    "StartedOn": "StartedOn#",
    "FinishedOn": "FinishedOn#",
    "OptionalEnumField42": "OptionalEnumField4#",
}

CHANGE_REPORT_HEADERS = ["ExternalId", "Action", "Field", "Before", "After"]
VALID_LANGUAGES = {"1", "2"}

# output field -> HR attributes it derives from (for AT14 traceability)
FIELD_HR_SOURCES: dict[str, list[str]] = {
    "Login": ["Email K Lx"], "Mail": ["Email K Lx"], "FirstName": ["Full Name"], "LastName": ["Full Name"],
    "Structures.Structure.ExternalId": ["Business Unit"], "PositionTitle": ["Job Title"],
    "JobStartedOn#": ["Internalization Date", "Entry Date"], "Category": ["Employee Type"],
    "Code": ["Internal KLx", "External KLx"], "ManagerExternalId#": ["Manager Email"],
    "OptionalField4#": ["Business Unit", "Role", "Employee Type"], "Prefix": ["Gender"],
    "Gender": ["Gender"], "BornOn": ["Date Of Birth"],
}


@dataclass
class DirectoryRow:
    values: dict[str, str]
    origin: str  # existing | new | preserved_absent
    prev_index: int | None = None
    person_id: str | None = None
    trace: dict[str, dict[str, Any]] = field(default_factory=dict)


@dataclass
class IfcamResult:
    headers: list[str]
    rows: list[DirectoryRow]
    change_report: list[dict[str, Any]]
    exceptions: list[dict[str, Any]]
    normalization: dict[str, Any]
    quarantined: list[dict[str, Any]]
    removed: list[dict[str, Any]]
    manager_fallbacks: list[dict[str, Any]]
    stats: dict[str, Any]

    def directory_csv(self) -> bytes:
        return csv_text(self.headers, ([r.values[h] for h in self.headers] for r in self.rows), ";")

    def change_report_csv(self) -> bytes:
        return csv_text(CHANGE_REPORT_HEADERS,
                        ([c["ExternalId"], c["Action"], c["Field"], c["Before"], c["After"]] for c in self.change_report),
                        ",")

    def exceptions_csv(self) -> bytes:
        cols = ["Code", "ExternalId", "PersonEmail", "Message"]
        return csv_text(cols, ([e.get("code", ""), e.get("external_id", "") or "", e.get("email", "") or "",
                                e.get("message", "")] for e in self.exceptions), ",")


def _gender_code(g: str) -> str:
    g = (g or "").strip().lower()
    if g in {"male", "m", "masculin", "1"}:
        return "1"
    if g in {"female", "f", "féminin", "feminin", "2"}:
        return "2"
    return ""


def normalize_previous(prev: SourceTable, headers: list[str], params: EngineParams) -> tuple[list[dict[str, str]], dict[str, Any]]:
    """Normalize the previous directory into the canonical schema (FD 3.10)."""
    renamed = {src: dst for src, dst in PREVIOUS_HEADER_RENAMES.items() if src in prev.headers}
    ignored = [h for h in prev.headers if h.strip() == ""]
    unknown = [h for h in prev.headers if h.strip() and PREVIOUS_HEADER_RENAMES.get(h, h) not in headers]
    added = [h for h in headers if h not in {PREVIOUS_HEADER_RENAMES.get(x, x) for x in prev.headers}]
    stats = {"rows": len(prev), "renamed_headers": renamed, "ignored_trailing_empty_headers": len(ignored),
             "unknown_headers": unknown, "added_columns": added, "trimmed_values": 0,
             "password_cleared": 0, "optionalfield5_cleared": 0, "importname_defaulted": 0,
             "language_defaulted": 0, "pifor_token_normalized": 0}
    out: list[dict[str, str]] = []
    for row in prev:
        v: dict[str, str] = {h: "" for h in headers}
        for src, raw in row.items():
            if src == "__row__" or src.strip() == "":
                continue
            canon = PREVIOUS_HEADER_RENAMES.get(src, src)
            if canon not in v:
                continue
            raw_s = "" if raw is None else str(raw)
            if raw_s != raw_s.strip():
                stats["trimmed_values"] += 1
            v[canon] = raw_s.strip()
        if v["PasswordClear!"]:
            stats["password_cleared"] += 1
        v["PasswordClear!"] = ""
        if v["OptionalField5"]:
            stats["optionalfield5_cleared"] += 1
        v["OptionalField5"] = ""
        if v["ImportName"] != params.import_name:
            stats["importname_defaulted"] += 1
        v["ImportName"] = params.import_name
        if v["Language!"] not in VALID_LANGUAGES:
            stats["language_defaulted"] += 1
            v["Language!"] = params.default_ifcam_language
        norm = normalize_tokens(v["OptionalField4#"])
        if norm != v["OptionalField4#"]:
            stats["pifor_token_normalized"] += 1
        v["OptionalField4#"] = norm
        v["__row__"] = str(row["__row__"])
        out.append(v)
    return out, stats


def _removal_reason(p: Person, pop: Population) -> str:
    ref = pop.ref
    dep_mv = [m for m in pop.movement_log if m.get("person_id") == p.person_id and m.get("status") == "applied"
              and m.get("scenario", "").lower() == "departure"]
    if dep_mv:
        return f"Departure movement {dep_mv[0]['movement_id']} effective {dep_mv[0]['effective_date']}"
    if p.leave_date and p.leave_date <= ref:
        return f"Dated departure (Leave Date {p.leave_date.isoformat()})"
    if not p.is_active_flag:
        return "HR Is Active = false"
    if p.entry_date and p.entry_date > ref:
        return f"Not active on reference date (future Entry Date {p.entry_date.isoformat()})"
    return "Not active on reference date"


def reconcile(pop: Population, prev_table: SourceTable, pifor: PiforEngine, params: EngineParams,
              headers: list[str] | None = None) -> IfcamResult:
    headers = list(headers or CANONICAL_HEADERS)
    ref = params.reference_date
    prev, norm_stats = normalize_previous(prev_table, headers, params)
    exceptions: list[dict[str, Any]] = []
    quarantined: list[dict[str, Any]] = []
    removed: list[dict[str, Any]] = []
    fallbacks: list[dict[str, Any]] = []

    def exc(code: str, message: str, external_id: str = "", email: str = "", **extra: Any) -> None:
        exceptions.append({"code": code, "external_id": external_id, "email": email, "message": message, **extra})

    # ---- 1. link previous rows to current persons (email / explicit movement identity) ----
    mv_links: dict[str, str] = {}
    for p in pop.persons.values():
        for ext in p.directory_ids_from_movements:
            mv_links[ext] = p.person_id
    links: list[str | None] = []
    person_first_row: dict[str, int] = {}
    for i, row in enumerate(prev):
        res = pop.resolve(row["Mail"])
        if not res.ok and row["Login"]:
            res = pop.resolve(row["Login"])
        pid = res.person_id if res.ok else None
        mv_pid = mv_links.get(row["ExternalId"])
        if mv_pid and pid and mv_pid != pid:
            exc("LINK_CONFLICT", "movement ExternalId and directory email identify different people; left unresolved",
                row["ExternalId"], row["Mail"])
            pid = None
        elif mv_pid and not pid:
            pid = mv_pid
        if res.status == "ambiguous":
            exc("IDENTITY_AMBIGUOUS", "directory email matches more than one HR person", row["ExternalId"], row["Mail"])
        if pid is not None and pid in person_first_row:
            exc("DUPLICATE_DIRECTORY_IDENTITY",
                f"person already linked to row {person_first_row[pid] + 2}; later row preserved unchanged",
                row["ExternalId"], row["Mail"])
            pid = None
        if pid is not None:
            person_first_row[pid] = i
        links.append(pid)

    existing_ids = {r["ExternalId"] for r in prev}

    # ---- 2. existing rows: update survivors, remove departures, preserve absent ----------
    rows: list[DirectoryRow] = []
    for i, prow in enumerate(prev):
        base = {h: prow[h] for h in headers}
        pid = links[i]
        if pid is None:
            exc("ABSENT_FROM_HR", "no current HR identity and no departure evidence; previous row preserved",
                prow["ExternalId"], prow["Mail"])
            rows.append(DirectoryRow(values=base, origin="preserved_absent", prev_index=i))
            continue
        p = pop.persons[pid]
        if not p.active_on(ref):
            removed.append({"index": i, "external_id": prow["ExternalId"], "person_id": pid,
                            "reason": _removal_reason(p, pop), "values": base})
            continue
        v = dict(base)
        trace: dict[str, dict[str, Any]] = {}

        def setf(fld: str, new: str, rule: str) -> None:
            if v[fld] != new:
                trace[fld] = {"rule": rule}
            v[fld] = new

        email = p.email
        if email:
            setf("Login", email, "current HR email")
            setf("Mail", email, "current HR email")
        if p.full_name:
            setf("FirstName", p.first_name, "first token of current full name")
            setf("LastName", p.last_name, "remaining tokens of current full name")
        if p.bu_supported:
            setf("Structures.Structure.ExternalId", pop.structure[p.primary_bu], f"primary BU {p.primary_bu}")
        else:
            exc("UNKNOWN_BU_EXISTING", f"primary BU '{p.primary_bu or ''}' missing/unsupported; structure and PIFOR preserved",
                prow["ExternalId"], email)
        if not v["Import_CodeProfils"]:
            setf("Import_CodeProfils", params.default_profile, "empty profile defaulted")
        if p.job_title:
            setf("PositionTitle", p.job_title, "HR Job Title")
        if p.job_start:
            setf("JobStartedOn#", fmt_dmy(p.job_start),
                 "Internalization Date" if p.internalization_date else "Entry Date")
        if p.category:
            setf("Category", p.category, "HR Employee Type")
        if p.code:
            setf("Code", p.code, "current Internal/External KLx code")
        if p.bu_supported:
            pr = pifor.compute(p.category, p.primary_bu, p.role)
            if pr.diagnostic:
                exc("PIFOR_NO_MATCH", pr.diagnostic, prow["ExternalId"], email)
            setf("OptionalField4#", pr.value, f"PIFOR rule {pr.rule_priority} -> {pr.target_group}")
        if v["Language!"] not in VALID_LANGUAGES:
            v["Language!"] = params.default_ifcam_language
        rows.append(DirectoryRow(values=v, origin="existing", prev_index=i, person_id=pid, trace=trace))

    # ---- 3. new joiners --------------------------------------------------------------------
    linked = {x for x in links if x}
    candidates: list[DirectoryRow] = []
    for p in pop.persons.values():
        if p.person_id in linked or not p.active_on(ref):
            continue
        email = p.email
        if not p.code:
            quarantined.append({"person_id": p.person_id, "email": email, "reason": "no Internal/External KLx code"})
            exc("QUARANTINE_NO_CODE", "new record without code cannot get an ExternalId", "", email)
            continue
        if not p.bu_supported:
            quarantined.append({"person_id": p.person_id, "email": email,
                                "reason": f"unknown primary BU '{p.primary_bu or ''}'"})
            exc("QUARANTINE_UNKNOWN_BU", f"new record with missing/unsupported primary BU '{p.primary_bu or ''}' quarantined",
                params.new_external_id_prefix + p.code, email)
            continue
        if not email:
            quarantined.append({"person_id": p.person_id, "email": "", "reason": "no email for Login/Mail"})
            exc("QUARANTINE_NO_EMAIL", "new record without email", params.new_external_id_prefix + p.code, "")
            continue
        pr = pifor.compute(p.category, p.primary_bu, p.role)
        if pr.diagnostic:
            exc("PIFOR_NO_MATCH", pr.diagnostic, params.new_external_id_prefix + p.code, email)
        g = _gender_code(p.gender)
        v = {h: "" for h in headers}
        v.update({
            "ExternalId": params.new_external_id_prefix + p.code,
            "Login": email, "Mail": email, "LastName": p.last_name, "FirstName": p.first_name,
            "Import_DomainExternalId": params.ifcam_domain,
            "Structures.Structure.ExternalId": pop.structure[p.primary_bu],
            "Import_CodeProfils": params.default_profile, "Prefix": g, "PositionTitle": p.job_title,
            "JobStartedOn#": fmt_dmy(p.job_start), "Category": p.category or "", "Code": p.code,
            "PasswordClear!": "", "Gender": g, "BornOn": fmt_dmy(p.date_of_birth),
            "Language!": params.default_ifcam_language, "OptionalField4#": pr.value,
            "OptionalEnumField4#": "1", "OptionalField5": "", "ImportName": params.import_name,
        })
        candidates.append(DirectoryRow(values=v, origin="new", person_id=p.person_id,
                                       trace={"*": {"rule": f"new joiner; PIFOR rule {pr.rule_priority} -> {pr.target_group}"}}))
    # reject conflicting generated IDs
    counts: dict[str, int] = {}
    for c in candidates:
        counts[c.values["ExternalId"]] = counts.get(c.values["ExternalId"], 0) + 1
    new_rows: list[DirectoryRow] = []
    for c in candidates:
        ext = c.values["ExternalId"]
        if ext in existing_ids or counts[ext] > 1:
            quarantined.append({"person_id": c.person_id, "email": c.values["Mail"], "reason": f"conflicting generated ExternalId {ext}"})
            exc("QUARANTINE_ID_CONFLICT", "generated ExternalId conflicts with an existing or another new identity", ext, c.values["Mail"])
            continue
        new_rows.append(c)
    new_rows.sort(key=lambda r: r.values["ExternalId"])
    final = rows + new_rows

    # ---- 4. managers against the final export ---------------------------------------------
    ext_of_person = {r.person_id: r.values["ExternalId"] for r in final if r.person_id}
    all_ext = {r.values["ExternalId"] for r in final}
    fb_person = pop.person_by_email(params.prm_fallback_email)

    for r in final:
        own = r.values["ExternalId"]
        if r.person_id is None:  # preserved absent row: keep valid existing reference
            cur = r.values["ManagerExternalId#"]
            if cur and (cur not in all_ext or cur == own):
                exc("MANAGER_REFERENCE_CLEARED", f"existing manager reference '{cur}' not in final export", own, r.values["Mail"])
                r.trace["ManagerExternalId#"] = {"rule": f"cleared invalid reference {cur}"}
                r.values["ManagerExternalId#"] = ""
            continue
        p = pop.persons[r.person_id]
        new_mgr, rule = "", ""
        reason = "no HR manager"
        if p.manager_email:
            res = pop.resolve(p.manager_email)
            if res.ok:
                m = pop.persons[res.person_id]
                if m.person_id == p.person_id:
                    reason = "HR manager is self"
                elif not m.active_on(ref):
                    reason = f"HR manager {m.email} departed/inactive"
                elif m.person_id not in ext_of_person:
                    reason = f"HR manager {m.email} has no directory identity in final export"
                else:
                    new_mgr, rule = ext_of_person[m.person_id], f"active HR manager {m.email}"
            else:
                reason = f"HR manager reference {p.manager_email} {res.status} (external/unresolved)"
        if not new_mgr and not p.manager_email and not params.prm_fallback_when_no_hr_manager:
            exc("MANAGER_BLANK", f"{reason}; fallback disabled for people without HR manager", own, p.email)
        elif not new_mgr:
            if p.bu_supported:
                fb_ext = params.prm_fallback_external_id
                if (fb_person is not None and fb_person.person_id != p.person_id and fb_person.active_on(ref)
                        and ext_of_person.get(fb_person.person_id) == fb_ext and fb_ext in all_ext):
                    new_mgr, rule = fb_ext, f"PRM fallback ({reason})"
                    fallbacks.append({"external_id": own, "email": p.email, "reason": reason, "fallback": fb_ext})
                else:
                    why = "fallback is self" if (fb_person is not None and fb_person.person_id == p.person_id) else "fallback unavailable"
                    exc("MANAGER_BLANK", f"{reason}; {why}", own, p.email)
            else:
                exc("MANAGER_BLANK", f"{reason}; no PRM fallback for unsupported BU", own, p.email)
        if r.values["ManagerExternalId#"] != new_mgr:
            r.trace["ManagerExternalId#"] = {"rule": rule or "manager left blank"}
        r.values["ManagerExternalId#"] = new_mgr

    # graph validation: invalid references, self-links, cycles (clear earliest output-row edge)
    pos = {r.values["ExternalId"]: i for i, r in enumerate(final)}
    by_ext = {r.values["ExternalId"]: r for r in final}
    for r in final:
        m = r.values["ManagerExternalId#"]
        if m and (m not in all_ext or m == r.values["ExternalId"]):
            exc("MANAGER_REFERENCE_CLEARED", f"invalid manager reference '{m}'", r.values["ExternalId"], r.values["Mail"])
            r.values["ManagerExternalId#"] = ""
    while True:
        cycle = _find_cycle(final, by_ext)
        if not cycle:
            break
        victim = min(cycle, key=lambda e: pos[e])
        exc("MANAGER_CYCLE_CLEARED", f"cycle {' -> '.join(cycle)}; cleared edge of earliest output row", victim,
            by_ext[victim].values["Mail"], cycle=cycle)
        by_ext[victim].trace["ManagerExternalId#"] = {"rule": "cleared to break manager cycle"}
        by_ext[victim].values["ManagerExternalId#"] = ""

    # uniqueness checks (Login / Mail unique per specification matrix)
    for fld in ("Login", "Mail"):
        seen: dict[str, str] = {}
        for r in final:
            key = r.values[fld].lower()
            if key and key in seen:
                exc("DUPLICATE_" + fld.upper(), f"{fld} shared with {seen[key]}", r.values["ExternalId"], r.values["Mail"])
            elif key:
                seen[key] = r.values["ExternalId"]

    # ---- 5. change report ------------------------------------------------------------------
    report: list[dict[str, Any]] = []
    removed_idx = {x["index"]: x for x in removed}
    survivors = {r.prev_index: r for r in rows}
    modified_rows = 0
    field_counts: dict[str, int] = {}
    for i, prow in enumerate(prev):
        base = {h: prow[h] for h in headers}
        if i in removed_idx:
            report.append({"ExternalId": prow["ExternalId"], "Action": "Removed", "Field": "*",
                           "Before": json.dumps(base, ensure_ascii=False), "After": "",
                           "trace": {"reason": removed_idx[i]["reason"], "person_id": removed_idx[i]["person_id"]}})
            continue
        r = survivors[i]
        changed = False
        for h in headers:
            if base[h] != r.values[h]:
                changed = True
                field_counts[h] = field_counts.get(h, 0) + 1
                report.append({"ExternalId": prow["ExternalId"], "Action": "Modified", "Field": h,
                               "Before": base[h], "After": r.values[h],
                               "trace": _field_trace(pop, r, h, base[h], prev_table.file_name, prow["__row__"])})
        modified_rows += 1 if changed else 0
    for r in new_rows:
        report.append({"ExternalId": r.values["ExternalId"], "Action": "Added", "Field": "*", "Before": "",
                       "After": json.dumps({h: r.values[h] for h in headers}, ensure_ascii=False),
                       "trace": _field_trace(pop, r, "*", "", prev_table.file_name, None)})

    stats = {
        "reference_date": ref.isoformat(),
        "previous_rows": len(prev),
        "exported_rows": len(final),
        "existing_survivors": sum(1 for r in rows if r.origin == "existing"),
        "preserved_absent_from_hr": sum(1 for r in rows if r.origin == "preserved_absent"),
        "modified_rows": modified_rows,
        "unchanged_rows": len(rows) - modified_rows,
        "removed": len(removed),
        "added": len(new_rows),
        "quarantined": len(quarantined),
        "manager_fallbacks": len(fallbacks),
        "modified_fields": dict(sorted(field_counts.items())),
        "change_report_rows": len(report),
        "exceptions_by_code": _count_by(exceptions, "code"),
    }
    return IfcamResult(headers=headers, rows=final, change_report=report, exceptions=exceptions,
                       normalization=norm_stats, quarantined=quarantined, removed=removed,
                       manager_fallbacks=fallbacks, stats=stats)


def _find_cycle(final: list[DirectoryRow], by_ext: dict[str, DirectoryRow]) -> list[str] | None:
    for r in final:
        seen: list[str] = []
        cur = r.values["ExternalId"]
        while cur and cur not in seen:
            seen.append(cur)
            nxt = by_ext[cur].values["ManagerExternalId#"] if cur in by_ext else ""
            cur = nxt
        if cur and cur in seen:
            return seen[seen.index(cur):]
    return None


def _field_trace(pop: Population, r: DirectoryRow, fld: str, before: str, prev_file: str, prev_row: Any) -> dict[str, Any]:
    t: dict[str, Any] = {"previous_value": before, "previous_source": f"{prev_file} row {prev_row}" if prev_row else None}
    if r.person_id:
        p = pop.persons[r.person_id]
        t["hr_source"] = p.origin
        attrs = FIELD_HR_SOURCES.get(fld, []) if fld != "*" else []
        t["hr_values"] = {a: (p.attrs.get(a).isoformat() if hasattr(p.attrs.get(a), "isoformat") else p.attrs.get(a)) for a in attrs}
        mvs = sorted({p.attr_movements[a] for a in attrs if a in p.attr_movements})
        if fld == "*":
            mvs = list(p.movement_ids)
        t["movements"] = mvs
    rule = r.trace.get(fld) or r.trace.get("*")
    if rule:
        t["rule"] = rule.get("rule")
    return t


def _count_by(items: list[dict[str, Any]], key: str) -> dict[str, int]:
    out: dict[str, int] = {}
    for it in items:
        out[it.get(key, "")] = out.get(it.get(key, ""), 0) + 1
    return dict(sorted(out.items()))
