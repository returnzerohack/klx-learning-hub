"""Persistence model. SQLite by default (zero setup, file snapshots); PostgreSQL in Docker."""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    type_annotation_map = {dict[str, Any]: JSON, list[Any]: JSON}


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_by: Mapped[str | None] = mapped_column(String(200))


class SystemState(Base):
    __tablename__ = "system_state"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON)


class ImportBatch(Base):
    __tablename__ = "import_batches"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider: Mapped[str] = mapped_column(String(40))
    file_name: Mapped[str] = mapped_column(String(300))
    file_sha256: Mapped[str] = mapped_column(String(64))
    actor_email: Mapped[str | None] = mapped_column(String(200))
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    rows_read: Mapped[int] = mapped_column(Integer, default=0)
    rows_inserted: Mapped[int] = mapped_column(Integer, default=0)
    rows_duplicate: Mapped[int] = mapped_column(Integer, default=0)
    rows_error: Mapped[int] = mapped_column(Integer, default=0)
    headers: Mapped[Any] = mapped_column(JSON, default=list)


class LearningActivityRow(Base):
    __tablename__ = "learning_activity"
    __table_args__ = (UniqueConstraint("natural_key", name="uq_activity_natural_key"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider: Mapped[str] = mapped_column(String(40), index=True)
    natural_key: Mapped[str] = mapped_column(String(120))
    batch_id: Mapped[int] = mapped_column(ForeignKey("import_batches.id"))
    source_file: Mapped[str] = mapped_column(String(300))
    source_row: Mapped[int] = mapped_column(Integer)
    raw: Mapped[Any] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ImportDiagnostic(Base):
    __tablename__ = "import_diagnostics"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("import_batches.id"), nullable=True)
    provider: Mapped[str | None] = mapped_column(String(40))
    source_file: Mapped[str | None] = mapped_column(String(300))
    source_row: Mapped[int | None] = mapped_column(Integer)
    severity: Mapped[str] = mapped_column(String(20), default="warning")
    code: Mapped[str] = mapped_column(String(80))
    message: Mapped[str] = mapped_column(Text, default="")


class CatalogueCourse(Base):
    __tablename__ = "catalogue"
    course_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    provider: Mapped[str] = mapped_column(String(60))
    provider_content_id: Mapped[str] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(500))
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(100), default="")
    duration_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost_eur: Mapped[float] = mapped_column(Float, default=0.0)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    external_url: Mapped[str] = mapped_column(String(500), default="")
    url_provenance: Mapped[str] = mapped_column(String(300), default="")
    source: Mapped[str] = mapped_column(String(20), default="seed")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_by: Mapped[str | None] = mapped_column(String(200))


class AssignmentRow(Base):
    __tablename__ = "assignments"
    assignment_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    email: Mapped[str] = mapped_column(String(200), index=True)
    course_id: Mapped[str] = mapped_column(String(40))
    type: Mapped[str] = mapped_column(String(30))
    assigned_date: Mapped[date | None] = mapped_column(Date)
    target_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), default="Active")
    assigned_by: Mapped[str | None] = mapped_column(String(200))
    assigned_by_role: Mapped[str | None] = mapped_column(String(20))
    batch_ref: Mapped[str | None] = mapped_column(String(60))
    request_id: Mapped[str | None] = mapped_column(String(40))
    source: Mapped[str] = mapped_column(String(20), default="seed")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class RequestRow(Base):
    __tablename__ = "training_requests"
    request_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    email: Mapped[str] = mapped_column(String(200), index=True)
    course_id: Mapped[str | None] = mapped_column(String(40))
    item_type: Mapped[str] = mapped_column(String(20), default="course")
    certification_id: Mapped[str | None] = mapped_column(String(40))
    title: Mapped[str | None] = mapped_column(String(500))
    request_date: Mapped[date | None] = mapped_column(Date)
    cost_eur: Mapped[float] = mapped_column(Float, default=0.0)
    currency: Mapped[str] = mapped_column(String(8), default="EUR")
    duration_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    justification: Mapped[str] = mapped_column(Text, default="")
    cost_centre: Mapped[str | None] = mapped_column(String(100))
    seed_state: Mapped[str | None] = mapped_column(String(20))
    source: Mapped[str] = mapped_column(String(20), default="seed")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ApprovalRow(Base):
    __tablename__ = "approvals"
    approval_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    request_id: Mapped[str] = mapped_column(String(40), index=True)
    sequence: Mapped[int] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(String(20))
    decision: Mapped[str] = mapped_column(String(20))
    decision_date: Mapped[date | None] = mapped_column(Date)
    actor_email: Mapped[str | None] = mapped_column(String(200))
    comment: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(20), default="seed")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ApproverIdentity(Base):
    __tablename__ = "approver_identities"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    role: Mapped[str] = mapped_column(String(20))
    email: Mapped[str] = mapped_column(String(200))


class CertificationRow(Base):
    __tablename__ = "certifications"
    cert_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    email: Mapped[str] = mapped_column(String(200), index=True)
    name: Mapped[str] = mapped_column(String(300))
    issuer: Mapped[str] = mapped_column(String(300))
    obtained: Mapped[date | None] = mapped_column(Date)
    expiry: Mapped[date | None] = mapped_column(Date)
    role_relevant: Mapped[bool] = mapped_column(Boolean, default=False)
    validation_state: Mapped[str] = mapped_column(String(20), default="Pending")
    evidence_ref: Mapped[str] = mapped_column(String(500))
    cost_eur: Mapped[float] = mapped_column(Float, default=0.0)
    renews_cert_id: Mapped[str | None] = mapped_column(String(40))
    validated_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    validated_by: Mapped[str | None] = mapped_column(String(200))
    request_id: Mapped[str | None] = mapped_column(String(40))
    source: Mapped[str] = mapped_column(String(20), default="seed")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PlatformAccessRow(Base):
    __tablename__ = "platform_access"
    access_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    email: Mapped[str] = mapped_column(String(200), index=True)
    provider: Mapped[str] = mapped_column(String(40))
    state: Mapped[str] = mapped_column(String(20))
    renewal_date: Mapped[date | None] = mapped_column(Date)


class LearningPathRow(Base):
    __tablename__ = "learning_paths"
    path_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    source: Mapped[str] = mapped_column(String(20), default="seed")


class PathModuleRow(Base):
    __tablename__ = "learning_path_modules"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    path_id: Mapped[str] = mapped_column(String(40))
    path_name: Mapped[str] = mapped_column(String(300))
    module_id: Mapped[str] = mapped_column(String(40))
    course_id: Mapped[str] = mapped_column(String(40))
    mandatory: Mapped[bool] = mapped_column(Boolean, default=True)
    sequence: Mapped[int] = mapped_column(Integer, default=0)


class PathAssignmentRow(Base):
    __tablename__ = "learning_path_assignments"
    path_assignment_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    email: Mapped[str] = mapped_column(String(200))
    path_id: Mapped[str] = mapped_column(String(40))
    assigned_date: Mapped[date | None] = mapped_column(Date)
    target_date: Mapped[date | None] = mapped_column(Date)


class PiforMappingRow(Base):
    __tablename__ = "pifor_mapping"
    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    course_id: Mapped[str] = mapped_column(String(40))
    provider_content_id: Mapped[str] = mapped_column(String(60))
    initial_deadline_days: Mapped[int] = mapped_column(Integer, default=30)


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("event_key", "recipient_email", name="uq_notification_event"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    recipient_email: Mapped[str] = mapped_column(String(200), index=True)
    recipient_role: Mapped[str] = mapped_column(String(20))
    kind: Mapped[str] = mapped_column(String(40))
    title: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text, default="")
    entity_type: Mapped[str | None] = mapped_column(String(40))
    entity_id: Mapped[str | None] = mapped_column(String(200))
    event_key: Mapped[str] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class StatusSnapshot(Base):
    """Last known obligation status, used to detect *new* At Risk / Non-Compliant transitions."""
    __tablename__ = "status_snapshot"
    obligation_key: Mapped[str] = mapped_column(String(200), primary_key=True)
    person_email: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(20))
    transitions: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    actor_email: Mapped[str | None] = mapped_column(String(200))
    actor_role: Mapped[str | None] = mapped_column(String(20))
    action: Mapped[str] = mapped_column(String(80), index=True)
    entity_type: Mapped[str | None] = mapped_column(String(40))
    entity_id: Mapped[str | None] = mapped_column(String(200))
    subject_email: Mapped[str | None] = mapped_column(String(200), index=True)
    before: Mapped[Any] = mapped_column(JSON, nullable=True)
    after: Mapped[Any] = mapped_column(JSON, nullable=True)
    source_file: Mapped[str | None] = mapped_column(String(300))
    source_row: Mapped[int | None] = mapped_column(Integer)
    details: Mapped[Any] = mapped_column(JSON, nullable=True)


class MovementApplied(Base):
    __tablename__ = "movements_applied"
    movement_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    scenario: Mapped[str] = mapped_column(String(60))
    person_email: Mapped[str | None] = mapped_column(String(200))
    effective_date: Mapped[date | None] = mapped_column(Date)
    applied_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class IfcamRun(Base):
    __tablename__ = "ifcam_runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    actor_email: Mapped[str | None] = mapped_column(String(200))
    reference_date: Mapped[date] = mapped_column(Date)
    stats: Mapped[Any] = mapped_column(JSON)
    directory_sha256: Mapped[str] = mapped_column(String(64))
    report_sha256: Mapped[str] = mapped_column(String(64))
    directory_csv: Mapped[bytes] = mapped_column(LargeBinary)
    report_csv: Mapped[bytes] = mapped_column(LargeBinary)
    exceptions_csv: Mapped[bytes] = mapped_column(LargeBinary)
    exceptions: Mapped[Any] = mapped_column(JSON)
    normalization: Mapped[Any] = mapped_column(JSON)


class IfcamChange(Base):
    __tablename__ = "ifcam_changes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("ifcam_runs.id"), index=True)
    external_id: Mapped[str] = mapped_column(String(60), index=True)
    action: Mapped[str] = mapped_column(String(20))
    field: Mapped[str] = mapped_column(String(60))
    before: Mapped[str] = mapped_column(Text, default="")
    after: Mapped[str] = mapped_column(Text, default="")
    trace: Mapped[Any] = mapped_column(JSON, nullable=True)


# ---------------------------------------------------------------------------------------- WhatsApp channel
class WhatsAppLink(Base):
    """A WhatsApp number linked to one hub session (one role). Messages from it act as that session."""
    __tablename__ = "whatsapp_links"
    phone: Mapped[str] = mapped_column(String(32), primary_key=True)  # digits only, as WhatsApp sends it
    email: Mapped[str] = mapped_column(String(200), index=True)
    role: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(200), default="")
    linked_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_message_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # actions the assistant prepared in the last answer, waiting for "confirm"
    pending: Mapped[list[Any]] = mapped_column(JSON, default=list)


class WhatsAppLinkCode(Base):
    """Short-lived code a signed-in user sends from WhatsApp ("LINK 123456") to link their number."""
    __tablename__ = "whatsapp_link_codes"
    code: Mapped[str] = mapped_column(String(12), primary_key=True)
    email: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(20))
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class WhatsAppMessageSeen(Base):
    """Inbound message ids already handled: WhatsApp retries webhooks, a retry must not run an action twice."""
    __tablename__ = "whatsapp_messages_seen"
    message_id: Mapped[str] = mapped_column(String(200), primary_key=True)
    seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ---------------------------------------------------------------------------------------- accounts and sessions
class UserAccount(Base):
    """Sign-in credentials for an HR person. Roles are not stored: they are derived from HR and approver data."""
    __tablename__ = "user_accounts"
    email: Mapped[str] = mapped_column(String(200), primary_key=True)  # lower-case
    password_hash: Mapped[str] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    password_changed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    disabled: Mapped[bool] = mapped_column(Boolean, default=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AuthSession(Base):
    """A signed-in session. Only a SHA-256 of the session token is stored, so a database leak gives no sessions."""
    __tablename__ = "auth_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    public_id: Mapped[str] = mapped_column(String(16), unique=True, index=True)  # shown in "your sessions"
    email: Mapped[str] = mapped_column(String(200), index=True)
    role: Mapped[str] = mapped_column(String(20))
    person_id: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(200), default="")
    client: Mapped[str] = mapped_column(String(20), default="web")  # web (cookie) | api (bearer: extension, scripts)
    demo: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    user_agent: Mapped[str] = mapped_column(String(300), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")


class PasswordSetupToken(Base):
    """One-time link a Training administrator creates so a person can set (or reset) their password."""
    __tablename__ = "password_setup_tokens"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    email: Mapped[str] = mapped_column(String(200), index=True)
    created_by: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
