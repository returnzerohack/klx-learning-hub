"""Plain data inputs for the engine. The API loads them from the database; the
baseline CLI and the unit tests can build them straight from the supplied files."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any

from .activity import ActivityRecord, normalize
from .sources import PROVIDER_SOURCES, RawSources
from .util import clean, parse_bool, parse_float, to_date


@dataclass
class Course:
    course_id: str
    provider: str
    provider_content_id: str
    title: str
    description: str = ""
    category: str = ""
    duration_hours: float | None = None
    cost_eur: float = 0.0
    active: bool = True
    external_url: str = ""

    def to_public(self) -> dict[str, Any]:
        return dict(self.__dict__)


@dataclass
class Assignment:
    assignment_id: str
    email: str
    course_id: str
    type: str  # Mandatory | Recommendation | Voluntary | Approved Request
    assigned_date: date | None
    target_date: date | None
    status: str = "Active"  # Active | Accepted | Cancelled
    assigned_by: str | None = None
    source: str = "seed"


@dataclass
class Certification:
    cert_id: str
    email: str
    name: str
    issuer: str
    obtained: date | None
    expiry: date | None
    role_relevant: bool
    validation_state: str  # Pending | Validated | Rejected
    evidence_ref: str
    cost_eur: float = 0.0
    renews_cert_id: str | None = None
    validated_at: date | None = None
    created_at: date | None = None


@dataclass
class Request:
    request_id: str
    email: str
    course_id: str | None
    request_date: date | None
    cost_eur: float
    currency: str
    seed_state: str | None
    justification: str
    cost_centre: str | None = None
    item_type: str = "course"  # course | certification
    certification_id: str | None = None
    duration_hours: float | None = None


@dataclass
class Approval:
    approval_id: str
    request_id: str
    sequence: int
    role: str
    decision: str
    decision_date: date | None
    actor_email: str | None = None


@dataclass
class PlatformAccess:
    access_id: str
    email: str
    provider: str
    state: str
    renewal_date: date | None


@dataclass
class PathModule:
    path_id: str
    path_name: str
    module_id: str
    course_id: str
    mandatory: bool
    sequence: int


@dataclass
class PathAssignment:
    path_assignment_id: str
    email: str
    path_id: str
    assigned_date: date | None
    target_date: date | None


@dataclass
class PiforMapping:
    code: str
    course_id: str
    provider_content_id: str
    initial_deadline_days: int


@dataclass
class WorkflowState:
    catalogue: dict[str, Course] = field(default_factory=dict)
    assignments: list[Assignment] = field(default_factory=list)
    certifications: list[Certification] = field(default_factory=list)
    requests: list[Request] = field(default_factory=list)
    approvals: list[Approval] = field(default_factory=list)
    access: list[PlatformAccess] = field(default_factory=list)
    path_modules: list[PathModule] = field(default_factory=list)
    path_assignments: list[PathAssignment] = field(default_factory=list)
    pifor_mapping: dict[str, PiforMapping] = field(default_factory=dict)
    activities: list[ActivityRecord] = field(default_factory=list)
    paths: dict[str, str] = field(default_factory=dict)  # path_id -> name (a path may have zero modules)


# ----------------------------------------------------------------------------------------
# Builders from the supplied files (used for seeding and for pure-engine tests)
# ----------------------------------------------------------------------------------------

def catalogue_from(src: RawSources) -> dict[str, Course]:
    out: dict[str, Course] = {}
    for r in src["catalogue"]:
        cid = clean(r.get("CourseID"))
        out[cid] = Course(course_id=cid, provider=clean(r.get("Provider")),
                          provider_content_id=clean(r.get("ProviderContentID")), title=clean(r.get("Title")),
                          description=clean(r.get("Description")), category=clean(r.get("Category")),
                          duration_hours=parse_float(r.get("DurationHours")), cost_eur=parse_float(r.get("CostEUR")) or 0.0,
                          active=parse_bool(r.get("Active")) is not False, external_url=clean(r.get("ExternalURL")))
    return out


def assignments_from(src: RawSources) -> list[Assignment]:
    return [Assignment(assignment_id=clean(r["AssignmentID"]), email=clean(r["EmployeeEmail"]), course_id=clean(r["CourseID"]),
                       type=clean(r["Type"]), assigned_date=to_date(r.get("AssignedDate")), target_date=to_date(r.get("TargetDate")))
            for r in src["assignments"]]


def certifications_from(src: RawSources) -> list[Certification]:
    return [Certification(cert_id=clean(r["CertificationID"]), email=clean(r["EmployeeEmail"]), name=clean(r["Name"]),
                          issuer=clean(r["Issuer"]), obtained=to_date(r.get("ObtainedDate")),
                          expiry=to_date(r.get("ExpirationDate")), role_relevant=parse_bool(r.get("RoleRelevant")) is True,
                          validation_state=clean(r.get("ValidationState")) or "Pending",
                          evidence_ref=clean(r.get("EvidenceReference")), cost_eur=parse_float(r.get("CostEUR")) or 0.0)
            for r in src["certifications"]]


def requests_from(src: RawSources) -> list[Request]:
    return [Request(request_id=clean(r["RequestID"]), email=clean(r["EmployeeEmail"]), course_id=clean(r.get("CourseID")) or None,
                    request_date=to_date(r.get("RequestDate")), cost_eur=parse_float(r.get("CostEUR")) or 0.0,
                    currency=clean(r.get("Currency")) or "EUR", seed_state=clean(r.get("State")) or None,
                    justification=clean(r.get("Justification")))
            for r in src["requests"]]


def approvals_from(src: RawSources) -> list[Approval]:
    return [Approval(approval_id=clean(r["ApprovalID"]), request_id=clean(r["RequestID"]), sequence=int(clean(r["Sequence"]) or 0),
                     role=clean(r["Role"]), decision=clean(r["Decision"]), decision_date=to_date(r.get("DecisionDate")))
            for r in src["approvals"]]


def access_from(src: RawSources) -> list[PlatformAccess]:
    return [PlatformAccess(access_id=clean(r["AccessID"]), email=clean(r["EmployeeEmail"]), provider=clean(r["Provider"]),
                           state=clean(r["State"]), renewal_date=to_date(r.get("RenewalDate")))
            for r in src["platform_access"]]


def paths_from(src: RawSources) -> tuple[list[PathModule], list[PathAssignment]]:
    mods = [PathModule(path_id=clean(r["PathID"]), path_name=clean(r["PathName"]), module_id=clean(r["ModuleID"]),
                       course_id=clean(r["CourseID"]), mandatory=parse_bool(r.get("Mandatory")) is True,
                       sequence=int(clean(r.get("Sequence")) or 0)) for r in src["learning_paths"]]
    asg = [PathAssignment(path_assignment_id=clean(r["PathAssignmentID"]), email=clean(r["EmployeeEmail"]),
                          path_id=clean(r["PathID"]), assigned_date=to_date(r.get("AssignedDate")),
                          target_date=to_date(r.get("TargetDate"))) for r in src["path_assignments"]]
    return mods, asg


def mapping_from(src: RawSources, default_days: int = 30) -> dict[str, PiforMapping]:
    out: dict[str, PiforMapping] = {}
    for r in src["pifor_mapping"]:
        code = clean(r["PIFORCode"])
        days = clean(r.get("InitialDeadlineDays"))
        out[code] = PiforMapping(code=code, course_id=clean(r["CourseID"]),
                                 provider_content_id=clean(r.get("ProviderContentID")),
                                 initial_deadline_days=int(days) if days else default_days)
    return out


def activities_from(src: RawSources) -> list[ActivityRecord]:
    out: list[ActivityRecord] = []
    for key, provider in PROVIDER_SOURCES.items():
        t = src[key]
        for row in t:
            out.append(normalize(provider, row, t.file_name))
    return out


def workflow_from_files(src: RawSources, default_days: int = 30) -> WorkflowState:
    mods, pas = paths_from(src)
    return WorkflowState(catalogue=catalogue_from(src), assignments=assignments_from(src),
                         certifications=certifications_from(src), requests=requests_from(src),
                         approvals=approvals_from(src), access=access_from(src), path_modules=mods,
                         path_assignments=pas, pifor_mapping=mapping_from(src, default_days),
                         activities=activities_from(src), paths={m.path_id: m.path_name for m in mods})
