"""Small, dependency-free helpers shared by the deterministic engine.

Every reader keeps the literal source headers and the 1-based source row number
so that provenance can be traced back to the original file (FD 2.2, 2.14).
"""
from __future__ import annotations

import csv
import hashlib
import io
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Iterable

# ----------------------------------------------------------------------------
# Generic value helpers
# ----------------------------------------------------------------------------

def is_blank(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, float) and value != value:  # NaN
        return True
    if isinstance(value, str) and value.strip() == "":
        return True
    return False


def clean(value: Any) -> str:
    """Trimmed string, '' for blanks."""
    if is_blank(value):
        return ""
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def norm_email(value: Any) -> str:
    return clean(value).lower()


def parse_bool(value: Any) -> bool | None:
    if isinstance(value, bool):
        return value
    v = clean(value).lower()
    if v in {"true", "1", "yes", "y"}:
        return True
    if v in {"false", "0", "no", "n"}:
        return False
    return None


def parse_float(value: Any) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if isinstance(value, float) and value != value:
            return None
        return float(value)
    v = clean(value).replace(",", ".")
    if v == "":
        return None
    try:
        return float(v)
    except ValueError:
        return None


# ----------------------------------------------------------------------------
# Dates
# ----------------------------------------------------------------------------

_ISO_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?")
_DMY_RE = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$")
# LinkedIn: "10/23/26, 8:18 AM" (labelled PST/PDT in the header; kept as local wall time)
_LI_RE = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{2,4}),?\s+(\d{1,2}):(\d{2})\s*([AaPp][Mm])$")


def to_date(value: Any) -> date | None:
    """Parse ISO (yyyy-mm-dd[ HH:MM[:SS]]), native datetime/date values. Returns a date."""
    if is_blank(value):
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    m = _ISO_RE.match(clean(value))
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    return None


def parse_dmy(value: Any) -> date | None:
    """Parse dd/MM/yyyy or dd/MM/yyyy HH:MM (IFCAM conventions)."""
    if is_blank(value):
        return None
    if isinstance(value, (datetime, date)):
        return to_date(value)
    m = _DMY_RE.match(clean(value))
    if not m:
        return None
    try:
        return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    except ValueError:
        return None


def parse_linkedin_ts(value: Any) -> datetime | None:
    """Parse LinkedIn 'M/D/YY, h:mm AM' timestamps. The PST/PDT label is preserved by
    keeping the wall-clock value (no timezone conversion is performed)."""
    if is_blank(value):
        return None
    m = _LI_RE.match(clean(value))
    if not m:
        return None
    month, day, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if year < 100:
        year += 2000
    hour, minute, ampm = int(m.group(4)), int(m.group(5)), m.group(6).upper()
    if ampm == "AM" and hour == 12:
        hour = 0
    elif ampm == "PM" and hour != 12:
        hour += 12
    try:
        return datetime(year, month, day, hour, minute)
    except ValueError:
        return None


def fmt_dmy(d: date | None) -> str:
    return d.strftime("%d/%m/%Y") if d else ""


def iso(d: date | None) -> str | None:
    return d.isoformat() if d else None


def add_days(d: date | None, days: int) -> date | None:
    return d + timedelta(days=days) if d else None


def parse_hms_hours(value: Any) -> float | None:
    """LinkedIn viewed hours: 'hh:mm:ss' -> hours + minutes/60 + seconds/3600; numeric kept as decimal hours."""
    v = clean(value)
    if v == "":
        return None
    parts = v.split(":")
    if len(parts) == 3 and all(p.strip().isdigit() for p in parts):
        h, m, s = (int(p) for p in parts)
        return h + m / 60 + s / 3600
    return parse_float(v)


# ----------------------------------------------------------------------------
# Source readers with provenance
# ----------------------------------------------------------------------------

@dataclass
class SourceTable:
    file_name: str
    headers: list[str]
    rows: list[dict[str, Any]]  # each row has the literal headers + '__row__' (1-based line/row number)
    delimiter: str = ","
    sha256: str = ""
    diagnostics: list[dict[str, Any]] = field(default_factory=list)

    def __iter__(self):
        return iter(self.rows)

    def __len__(self) -> int:
        return len(self.rows)


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def read_csv(path: Path, delimiter: str = ",") -> SourceTable:
    """Read a UTF-8 (BOM tolerated) CSV keeping literal headers and row numbers.
    Header is line 1, so the first data row is row 2."""
    raw = Path(path).read_bytes()
    text = raw.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)
    try:
        headers = next(reader)
    except StopIteration:
        return SourceTable(Path(path).name, [], [], delimiter, hashlib.sha256(raw).hexdigest())
    rows: list[dict[str, Any]] = []
    diags: list[dict[str, Any]] = []
    for idx, values in enumerate(reader, start=2):
        if not any(v.strip() for v in values):
            continue
        if len(values) != len(headers):
            diags.append({"row": idx, "code": "COLUMN_COUNT",
                          "message": f"expected {len(headers)} values, found {len(values)}"})
        row = {h: (values[i] if i < len(values) else "") for i, h in enumerate(headers)}
        row["__row__"] = idx
        rows.append(row)
    return SourceTable(Path(path).name, headers, rows, delimiter, hashlib.sha256(raw).hexdigest(), diags)


def read_xlsx(path: Path, sheet: str | None = None) -> SourceTable:
    from openpyxl import load_workbook  # local import keeps the module light

    wb = load_workbook(path, data_only=True, read_only=True)
    ws = wb[sheet] if sheet else wb.worksheets[0]
    it = ws.iter_rows(values_only=True)
    try:
        header_row = next(it)
    except StopIteration:
        return SourceTable(Path(path).name, [], [], "xlsx", file_sha256(Path(path)))
    headers = [clean(h) for h in header_row]
    rows: list[dict[str, Any]] = []
    for idx, values in enumerate(it, start=2):
        if values is None or all(is_blank(v) for v in values):
            continue
        row = {h: (values[i] if i < len(values) else None) for i, h in enumerate(headers) if h != ""}
        row["__row__"] = idx
        rows.append(row)
    wb.close()
    return SourceTable(Path(path).name, [h for h in headers if h != ""], rows, "xlsx", file_sha256(Path(path)))


def row_fingerprint(provider: str, headers: Iterable[str], row: dict[str, Any]) -> str:
    """Content hash of a source row (provider + literal values in header order).
    Used with an occurrence counter as the idempotent import key (FD 2.2)."""
    h = hashlib.sha1()
    h.update(provider.encode())
    for col in headers:
        h.update(b"\x1f")
        h.update(clean(row.get(col)).encode())
    return h.hexdigest()


def write_csv(path: Path, headers: list[str], rows: Iterable[list[str]], delimiter: str) -> None:
    """UTF-8 BOM, standard double-quote escaping, CRLF line endings (FD 3.5)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, delimiter=delimiter, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    writer.writerow(headers)
    for r in rows:
        writer.writerow(r)
    path.write_bytes(b"\xef\xbb\xbf" + buf.getvalue().encode("utf-8"))


def csv_text(headers: list[str], rows: Iterable[list[str]], delimiter: str) -> bytes:
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, delimiter=delimiter, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    writer.writerow(headers)
    for r in rows:
        writer.writerow(r)
    return b"\xef\xbb\xbf" + buf.getvalue().encode("utf-8")


def round_rate(value: float | None) -> str:
    return "N/A" if value is None else f"{value:.2f}"


def ratio(num: int | float, den: int | float, pct: bool = True) -> float | None:
    if not den:
        return None
    return (num / den) * (100.0 if pct else 1.0)
