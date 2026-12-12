"""Idempotent provider imports (FD 2.2, AT02).

Natural key = provider + content hash of the literal source row + occurrence index of
that identical content inside the file. Re-importing a file adds nothing; genuine
repeated attempts (different rows) are retained with their source row provenance.
"""
from __future__ import annotations

import csv
import hashlib
import io
from collections import Counter
from datetime import date, datetime, time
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


# ----------------------------------------------------------------------------- uploads (CSV or Excel)
EXCEL_SUFFIXES = {".xlsx", ".xlsm"}
UPLOAD_SUFFIXES = {".csv", ".txt", *EXCEL_SUFFIXES}


def _fmt_cell(value, provider: str) -> str:
    """Excel cells come back typed; write them the way each provider's own CSV export does,
    so the regular parsers read an uploaded workbook exactly like the original file."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, (datetime, date)):
        dt = value if isinstance(value, datetime) else datetime.combine(value, time())
        has_time = dt.time() != time()
        if provider == "IFCAM":  # dd/MM/yyyy[ HH:MM]
            return dt.strftime("%d/%m/%Y %H:%M" if has_time else "%d/%m/%Y")
        if provider == "LinkedIn":  # M/D/YY, h:mm AM
            return f"{dt.month}/{dt.day}/{dt.strftime('%y')}, {dt.hour % 12 or 12}:{dt.strftime('%M')} {'AM' if dt.hour < 12 else 'PM'}"
        return dt.strftime("%Y-%m-%d %H:%M:%S" if has_time else "%Y-%m-%d")  # Pluralsight, Supplementary: ISO
    if isinstance(value, time):
        return value.strftime("%H:%M:%S")
    return str(value)


def prepare_upload(folder: Path, filename: str | None, data: bytes, provider: str) -> Path:
    """Writes an uploaded CSV or Excel workbook into `folder` as a CSV the importer can read.

    - .xlsx / .xlsm: the first visible sheet is converted, header row first.
    - .csv: kept as is, unless it was saved with another delimiter (Excel uses ";" or "," depending
      on the locale); then it is rewritten with the delimiter this provider's importer expects.
    """
    if provider not in PROVIDER_FILES:
        raise ImportErrorBadFile(f"unknown provider {provider}")
    name = Path(filename or "upload.csv").name
    suffix = Path(name).suffix.lower()
    delim = SOURCE_PATTERNS[PROVIDER_FILES[provider]][2]
    if suffix == ".xls":
        raise ImportErrorBadFile("Legacy .xls workbooks are not supported. Save the file as .xlsx or .csv and upload it again.")
    if suffix not in UPLOAD_SUFFIXES:
        raise ImportErrorBadFile(f"Unsupported file type '{suffix or 'none'}'. Upload a .csv or an Excel .xlsx file.")
    # Keep the original name (it is recorded on the import batch); an Excel file becomes "<name>.xlsx.csv".
    out = folder / (name if suffix == ".csv" else f"{name}.csv")

    if suffix in EXCEL_SUFFIXES:
        import openpyxl

        from ..hardening import check_workbook

        try:
            check_workbook(data)
            wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        except Exception as exc:  # noqa: BLE001 - any parse failure is the user's file
            raise ImportErrorBadFile(f"The workbook could not be opened: {exc}") from exc
        sheets = [ws for ws in wb.worksheets if getattr(ws, "sheet_state", "visible") == "visible"] or wb.worksheets
        rows = [[_fmt_cell(v, provider) for v in row] for row in sheets[0].iter_rows(values_only=True)]
        wb.close()
        while rows and not any(c.strip() for c in rows[-1]):  # trailing blank rows
            rows.pop()
        if rows:
            width = max((i + 1 for i, h in enumerate(rows[0]) if h.strip()), default=0)  # drop blank trailing columns
            rows = [r[:width] + [""] * (width - len(r[:width])) for r in rows]
        buf = io.StringIO(newline="")
        csv.writer(buf, delimiter=delim, lineterminator="\n").writerows(rows)
        out.write_text(buf.getvalue(), encoding="utf-8")
        return out

    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252")  # Excel "CSV" on Windows
    first = text.split("\n", 1)[0]
    found = max((",", ";", "\t"), key=first.count)
    if first.count(delim) == 0 and first.count(found) > 0 and found != delim:
        rows = list(csv.reader(io.StringIO(text, newline=""), delimiter=found))
        buf = io.StringIO(newline="")
        csv.writer(buf, delimiter=delim, lineterminator="\n").writerows(rows)
        text = buf.getvalue()
    out.write_text(text, encoding="utf-8")
    return out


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
