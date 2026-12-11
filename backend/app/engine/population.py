"""Current HR population after effective movements (FD 3.3, 3.4, 3.5).

* The KLx360 workbook holds one selected record per person (pre-movement state).
* Employee_Movements.csv is applied once per MovementID when EffectiveDate <= reference date.
* Contract history never increases headcount; it only contributes email aliases
  through PersonReference.
* A person is active on the reference date only if Is Active is true, the entry date
  is absent or not later than the reference date, and the leave date is absent or
  later than the reference date.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from .identity import AMBIGUOUS, MATCHED, EmailIndex
from .params import EngineParams
from .util import SourceTable, clean, norm_email, parse_bool, to_date

HR_DATE_FIELDS = {"Entry Date", "Internalization Date", "Leave Date", "Date Of Birth"}
HR_BOOL_FIELDS = {"Is Active", "Is Invited"}
EMAIL_FIELDS = ("Email K Lx", "Email", "Client Email")


def norm_hr_value(field_name: str, value: Any) -> Any:
    if field_name in HR_DATE_FIELDS:
        return to_date(value)
    if field_name in HR_BOOL_FIELDS:
        return parse_bool(value)
    v = clean(value)
    return v or None


@dataclass
class Person:
    person_id: str
    origin: str
    hr_row: int | None
    attrs: dict[str, Any]
    movement_ids: list[str] = field(default_factory=list)
    directory_ids_from_movements: list[str] = field(default_factory=list)
    attr_movements: dict[str, str] = field(default_factory=dict)  # HR attribute -> MovementID that last set it
    # derived
    primary_bu: str | None = None
    secondary_bus: list[str] = field(default_factory=list)
    bu_supported: bool = False
    category: str | None = None

    # ---- convenience accessors -------------------------------------------------------
    def get(self, key: str) -> Any:
        return self.attrs.get(key)

    @property
    def email(self) -> str:
        for f in EMAIL_FIELDS:
            v = clean(self.attrs.get(f))
            if v:
                return v
        return ""

    @property
    def email_key(self) -> str:
        return norm_email(self.email)

    @property
    def full_name(self) -> str:
        return clean(self.attrs.get("Full Name")) or clean(self.attrs.get("Short Name"))

    @property
    def first_name(self) -> str:
        toks = self.full_name.split()
        return toks[0] if toks else ""

    @property
    def last_name(self) -> str:
        toks = self.full_name.split()
        return " ".join(toks[1:]) if len(toks) > 1 else ""

    @property
    def code(self) -> str:
        return clean(self.attrs.get("Internal KLx")) or clean(self.attrs.get("External KLx"))

    @property
    def role(self) -> str:
        return clean(self.attrs.get("Role"))

    @property
    def job_title(self) -> str:
        return clean(self.attrs.get("Job Title"))

    @property
    def manager_email(self) -> str:
        return norm_email(self.attrs.get("Manager Email"))

    @property
    def entry_date(self) -> date | None:
        return self.attrs.get("Entry Date")

    @property
    def internalization_date(self) -> date | None:
        return self.attrs.get("Internalization Date")

    @property
    def leave_date(self) -> date | None:
        return self.attrs.get("Leave Date")

    @property
    def date_of_birth(self) -> date | None:
        return self.attrs.get("Date Of Birth")

    @property
    def gender(self) -> str:
        return clean(self.attrs.get("Gender"))

    @property
    def is_active_flag(self) -> bool:
        return self.attrs.get("Is Active") is True

    @property
    def job_start(self) -> date | None:
        """Internalization date applies before entry date (FD 3.5)."""
        return self.internalization_date or self.entry_date

    def active_on(self, ref: date) -> bool:
        if not self.is_active_flag:
            return False
        if self.entry_date and self.entry_date > ref:
            return False
        if self.leave_date and self.leave_date <= ref:
            return False
        return True

    def summary(self) -> dict[str, Any]:
        return {
            "person_id": self.person_id,
            "name": self.full_name,
            "email": self.email,
            "category": self.category,
            "employee_type": clean(self.attrs.get("Employee Type")),
            "code": self.code,
            "primary_bu": self.primary_bu,
            "bu_supported": self.bu_supported,
            "role": self.role,
            "job_title": self.job_title,
            "team": clean(self.attrs.get("Team")),
            "manager_email": self.manager_email,
            "entry_date": self.entry_date.isoformat() if self.entry_date else None,
            "internalization_date": self.internalization_date.isoformat() if self.internalization_date else None,
            "leave_date": self.leave_date.isoformat() if self.leave_date else None,
        }


@dataclass
class Population:
    params: EngineParams
    persons: dict[str, Person]
    index: EmailIndex
    movement_log: list[dict[str, Any]]
    diagnostics: list[dict[str, Any]]
    structure: dict[str, str]
    reports_of: dict[str, list[str]] = field(default_factory=dict)  # manager person_id -> direct report ids (active)
    manager_of: dict[str, str] = field(default_factory=dict)  # person_id -> manager person_id (valid HR edge)

    @property
    def ref(self) -> date:
        return self.params.reference_date

    def is_active(self, person_id: str | None) -> bool:
        p = self.persons.get(person_id or "")
        return bool(p and p.active_on(self.ref))

    def active_persons(self) -> list[Person]:
        return [p for p in self.persons.values() if p.active_on(self.ref)]

    def resolve(self, email: str):
        return self.index.resolve(email)

    def person_by_email(self, email: str) -> Person | None:
        r = self.index.resolve(email)
        return self.persons.get(r.person_id) if r.ok else None

    def direct_reports(self, manager_id: str, active_only: bool = True) -> list[Person]:
        ids = self.reports_of.get(manager_id, [])
        out = [self.persons[i] for i in ids]
        if active_only:
            out = [p for p in out if p.active_on(self.ref)]
        return out


def _primary_bu(raw: str | None, aliases: dict[str, str]) -> tuple[str | None, list[str]]:
    if not raw:
        return None, []
    parts = [p.strip() for p in str(raw).split(",") if p.strip()]
    if not parts:
        return None, []
    canon = [aliases.get(p, p) for p in parts]
    return canon[0], canon[1:]


def _category(p: Person) -> str | None:
    et = clean(p.attrs.get("Employee Type")).lower()
    if et == "internal":
        return "KLx_Int"
    if et == "external":
        return "KLx_Ext"
    if clean(p.attrs.get("Internal KLx")):
        return "KLx_Int"
    if clean(p.attrs.get("External KLx")):
        return "KLx_Ext"
    return None


def derive(p: Person, params: EngineParams, structure: dict[str, str]) -> None:
    p.primary_bu, p.secondary_bus = _primary_bu(p.attrs.get("Business Unit"), params.bu_aliases)
    p.bu_supported = bool(p.primary_bu and p.primary_bu in structure)
    p.category = _category(p)


def load_structure(table: SourceTable) -> dict[str, str]:
    out: dict[str, str] = {}
    for r in table:
        bu = clean(r.get("BU KLx 360"))
        st = clean(r.get("Structure Name"))
        if bu and st:
            out[bu] = st
    return out


def build_population(hr: SourceTable, movements: SourceTable, history: SourceTable,
                     structure: dict[str, str], params: EngineParams) -> Population:
    index = EmailIndex()
    persons: dict[str, Person] = {}
    diagnostics: list[dict[str, Any]] = []
    movement_log: list[dict[str, Any]] = []

    # 1) current register: one selected record per person
    for row in hr:
        attrs = {k: norm_hr_value(k, v) for k, v in row.items() if k != "__row__"}
        pid = f"HR{row['__row__']:05d}"
        p = Person(person_id=pid, origin=f"{hr.file_name} row {row['__row__']}", hr_row=row["__row__"], attrs=attrs)
        persons[pid] = p
        for f in EMAIL_FIELDS:
            index.add(attrs.get(f) or "", pid, f"HR {f} (row {row['__row__']})")

    # 2) effective movements, once per MovementID, deterministic order
    mv_rows = sorted(movements.rows, key=lambda r: (to_date(r.get("EffectiveDate")) or date.max, clean(r.get("MovementID"))))
    seen: set[str] = set()
    for row in mv_rows:
        mid = clean(row.get("MovementID"))
        eff = to_date(row.get("EffectiveDate"))
        entry: dict[str, Any] = {"movement_id": mid, "scenario": clean(row.get("Scenario")),
                                 "effective_date": eff.isoformat() if eff else None,
                                 "source_row": row["__row__"], "source_file": movements.file_name,
                                 "external_id_before": clean(row.get("EmployeeExternalIDBefore")) or None,
                                 "email_before": clean(row.get("EmployeeEmailBefore")) or None}
        if not mid or mid in seen:
            entry.update(status="skipped", reason="missing or duplicate MovementID (idempotency key)")
            movement_log.append(entry)
            continue
        seen.add(mid)
        if eff is None or eff > params.reference_date:
            entry.update(status="scheduled", reason="EffectiveDate after reference date")
            movement_log.append(entry)
            continue
        try:
            before = json.loads(row.get("BeforeJSON") or "{}") or {}
            after = json.loads(row.get("AfterJSON") or "{}") or {}
        except json.JSONDecodeError as exc:
            entry.update(status="error", reason=f"invalid JSON: {exc}")
            movement_log.append(entry)
            continue
        email_before = clean(row.get("EmployeeEmailBefore"))
        if not email_before and not before:
            # New joiner
            new_attrs = {k: norm_hr_value(k, v) for k, v in after.items()}
            new_email = next((new_attrs.get(f) for f in EMAIL_FIELDS if new_attrs.get(f)), "")
            res = index.resolve(new_email or "")
            if res.status in (MATCHED, AMBIGUOUS):
                entry.update(status="error", reason=f"new joiner email already identifies {res.candidates}")
                movement_log.append(entry)
                continue
            pid = f"MV-{mid}"
            persons[pid] = Person(person_id=pid, origin=f"{movements.file_name} {mid}", hr_row=None,
                                  attrs=new_attrs, movement_ids=[mid],
                                  attr_movements={k: mid for k in new_attrs})
            for f in EMAIL_FIELDS:
                index.add(new_attrs.get(f) or "", pid, f"Movement {mid} {f}")
            entry.update(status="applied", person_id=pid, before={}, after=after, changes=sorted(after))
            movement_log.append(entry)
            continue
        res = index.resolve(email_before)
        if not res.ok:
            entry.update(status="error", reason=f"EmployeeEmailBefore {res.status}")
            diagnostics.append({"code": "MOVEMENT_UNRESOLVED", "movement_id": mid, "message": entry["reason"]})
            movement_log.append(entry)
            continue
        p = persons[res.person_id]
        mismatches = []
        for k, v in before.items():
            cur = p.attrs.get(k)
            exp = norm_hr_value(k, v)
            if cur != exp:
                mismatches.append({"field": k, "expected_before": v, "current": cur.isoformat() if isinstance(cur, date) else cur})
        changes = []
        for k, v in after.items():
            nv = norm_hr_value(k, v)
            if p.attrs.get(k) != nv:
                changes.append(k)
            p.attrs[k] = nv
            p.attr_movements[k] = mid
        p.movement_ids.append(mid)
        if entry["external_id_before"]:
            p.directory_ids_from_movements.append(entry["external_id_before"])
        for f in EMAIL_FIELDS:
            if after.get(f):
                index.add(after[f], p.person_id, f"Movement {mid} after {f}")
        index.add(email_before, p.person_id, f"Movement {mid} EmployeeEmailBefore")
        entry.update(status="applied", person_id=p.person_id, before=before, after=after, changes=changes,
                     before_mismatches=mismatches)
        if mismatches:
            diagnostics.append({"code": "MOVEMENT_BEFORE_MISMATCH", "movement_id": mid, "details": mismatches})
        movement_log.append(entry)

    # 3) historical aliases only through PersonReference
    for row in history:
        ref_email = clean(row.get("PersonReference"))
        res = index.resolve(ref_email)
        if not res.ok:
            diagnostics.append({"code": "HISTORY_PERSONREF_UNRESOLVED", "source_row": row["__row__"],
                                "message": f"PersonReference {res.status}"})
            continue
        for f in EMAIL_FIELDS:
            v = clean(row.get(f))
            if v:
                index.add(v, res.person_id, f"Contract history {f} (row {row['__row__']})")

    for p in persons.values():
        derive(p, params, structure)

    for email, ids in index.conflicts():
        diagnostics.append({"code": "IDENTITY_CONFLICT", "email": email, "candidates": ids,
                            "message": "address identifies more than one person; left unresolved"})

    pop = Population(params=params, persons=persons, index=index, movement_log=movement_log,
                     diagnostics=diagnostics, structure=structure)
    _build_hierarchy(pop)
    return pop


def _build_hierarchy(pop: Population) -> None:
    """Direct-report graph from the current HR Manager Email. External or unresolved
    manager references never grant access; self-links and cycles are reported and removed."""
    edges: dict[str, str] = {}
    for p in pop.persons.values():
        if not p.manager_email:
            continue
        r = pop.index.resolve(p.manager_email)
        if not r.ok:
            continue  # external/unresolved manager reference -> no RBAC edge
        if r.person_id == p.person_id:
            pop.diagnostics.append({"code": "HR_SELF_MANAGER", "person_id": p.person_id,
                                    "message": "manager reference to self removed"})
            continue
        edges[p.person_id] = r.person_id
    # cycle removal: walk each chain, drop the edge of the earliest person (source order) in a cycle
    order = {pid: i for i, pid in enumerate(pop.persons)}
    changed = True
    while changed:
        changed = False
        for start in list(edges):
            seen: list[str] = []
            cur = start
            while cur in edges and cur not in seen:
                seen.append(cur)
                cur = edges[cur]
            if cur in seen:
                cycle = seen[seen.index(cur):]
                victim = min(cycle, key=lambda x: order[x])
                pop.diagnostics.append({"code": "HR_MANAGER_CYCLE", "cycle": cycle, "removed_edge_from": victim})
                del edges[victim]
                changed = True
                break
    pop.manager_of = edges
    reports: dict[str, list[str]] = {}
    for child, mgr in edges.items():
        reports.setdefault(mgr, []).append(child)
    pop.reports_of = reports
