"""Normalization of heterogeneous learning activity (FD 2.2, 3.6, 3.7).

* IFCAM: completion requires first-completion evidence (Date de la première complétude,
  falling back to 1ère complétude). Success or a bare 100 % progress is not evidence.
  Hours = Temps passé (min) / 60. End of registration acts as the registration deadline.
* LinkedIn: completion = Completed At timestamp or 100 %. Viewed hours hh:mm:ss -> hours.
  PST/PDT labelled timestamps are kept as wall-clock values.
* Pluralsight: CompletionPercentage is a 0-1 fraction -> x100. Raw 1 = complete, 0.5 = 50 %.
  Out-of-range values are rejected with a diagnostic. TotalHours = observed hours;
  ContentDuration is an estimate and never activity hours.
* Supplementary: explicit CompletionDate or progress 100; optional RequestID link.
Missing hours stay missing (None), never a measured zero.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any

from .util import clean, parse_dmy, parse_float, parse_hms_hours, parse_linkedin_ts, to_date

PROVIDERS = ("IFCAM", "LinkedIn", "Pluralsight", "Supplementary")

IFCAM_FIRST_COMPLETION = "Date de la première complétude"
IFCAM_FIRST_COMPLETION_FALLBACK = "1ère complétude"
IFCAM_SPENT = "Temps passé (min)"
IFCAM_ESTIMATED = "Durée estimée (en minutes)"
IFCAM_LAST_ACCESS = "Dernier accès"
LI_HOURS = "Hours Viewed (LinkedIn Learning and Organization Content Only)"
LI_STARTED = "Started (PST/PDT)"
LI_LAST = "Last Viewed During Time Range (PST/PDT)"
LI_COMPLETED = "Completed At (PST/PDT)"


@dataclass
class ActivityRecord:
    provider: str                 # source file provider
    source_file: str
    source_row: int
    email_raw: str
    content_provider: str         # provider owning the content identity
    content_id: str               # provider content identity (IFCAM grouping code, LinkedIn Content ID, ...)
    title: str = ""
    raw_code: str = ""
    progress: float | None = None  # normalized 0-100
    completed: bool = False
    completion_date: date | None = None
    activity_date: date | None = None
    start_date: date | None = None
    target_date: date | None = None
    hours: float | None = None
    estimated_hours: float | None = None
    request_id: str | None = None
    timestamps: dict[str, str] = field(default_factory=dict)
    diagnostics: list[dict[str, Any]] = field(default_factory=list)
    # resolved later
    person_id: str | None = None
    identity_status: str = "unresolved"
    course_id: str | None = None
    import_id: int | None = None

    @property
    def course_key(self) -> tuple[str, str]:
        return (self.content_provider, self.content_id)

    def training_status(self, ref: date) -> str:
        """Exclusive TrainingStatus (FD 3.6) applied to an activity record."""
        if self.completed and self.completion_date and self.completion_date <= ref:
            return "Completed"
        if self.target_date and self.target_date < ref:
            return "Not Completed"
        if (self.progress or 0) > 0:
            return "In Progress"
        return "Not Started"

    def to_public(self) -> dict[str, Any]:
        return {
            "provider": self.provider, "source_file": self.source_file, "source_row": self.source_row,
            "content_provider": self.content_provider, "content_id": self.content_id, "course_id": self.course_id,
            "title": self.title, "progress": self.progress, "completed": self.completed,
            "completion_date": self.completion_date.isoformat() if self.completion_date else None,
            "activity_date": self.activity_date.isoformat() if self.activity_date else None,
            "target_date": self.target_date.isoformat() if self.target_date else None,
            "hours": self.hours, "hours_missing": self.hours is None, "request_id": self.request_id,
            "timestamps": self.timestamps, "identity_status": self.identity_status,
        }


def _diag(rec: ActivityRecord, code: str, message: str) -> None:
    rec.diagnostics.append({"code": code, "message": message, "source_file": rec.source_file, "source_row": rec.source_row})


def normalize_ifcam(row: dict[str, Any], file_name: str) -> ActivityRecord:
    rec = ActivityRecord(provider="IFCAM", source_file=file_name, source_row=int(row["__row__"]),
                         email_raw=clean(row.get("Email address")) or clean(row.get("ID")),
                         content_provider="IFCAM", content_id=clean(row.get("Grouping code")) or clean(row.get("Code")),
                         title=clean(row.get("Formation")), raw_code=clean(row.get("Code")))
    first = parse_dmy(row.get(IFCAM_FIRST_COMPLETION)) or parse_dmy(row.get(IFCAM_FIRST_COMPLETION_FALLBACK))
    if clean(row.get(IFCAM_FIRST_COMPLETION)) and parse_dmy(row.get(IFCAM_FIRST_COMPLETION)) is None:
        _diag(rec, "IFCAM_BAD_DATE", f"unparseable first completion '{row.get(IFCAM_FIRST_COMPLETION)}'")
    rec.completed = first is not None
    rec.completion_date = first
    prog = parse_float(row.get("Progression %"))
    if prog is not None and not (0 <= prog <= 100):
        _diag(rec, "PROGRESS_OUT_OF_RANGE", f"Progression % {prog} rejected")
        prog = None
    rec.progress = prog
    if (clean(row.get("Success")).lower() == "yes" or prog == 100) and not rec.completed:
        _diag(rec, "IFCAM_NO_FIRST_COMPLETION", "Success/100 % without first-completion evidence: not counted as completed")
    spent = parse_float(row.get(IFCAM_SPENT))
    rec.hours = spent / 60 if spent is not None else None
    est = parse_float(row.get(IFCAM_ESTIMATED))
    rec.estimated_hours = est / 60 if est is not None else None
    rec.start_date = parse_dmy(row.get("Start of registration"))
    rec.target_date = parse_dmy(row.get("End of registration"))
    last = parse_dmy(row.get(IFCAM_LAST_ACCESS))
    rec.activity_date = last or first or rec.start_date
    rec.timestamps = {"first_completion": clean(row.get(IFCAM_FIRST_COMPLETION)),
                      "last_access": clean(row.get(IFCAM_LAST_ACCESS))}
    if rec.activity_date is None:
        _diag(rec, "NO_ACTIVITY_DATE", "no last access, completion or registration start date")
    return rec


def normalize_linkedin(row: dict[str, Any], file_name: str) -> ActivityRecord:
    rec = ActivityRecord(provider="LinkedIn", source_file=file_name, source_row=int(row["__row__"]),
                         email_raw=clean(row.get("Email")), content_provider="LinkedIn",
                         content_id=clean(row.get("Content ID")), title=clean(row.get("Content Name")))
    pct = clean(row.get("Percent Completed")).rstrip("%").strip()
    prog = parse_float(pct)
    if prog is not None and not (0 <= prog <= 100):
        _diag(rec, "PROGRESS_OUT_OF_RANGE", f"Percent Completed {prog} rejected")
        prog = None
    rec.progress = prog
    started = parse_linkedin_ts(row.get(LI_STARTED))
    last = parse_linkedin_ts(row.get(LI_LAST))
    done = parse_linkedin_ts(row.get(LI_COMPLETED))
    rec.completed = done is not None or prog == 100
    rec.completion_date = (done or (last if prog == 100 else None))
    rec.completion_date = rec.completion_date.date() if rec.completion_date else None
    rec.start_date = started.date() if started else None
    rec.activity_date = (last or done or started).date() if (last or done or started) else None
    rec.hours = parse_hms_hours(row.get(LI_HOURS))
    rec.timestamps = {"started": clean(row.get(LI_STARTED)), "last_viewed": clean(row.get(LI_LAST)),
                      "completed_at": clean(row.get(LI_COMPLETED)), "tz_label": "PST/PDT"}
    if rec.activity_date is None:
        _diag(rec, "NO_ACTIVITY_DATE", "no last viewed, completion or start timestamp")
    return rec


def normalize_pluralsight(row: dict[str, Any], file_name: str) -> ActivityRecord:
    rec = ActivityRecord(provider="Pluralsight", source_file=file_name, source_row=int(row["__row__"]),
                         email_raw=clean(row.get("Email")), content_provider="Pluralsight",
                         content_id=clean(row.get("ContentId")), title=clean(row.get("ContentName")))
    raw = parse_float(row.get("CompletionPercentage"))
    if raw is None:
        _diag(rec, "PROGRESS_MISSING", "CompletionPercentage missing")
    elif raw < 0 or raw > 1:
        _diag(rec, "PROGRESS_OUT_OF_RANGE", f"CompletionPercentage {raw} outside the supplied 0-1 scale; rejected")
        raw = None
    rec.progress = raw * 100 if raw is not None else None
    rec.completed = raw is not None and abs(raw - 1.0) < 1e-12
    lvd = to_date(row.get("LastViewDate"))
    rec.completion_date = lvd if rec.completed else None
    rec.activity_date = lvd
    rec.start_date = to_date(row.get("StartDate"))
    rec.hours = parse_float(row.get("TotalHours"))
    rec.estimated_hours = parse_float(row.get("ContentDuration"))
    rec.timestamps = {"period": f"{clean(row.get('Year'))}-{clean(row.get('Month')).zfill(2)}",
                      "last_view_date": clean(row.get("LastViewDate"))}
    if rec.activity_date is None:
        _diag(rec, "NO_ACTIVITY_DATE", "no LastViewDate")
    return rec


def normalize_supplementary(row: dict[str, Any], file_name: str) -> ActivityRecord:
    rec = ActivityRecord(provider="Supplementary", source_file=file_name, source_row=int(row["__row__"]),
                         email_raw=clean(row.get("EmployeeEmail")),
                         content_provider=clean(row.get("Provider")) or "Supplementary",
                         content_id=clean(row.get("ProviderContentID")) or clean(row.get("CourseID")))
    rec.course_id = clean(row.get("CourseID")) or None
    prog = parse_float(row.get("ProgressPercent"))
    if prog is not None and not (0 <= prog <= 100):
        _diag(rec, "PROGRESS_OUT_OF_RANGE", f"ProgressPercent {prog} rejected")
        prog = None
    rec.progress = prog
    comp = to_date(row.get("CompletionDate"))
    act = to_date(row.get("ActivityDate"))
    rec.completed = comp is not None or prog == 100
    rec.completion_date = comp or (act if prog == 100 else None)
    rec.activity_date = act
    rec.hours = parse_float(row.get("Hours"))
    rec.request_id = clean(row.get("RequestID")) or None
    rec.timestamps = {"activity_date": clean(row.get("ActivityDate")), "completion_date": clean(row.get("CompletionDate"))}
    if rec.activity_date is None:
        _diag(rec, "NO_ACTIVITY_DATE", "no ActivityDate")
    return rec


NORMALIZERS = {
    "IFCAM": normalize_ifcam,
    "LinkedIn": normalize_linkedin,
    "Pluralsight": normalize_pluralsight,
    "Supplementary": normalize_supplementary,
}


def normalize(provider: str, row: dict[str, Any], file_name: str) -> ActivityRecord:
    return NORMALIZERS[provider](row, file_name)
