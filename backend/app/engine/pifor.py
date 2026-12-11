"""PIFOR applicability (FD 3.9): rules evaluated by ascending Priority; the first rule
matching Category, primary BU (exact or '*') and the case-insensitive RoleRegex wins.
The named TargetGroup's pipe-separated codes come from IFCAM_PIFOR_Training_List_2026.xlsx;
codes are trimmed, deduplicated and sorted."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from .util import SourceTable, clean


def normalize_tokens(value: str | None) -> str:
    toks = sorted({t.strip() for t in (value or "").split("|") if t.strip()})
    return "|".join(toks)


@dataclass
class PiforResult:
    codes: list[str]
    target_group: str | None
    rule_priority: int | None
    diagnostic: str | None = None

    @property
    def value(self) -> str:
        return "|".join(self.codes)


@dataclass
class PiforEngine:
    groups: dict[str, list[str]]           # lower(target group) -> codes (normalized)
    group_names: dict[str, str]            # lower -> display
    rules: list[dict[str, Any]] = field(default_factory=list)

    @classmethod
    def from_sources(cls, table: SourceTable, rules: list[dict[str, Any]]) -> "PiforEngine":
        groups: dict[str, list[str]] = {}
        names: dict[str, str] = {}
        tg_col = next((h for h in table.headers if "groups target" in h.lower()), "Trainings groups target")
        codes_col = next((h for h in table.headers if "pifor training list" in h.lower()), None)
        for r in table:
            name = clean(r.get(tg_col))
            if not name:
                continue
            raw = clean(r.get(codes_col)) if codes_col else ""
            groups[name.lower()] = normalize_tokens(raw).split("|") if raw else []
            names[name.lower()] = name
        return cls(groups=groups, group_names=names, rules=sorted(rules, key=lambda x: int(x["priority"])))

    def compute(self, category: str | None, primary_bu: str | None, role: str | None) -> PiforResult:
        if not category:
            return PiforResult([], None, None, "missing category")
        role_text = role or ""
        for rule in self.rules:
            if rule["category"] != category:
                continue
            if rule["bu"] != "*" and rule["bu"] != (primary_bu or None):
                continue
            if not re.search(rule["role_regex"], role_text, flags=re.IGNORECASE):
                continue
            tg = rule["target_group"]
            codes = self.groups.get(tg.strip().lower())
            if codes is None:
                return PiforResult([], tg, int(rule["priority"]), f"target group '{tg}' not found in PIFOR workbook")
            return PiforResult(list(codes), self.group_names.get(tg.strip().lower(), tg), int(rule["priority"]))
        return PiforResult([], None, None, "no PIFOR rule matched")
