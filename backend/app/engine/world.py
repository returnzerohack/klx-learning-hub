"""A World is the immutable, fully calculated state for one (data, workflow, parameters)
combination. Dashboards, exports, the AI assistant and the IFCAM export all read from the
same World, which is what keeps every surface consistent (FD 2.7, 2.12, 2.13)."""
from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field
from datetime import date
from functools import cached_property
from pathlib import Path
from typing import Any

from .access import platform_overview
from .activity import ActivityRecord
from .compliance import ComplianceResult, build_evidence, compute_compliance
from .ifcam import CANONICAL_HEADERS, IfcamResult, reconcile
from .inputs import WorkflowState, workflow_from_files
from .kpis import compute_kpis, derive_request_states
from .params import EngineParams
from .paths import path_progress
from .pifor import PiforEngine
from .population import Population, build_population, load_structure
from .sources import MissingSourceError, RawSources, read_spec_headers


@dataclass
class World:
    params: EngineParams
    sources: RawSources
    pop: Population
    pifor: PiforEngine
    wf: WorkflowState
    compliance: ComplianceResult
    headers: list[str]
    activity_diagnostics: list[dict[str, Any]] = field(default_factory=list)

    @property
    def ref(self) -> date:
        return self.params.reference_date

    @cached_property
    def ifcam(self) -> IfcamResult:
        return reconcile(self.pop, self.sources["previous_directory"], self.pifor, self.params, self.headers)

    @cached_property
    def request_states(self) -> dict[str, dict[str, Any]]:
        return derive_request_states(self.wf.requests, self.wf.approvals)

    @cached_property
    def evidence(self):
        return build_evidence(self.wf.activities, self.ref)

    def kpis(self, person_ids: set[str] | None = None, start: date | None = None, end: date | None = None) -> dict[str, Any]:
        return compute_kpis(self.pop, self.wf, self.compliance, start or self.params.interval_start,
                            end or self.params.effective_interval_end, person_ids, self.request_states)

    def paths(self, person_ids: set[str] | None = None) -> list[dict[str, Any]]:
        return path_progress(self.pop, self.wf.path_modules, self.wf.path_assignments, self.evidence, person_ids,
                             self.wf.paths)

    def platform(self, person_ids: set[str]) -> dict[str, list[dict[str, Any]]]:
        return platform_overview(self.pop, self.wf.activities, self.wf.access, person_ids)

    def activities_of(self, pid: str) -> list[ActivityRecord]:
        return [a for a in self.wf.activities if a.person_id == pid]


def resolve_activities(pop: Population, wf: WorkflowState) -> tuple[list[ActivityRecord], list[dict[str, Any]]]:
    """Identity + course resolution. Unmatched or ambiguous rows are kept with diagnostics
    and excluded from current employee KPIs (FD 3.3)."""
    cat_index = {(c.provider, c.provider_content_id): c.course_id for c in wf.catalogue.values()}
    out: list[ActivityRecord] = []
    diags: list[dict[str, Any]] = []
    for a in wf.activities:
        b = dataclasses.replace(a)
        r = pop.resolve(b.email_raw)
        b.identity_status = r.status
        b.person_id = r.person_id if r.ok else None
        if not r.ok:
            diags.append({"code": f"IDENTITY_{r.status.upper()}", "provider": b.provider, "source_file": b.source_file,
                          "source_row": b.source_row, "email": b.email_raw,
                          "message": "kept in provider history and diagnostics; excluded from current employee KPIs"})
        if b.provider == "Supplementary" and b.course_id:
            if b.course_id not in wf.catalogue:
                diags.append({"code": "COURSE_UNKNOWN", "provider": b.provider, "source_row": b.source_row, "course_id": b.course_id})
        else:
            b.course_id = cat_index.get((b.content_provider, b.content_id))
            if b.course_id is None:
                diags.append({"code": "COURSE_UNMATCHED", "provider": b.provider, "source_file": b.source_file,
                              "source_row": b.source_row, "content_id": b.content_id})
        for d in b.diagnostics:
            diags.append({**d, "provider": b.provider})
        out.append(b)
    return out, diags


def build_world(sources: RawSources, wf: WorkflowState, params: EngineParams) -> World:
    structure = load_structure(sources["structure"])
    pop = build_population(sources["hr"], sources["movements"], sources["contract_history"], structure, params)
    pifor = PiforEngine.from_sources(sources["pifor_list"], params.pifor_rules)
    acts, diags = resolve_activities(pop, wf)
    wf2 = dataclasses.replace(wf, activities=acts)
    comp = compute_compliance(pop, wf2, pifor, params)
    try:
        headers = read_spec_headers(sources.data_dir)
    except MissingSourceError:
        headers = list(CANONICAL_HEADERS)
    return World(params=params, sources=sources, pop=pop, pifor=pifor, wf=wf2, compliance=comp,
                 headers=headers, activity_diagnostics=diags)


def world_from_files(data_dir: Path, params: EngineParams | None = None) -> World:
    params = params or EngineParams()
    src = RawSources(Path(data_dir))
    return build_world(src, workflow_from_files(src, params.initial_deadline_days_default), params)
