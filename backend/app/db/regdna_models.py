"""Regulatory DNA knowledge graph (PostgreSQL / SQLite relational model, no graph database).

Every mapping carries provenance (who or what produced it), a categorical confidence
(stated in source / inferred / unsupported - never a numeric score), a version and a
human review status. Only *validated* rows feed metrics, manager views and pathways.

Employee competency evidence is deliberately NOT a table: it is derived on demand from the
calculated World (course completions x validated resource-competency levels), so it can never
go stale against the official compliance data.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .models import Base, utcnow

REVIEW_STATES = ("draft", "validated", "rejected")
CONFIDENCE = ("stated", "inferred", "unsupported")
PROVENANCE = ("web", "document", "manual", "agent", "seed")


class _Reviewed:
    """Columns shared by every reviewable mapping."""
    review_status: Mapped[str] = mapped_column(String(12), default="draft", index=True)
    provenance: Mapped[str] = mapped_column(String(12), default="manual")
    confidence: Mapped[str] = mapped_column(String(12), default="inferred")
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    created_by: Mapped[str | None] = mapped_column(String(200))
    reviewed_by: Mapped[str | None] = mapped_column(String(200))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    review_comment: Mapped[str | None] = mapped_column(Text, nullable=True)


class Regulation(_Reviewed, Base):
    __tablename__ = "regulations"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    code: Mapped[str] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(String(400))
    authority: Mapped[str | None] = mapped_column(String(200))
    jurisdiction: Mapped[str | None] = mapped_column(String(120))
    effective_date: Mapped[str | None] = mapped_column(String(40))
    source_type: Mapped[str] = mapped_column(String(20), default="manual")   # web | document | manual
    source_ref: Mapped[str | None] = mapped_column(String(600))               # URL or document id
    source_title: Mapped[str | None] = mapped_column(String(400))
    reg_version: Mapped[str | None] = mapped_column(String(80))


class RegulatoryDocument(Base):
    __tablename__ = "regulatory_documents"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    filename: Mapped[str] = mapped_column(String(300))
    kind: Mapped[str] = mapped_column(String(10))            # pdf | docx | txt | json | csv | web
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    text: Mapped[str] = mapped_column(Text, default="")
    sections: Mapped[Any] = mapped_column(JSON, default=list)  # [{id, heading, start, end, page}]
    regulation_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    flags: Mapped[Any] = mapped_column(JSON, default=list)     # prompt-injection markers found in the text
    uploaded_by: Mapped[str | None] = mapped_column(String(200))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class RegulatoryObligation(_Reviewed, Base):
    __tablename__ = "regulatory_obligations"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    regulation_id: Mapped[str] = mapped_column(ForeignKey("regulations.id"), index=True)
    reference: Mapped[str | None] = mapped_column(String(200))        # article / section
    description: Mapped[str] = mapped_column(Text)
    applicability: Mapped[str | None] = mapped_column(Text)
    controls: Mapped[Any] = mapped_column(JSON, default=list)
    quote: Mapped[str | None] = mapped_column(Text)                    # exact source text
    source_type: Mapped[str] = mapped_column(String(20), default="manual")
    source_ref: Mapped[str | None] = mapped_column(String(600))        # URL or document id
    source_location: Mapped[str | None] = mapped_column(String(200))   # section id / page / char offset
    quote_verified: Mapped[bool] = mapped_column(default=False)


class ObligationRoleMapping(_Reviewed, Base):
    """Obligation is COVERED_BY a PIFOR code; organizational roles follow from the PIFOR target-group list."""
    __tablename__ = "obligation_role_mappings"
    __table_args__ = (UniqueConstraint("obligation_id", "pifor_code", name="uq_obl_pifor"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    obligation_id: Mapped[str] = mapped_column(ForeignKey("regulatory_obligations.id"), index=True)
    pifor_code: Mapped[str] = mapped_column(String(20))
    rationale: Mapped[str | None] = mapped_column(Text)


class Competency(_Reviewed, Base):
    __tablename__ = "competencies"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)


class RoleCompetencyRequirement(_Reviewed, Base):
    """Obligation REQUIRES_COMPETENCY at a level; every role the obligation applies to inherits it."""
    __tablename__ = "role_competency_requirements"
    __table_args__ = (UniqueConstraint("obligation_id", "competency_id", name="uq_obl_comp"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    obligation_id: Mapped[str] = mapped_column(ForeignKey("regulatory_obligations.id"), index=True)
    competency_id: Mapped[str] = mapped_column(ForeignKey("competencies.id"), index=True)
    required_level: Mapped[int] = mapped_column(Integer, default=1)
    rationale: Mapped[str | None] = mapped_column(Text)


class LearningResourceCompetency(_Reviewed, Base):
    """Catalogue course DEVELOPS_COMPETENCY up to a level."""
    __tablename__ = "learning_resource_competencies"
    __table_args__ = (UniqueConstraint("course_id", "competency_id", name="uq_course_comp"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[str] = mapped_column(String(40), index=True)
    competency_id: Mapped[str] = mapped_column(ForeignKey("competencies.id"), index=True)
    level: Mapped[int] = mapped_column(Integer, default=1)
    rationale: Mapped[str | None] = mapped_column(Text)


class RecommendedLearningPathway(Base):
    __tablename__ = "recommended_learning_pathways"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    title: Mapped[str] = mapped_column(String(300))
    objective: Mapped[str] = mapped_column(Text)
    regulation_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    competency_ids: Mapped[Any] = mapped_column(JSON, default=list)
    steps: Mapped[Any] = mapped_column(JSON, default=list)        # [{seq, kind, course_id?, title, why, hours}]
    coverage_gaps: Mapped[Any] = mapped_column(JSON, default=list)  # competencies with no course
    effort_hours: Mapped[float | None] = mapped_column(nullable=True)
    priority: Mapped[str] = mapped_column(String(12), default="Medium")
    scope: Mapped[Any] = mapped_column(JSON, default=dict)          # {bu?, role?}
    status: Mapped[str] = mapped_column(String(12), default="proposed")  # proposed | approved | published | rejected
    mode: Mapped[str] = mapped_column(String(20), default="deterministic")
    created_by: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    approved_by: Mapped[str | None] = mapped_column(String(200))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    published_path_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    manager_approvals: Mapped[Any] = mapped_column(JSON, default=list)  # [{manager, at, assigned}]


class RegulatoryVersion(Base):
    __tablename__ = "regulatory_versions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    number: Mapped[int] = mapped_column(Integer, unique=True)
    notes: Mapped[str | None] = mapped_column(Text)
    published_by: Mapped[str | None] = mapped_column(String(200))
    published_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class RegulatoryImpactAssessment(Base):
    """Snapshot of the validated mapping at publication, used for version comparison."""
    __tablename__ = "regulatory_impact_assessments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    version_id: Mapped[int] = mapped_column(ForeignKey("regulatory_versions.id"), index=True)
    payload: Mapped[Any] = mapped_column(JSON)


class CompetencyGapAssessment(Base):
    """Per-person gap states at publication: {competency_id: {person_id: state}}."""
    __tablename__ = "competency_gap_assessments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    version_id: Mapped[int] = mapped_column(ForeignKey("regulatory_versions.id"), index=True)
    payload: Mapped[Any] = mapped_column(JSON)


class RegulatoryMappingReview(Base):
    __tablename__ = "regulatory_mapping_reviews"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[str] = mapped_column(String(60))
    decision: Mapped[str] = mapped_column(String(20))   # validated | rejected | edited | flagged | reassessment
    comment: Mapped[str | None] = mapped_column(Text)
    actor_email: Mapped[str | None] = mapped_column(String(200))
    actor_role: Mapped[str | None] = mapped_column(String(20))
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
