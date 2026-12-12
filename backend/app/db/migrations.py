"""Small additive migration runner (the project has no Alembic).

`create_all()` creates the original tables as before; numbered steps below then apply once
each, in order, and the applied schema version is recorded in system_state. Steps may only
ADD tables or columns: they never drop, rename or rewrite existing data.
"""
from __future__ import annotations

import logging
from typing import Callable

from sqlalchemy import select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from .models import Base, SystemState

log = logging.getLogger("klx.migrations")
KEY = "schema_version"


def _regdna_tables(engine: Engine) -> None:
    from . import regdna_models as m

    tables = [m.Regulation, m.RegulatoryDocument, m.RegulatoryObligation, m.ObligationRoleMapping, m.Competency,
              m.RoleCompetencyRequirement, m.LearningResourceCompetency, m.RecommendedLearningPathway,
              m.RegulatoryVersion, m.RegulatoryImpactAssessment, m.CompetencyGapAssessment, m.RegulatoryMappingReview]
    Base.metadata.create_all(engine, tables=[t.__table__ for t in tables])  # checkfirst: idempotent


MIGRATIONS: list[tuple[int, str, Callable[[Engine], None]]] = [
    (1, "Regulatory DNA knowledge graph tables", _regdna_tables),
]

# Tables owned by migrations: the base create_all() leaves them to the steps above.
MIGRATED_TABLES = {"regulations", "regulatory_documents", "regulatory_obligations", "obligation_role_mappings",
                   "competencies", "role_competency_requirements", "learning_resource_competencies",
                   "recommended_learning_pathways", "regulatory_versions", "regulatory_impact_assessments",
                   "competency_gap_assessments", "regulatory_mapping_reviews"}


def current_version(engine: Engine) -> int:
    with Session(engine) as s:
        row = s.scalar(select(SystemState).where(SystemState.key == KEY))
        return int(row.value) if row and row.value is not None else 0


def run_migrations(engine: Engine) -> int:
    done = current_version(engine)
    for number, label, step in MIGRATIONS:
        if number <= done:
            continue
        log.info("applying migration %s: %s", number, label)
        step(engine)
        with Session(engine) as s:
            row = s.get(SystemState, KEY)
            if row:
                row.value = number
            else:
                s.add(SystemState(key=KEY, value=number))
            s.commit()
        done = number
    return done
