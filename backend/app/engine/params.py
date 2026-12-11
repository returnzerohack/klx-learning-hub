"""Editable business parameters (FD 2.5, 3.4, 3.9, 3.10).

Default values are *initialization fixtures*, not corporate policy. Training can
change them in the application; recalculation uses whatever is persisted.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import date
from typing import Any

from .util import to_date

DEFAULT_PIFOR_RULES: list[dict[str, Any]] = [
    {"priority": 10, "category": "KLx_Int", "bu": "Corporate Services", "role_regex": "head of|codir", "target_group": "CS - Risk (HeadOf)"},
    {"priority": 20, "category": "KLx_Int", "bu": "Corporate Services", "role_regex": "risk.*assistant", "target_group": "CS - Risk (Assistant)"},
    {"priority": 25, "category": "KLx_Int", "bu": "CACIB", "role_regex": "prm", "target_group": "PRM CACIB"},
    {"priority": 30, "category": "KLx_Int", "bu": "*", "role_regex": "head of|prm|sourcing|facilities|procurement", "target_group": "HeadOf+PRM+Sourcing+Facilities+Procurement"},
    {"priority": 40, "category": "KLx_Int", "bu": "Corporate Services", "role_regex": ".*", "target_group": "CS-All"},
    {"priority": 50, "category": "KLx_Int", "bu": "CACIB", "role_regex": ".*", "target_group": "Operational CACIB"},
    {"priority": 60, "category": "KLx_Int", "bu": "*", "role_regex": ".*", "target_group": "Operational (w/o CACIB)"},
    {"priority": 70, "category": "KLx_Ext", "bu": "CACIB", "role_regex": ".*", "target_group": "KLx-ext CACIB"},
    {"priority": 80, "category": "KLx_Ext", "bu": "*", "role_regex": ".*", "target_group": "KLx-ext (W/o CACIB)"},
]

DEFAULT_BU_ALIASES: dict[str, str] = {
    "AZQORE BPO": "AZQORE",
    "CAIWE Client Data": "CAIWM",
    "CAA - OneShot": "One Shot",
}


@dataclass
class EngineParams:
    reference_date: date = date(2026, 12, 10)
    interval_start: date = date(2026, 1, 1)
    interval_end: date | None = None  # None => reference date
    movement_effective_date: date = date(2026, 12, 2)
    short_course_max_hours: float = 20.0
    warning_window_short_days: int = 15
    warning_window_long_days: int = 30
    certification_warning_days: int = 60
    currency: str = "EUR"
    default_ifcam_language: str = "2"
    at_risk_counts_as_compliant: bool = True
    ifcam_domain: str = "462"
    new_external_id_prefix: str = "NEW-"
    default_profile: str = "Apprenant"
    import_name: str = "Generic"
    initial_deadline_days_default: int = 30
    prm_fallback_name: str = "Pedro Almeida Luar"
    prm_fallback_email: str = "pedro.almeida.luar.00030@example.invalid"
    prm_fallback_external_id: str = "I9000035"
    # FD 3.5 "otherwise use the PRM fallback": also applies when the person has no HR manager at all.
    prm_fallback_when_no_hr_manager: bool = True
    notify_risk_transitions: bool = True
    reminder_lead_days: int = 7
    bu_aliases: dict[str, str] = field(default_factory=lambda: dict(DEFAULT_BU_ALIASES))
    pifor_rules: list[dict[str, Any]] = field(default_factory=lambda: [dict(r) for r in DEFAULT_PIFOR_RULES])

    @property
    def effective_interval_end(self) -> date:
        return self.interval_end or self.reference_date

    def window_days_for(self, duration_hours: float | None) -> int:
        """Duration > 20h uses the long window; <= 20h or missing uses the short window."""
        if duration_hours is not None and duration_hours > self.short_course_max_hours:
            return self.warning_window_long_days
        return self.warning_window_short_days

    # --- (de)serialisation for persistence -------------------------------------------------
    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        for k, v in list(d.items()):
            if isinstance(v, date):
                d[k] = v.isoformat()
        return d

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "EngineParams":
        p = cls()
        if not data:
            return p
        for k, v in data.items():
            if not hasattr(p, k):
                continue
            current = getattr(p, k)
            if k in {"reference_date", "interval_start", "interval_end", "movement_effective_date"}:
                setattr(p, k, to_date(v) if v else (None if k == "interval_end" else current))
            elif isinstance(current, bool):
                setattr(p, k, bool(v))
            elif isinstance(current, int) and not isinstance(current, bool):
                setattr(p, k, int(v))
            elif isinstance(current, float):
                setattr(p, k, float(v))
            else:
                setattr(p, k, v)
        return p


# Parameters that Training can edit from the UI, with labels and types (FD 2.5).
EDITABLE_PARAMS: list[dict[str, str]] = [
    {"key": "reference_date", "label": "Reference date", "type": "date"},
    {"key": "interval_start", "label": "Reporting interval start", "type": "date"},
    {"key": "interval_end", "label": "Reporting interval end (blank = reference date)", "type": "date"},
    {"key": "short_course_max_hours", "label": "Short course maximum duration (hours)", "type": "number"},
    {"key": "warning_window_short_days", "label": "Warning window - short courses (days)", "type": "integer"},
    {"key": "warning_window_long_days", "label": "Warning window - long courses (days)", "type": "integer"},
    {"key": "certification_warning_days", "label": "Certification warning window (days)", "type": "integer"},
    {"key": "initial_deadline_days_default", "label": "Default initial PIFOR deadline (days)", "type": "integer"},
    {"key": "reminder_lead_days", "label": "Reminder lead time before deadline (days)", "type": "integer"},
    {"key": "notify_risk_transitions", "label": "Notify on At Risk / Non-Compliant transitions", "type": "boolean"},
    {"key": "default_ifcam_language", "label": "Default IFCAM language code", "type": "string"},
    {"key": "ifcam_domain", "label": "IFCAM domain", "type": "string"},
    {"key": "new_external_id_prefix", "label": "New ExternalId prefix", "type": "string"},
    {"key": "prm_fallback_external_id", "label": "PRM fallback ExternalId", "type": "string"},
    {"key": "prm_fallback_email", "label": "PRM fallback email", "type": "string"},
    {"key": "prm_fallback_when_no_hr_manager", "label": "Use PRM fallback when no HR manager exists", "type": "boolean"},
    {"key": "bu_aliases", "label": "BU aliases (source -> canonical)", "type": "json"},
    {"key": "pifor_rules", "label": "PIFOR applicability rules", "type": "json"},
]
