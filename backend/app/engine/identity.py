"""Cross-source identity resolution (FD 3.3).

Provider Email / IFCAM Email address is resolved against HR Email K Lx, Email and
Client Email after trimming and case-insensitive comparison. Historical aliases are
accepted only through Employee_Contract_History.PersonReference, and explicit
before/after email changes in Employee_Movements lead to the current identity.
Names alone and provider-specific IDs are never used as cross-source keys.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from .util import norm_email

MATCHED = "matched"
UNMATCHED = "unmatched"
AMBIGUOUS = "ambiguous"
BLANK = "blank"


@dataclass
class Resolution:
    person_id: str | None
    status: str
    candidates: list[str] = field(default_factory=list)
    via: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return self.status == MATCHED


class EmailIndex:
    def __init__(self) -> None:
        self._map: dict[str, set[str]] = defaultdict(set)
        self._via: dict[tuple[str, str], list[str]] = defaultdict(list)

    def add(self, email: str, person_id: str, source: str) -> None:
        e = norm_email(email)
        if not e:
            return
        self._map[e].add(person_id)
        if source not in self._via[(e, person_id)]:
            self._via[(e, person_id)].append(source)

    def resolve(self, email: str) -> Resolution:
        e = norm_email(email)
        if not e:
            return Resolution(None, BLANK)
        ids = sorted(self._map.get(e, set()))
        if not ids:
            return Resolution(None, UNMATCHED)
        if len(ids) > 1:
            return Resolution(None, AMBIGUOUS, ids)
        return Resolution(ids[0], MATCHED, ids, list(self._via[(e, ids[0])]))

    def emails_of(self, person_id: str) -> list[str]:
        return sorted(e for e, ids in self._map.items() if person_id in ids)

    def conflicts(self) -> list[tuple[str, list[str]]]:
        return [(e, sorted(ids)) for e, ids in self._map.items() if len(ids) > 1]
