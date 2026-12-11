"""Idempotent provider imports (FD 2.2, AT02).

Natural key = provider + content hash of the literal source row + occurrence index of
that identical content inside the file. Re-importing a file adds nothing; genuine
repeated attempts (different rows) are retained with their source row provenance.
"""
from __future__ import annotations

import hashlib
from collections import Counter
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import ImportBatch, ImportDiagnostic, LearningActivityRow
from ..engine.activity import normalize
from ..engine.sources import SOURCE_PATTERNS, locate
from ..engine.util import clean, read_csv, row_fingerprint
from .audit import audit

PROVIDER_FILES = {"IFCAM": "ifcam_extract", "LinkedIn": "linkedin", "Pluralsight": "pluralsight", "Supplementary": "supplementary"}

REQUIRED_HEADERS = {
    "IFCAM": ["Email address", "Grouping code", "Code", "Date de la première complétude", "1ère complétude",
              "Temps passé (min)", "Dernier accès", "Start of registration", "End of registration", "Progression %"],
    "LinkedIn": ["Email", "Content ID", "Percent Completed", "Hours Viewed (LinkedIn Learning and Organization Content Only)",
                 "Started (PST/PDT)", "Last Viewed During Time Range (PST/PDT)", "Completed At (PST/PDT)"],
    "Pluralsight": ["Email", "ContentId", "CompletionPercentage", "TotalHours", "LastViewDate", "ContentDuration"],
    "Supplementary": ["EmployeeEmail", "Provider", "ProviderContentID", "CourseID", "ProgressPercent", "CompletionDate",
                      "ActivityDate", "Hours", "RequestID"],
}


class ImportErrorBadFile(ValueError):
    pass


def import_provider_file(db: Session, provider: str, path: Path, *, actor_email: str | None = None,
                         actor_role: str | None = "System", resolver=None) -> ImportBatch:
    if provider not in PROVIDER_FILES:
        raise ImportErrorBadFile(f"unknown provider {provider}")
    delim = SOURCE_PATTERNS[PROVIDER_FILES[provider]][2]
    table = read_csv(path, delimiter=delim)
    missing = [h for h in REQUIRED_HEADERS[provider] if h not in table.headers]
    if missing:
        raise ImportErrorBadFile(f"{provider} file is missing required headers: {missing}")
    batch = ImportBatch(provider=provider, file_name=table.file_name, file_sha256=table.sha256, actor_email=actor_email,
                        rows_read=len(table), headers=table.headers)
    db.add(batch)
    db.flush()
    existing = set(db.scalars(select(LearningActivityRow.natural_key).where(LearningActivityRow.provider == provider)))
    seen: Counter = Counter()
    inserted = dup = errors = 0
    for d in table.diagnostics:
        db.add(ImportDiagnostic(batch_id=batch.id, provider=provider, source_file=table.file_name, source_row=d["row"],
                                severity="error", code=d["code"], message=d["message"]))
        errors += 1
    for row in table:
        fp = row_fingerprint(provider, table.headers, row)
        seen[fp] += 1
        nk = hashlib.sha1(f"{provider}|{fp}|{seen[fp]}".encode()).hexdigest()
        if nk in existing:
            dup += 1
            continue
        existing.add(nk)
        raw = {h: clean(row.get(h)) for h in table.headers}
        raw["__row__"] = row["__row__"]
        rec = normalize(provider, raw, table.file_name)
        for d in rec.diagnostics:
            db.add(ImportDiagnostic(batch_id=batch.id, provider=provider, source_file=table.file_name,
                                    source_row=row["__row__"], severity="warning", code=d["code"], message=d["message"]))
        if resolver is not None:
            status = resolver(rec.email_raw)
            if status != "matched":
                db.add(ImportDiagnostic(batch_id=batch.id, provider=provider, source_file=table.file_name,
                                        source_row=row["__row__"], severity="warning", code=f"IDENTITY_{status.upper()}",
                                        message="row retained in provider history; excluded from current employee KPIs until resolved"))
        db.add(LearningActivityRow(provider=provider, natural_key=nk, batch_id=batch.id, source_file=table.file_name,
                                   source_row=row["__row__"], raw=raw))
        inserted += 1
    batch.rows_inserted, batch.rows_duplicate, batch.rows_error = inserted, dup, errors
    audit(db, actor_email=actor_email, actor_role=actor_role, action="import.file", entity_type="import_batch",
          entity_id=str(batch.id), source_file=table.file_name,
          after={"provider": provider, "rows_read": len(table), "inserted": inserted, "duplicates_skipped": dup,
                 "errors": errors, "sha256": table.sha256})
    return batch


def import_all_from_data_dir(db: Session, data_dir: Path, **kw) -> list[ImportBatch]:
    return [import_provider_file(db, prov, locate(data_dir, key), **kw) for prov, key in PROVIDER_FILES.items()]
