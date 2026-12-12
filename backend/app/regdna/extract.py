"""Regulatory document parsing, section identification, deterministic obligation candidates and
verbatim quote verification.

Supported: PDF (pypdf), DOCX (zip + defusedxml, no extra dependency), TXT, and structured
metadata as JSON or CSV. Every candidate obligation keeps the exact sentence it came from and the
section/page it was found in, so it always links back to its originating document section.
"""
from __future__ import annotations

import csv
import io
import json
import re
import unicodedata
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

MAX_BYTES = 15 * 1024 * 1024
MAX_CHARS = 600_000


class BadDocument(ValueError):
    pass


@dataclass
class Section:
    id: str
    heading: str
    start: int
    end: int
    page: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return {"id": self.id, "heading": self.heading, "start": self.start, "end": self.end, "page": self.page}


@dataclass
class ParsedDocument:
    kind: str
    text: str
    sections: list[Section]
    structured: dict[str, Any] | None = None       # JSON/CSV metadata, already in the target shape
    page_offsets: list[int] = field(default_factory=list)


# ----------------------------------------------------------------------------- parsing
def _docx_text(data: bytes) -> str:
    from defusedxml import ElementTree as ET

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            info = z.getinfo("word/document.xml")
            if info.file_size > 50 * 1024 * 1024:
                raise BadDocument("The document body is too large.")
            xml = z.read(info)
    except (KeyError, zipfile.BadZipFile) as exc:
        raise BadDocument("Not a valid .docx file.") from exc
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    root = ET.fromstring(xml)
    paras = []
    for p in root.iter(f"{ns}p"):
        style = p.find(f"{ns}pPr/{ns}pStyle")
        text = "".join(t.text or "" for t in p.iter(f"{ns}t")).strip()
        if not text:
            continue
        if style is not None and "heading" in (style.get(f"{ns}val") or "").lower():
            text = f"## {text}"
        paras.append(text)
    return "\n".join(paras)


def _pdf_text(data: bytes) -> tuple[str, list[int]]:
    try:
        from pypdf import PdfReader
    except ImportError as exc:  # pragma: no cover - dependency is in requirements.txt
        raise BadDocument("PDF support is not installed on the server.") from exc
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise BadDocument("Encrypted PDFs are not supported.")
        parts, offsets, pos = [], [], 0
        for page in reader.pages[:400]:
            t = (page.extract_text() or "").strip()
            offsets.append(pos)
            parts.append(t)
            pos += len(t) + 2
        return "\n\n".join(parts), offsets
    except BadDocument:
        raise
    except Exception as exc:  # noqa: BLE001
        raise BadDocument(f"The PDF could not be read: {exc}") from exc


def _structured_json(data: bytes) -> dict[str, Any]:
    try:
        obj = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise BadDocument("Invalid JSON.") from exc
    if not isinstance(obj, dict) or not isinstance(obj.get("regulation"), dict):
        raise BadDocument('JSON must look like {"regulation": {...}, "obligations": [...]}')
    if not isinstance(obj.get("obligations", []), list):
        raise BadDocument('"obligations" must be a list')
    return obj


def _structured_csv(data: bytes) -> dict[str, Any]:
    text = data.decode("utf-8-sig", errors="replace")
    rows = list(csv.DictReader(io.StringIO(text)))
    need = {"regulation_code", "regulation_title", "reference", "description"}
    if not rows or not need <= set(rows[0]):
        raise BadDocument(f"CSV needs the columns {', '.join(sorted(need))} (plus optional quote, authority, jurisdiction, "
                          "effective_date, source_url, applicability).")
    first = rows[0]
    return {"regulation": {"code": first["regulation_code"], "title": first["regulation_title"],
                           "authority": first.get("authority"), "jurisdiction": first.get("jurisdiction"),
                           "effective_date": first.get("effective_date"), "source_url": first.get("source_url")},
            "obligations": [{"reference": r.get("reference"), "description": r.get("description"), "quote": r.get("quote"),
                             "applicability": r.get("applicability")} for r in rows if (r.get("description") or "").strip()]}


def parse(filename: str, data: bytes) -> ParsedDocument:
    if len(data) > MAX_BYTES:
        raise BadDocument(f"The file is larger than {MAX_BYTES // (1024 * 1024)} MB.")
    suffix = Path(filename or "").suffix.lower()
    offsets: list[int] = []
    if suffix == ".pdf":
        text, offsets = _pdf_text(data)
        kind = "pdf"
    elif suffix == ".docx":
        text, kind = _docx_text(data), "docx"
    elif suffix in (".txt", ".md", ""):
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("cp1252", errors="replace")
        kind = "txt"
    elif suffix == ".json":
        return ParsedDocument("json", "", [], _structured_json(data))
    elif suffix == ".csv":
        return ParsedDocument("csv", "", [], _structured_csv(data))
    else:
        raise BadDocument(f"Unsupported file type '{suffix}'. Use PDF, DOCX, TXT, JSON or CSV.")
    text = text.replace("\r\n", "\n")[:MAX_CHARS]
    if not text.strip():
        raise BadDocument("No text could be extracted (scanned PDFs need OCR first).")
    return ParsedDocument(kind, text, split_sections(text, offsets), None, offsets)


# ----------------------------------------------------------------------------- sections
HEADING = re.compile(
    r"^\s*(?:##\s*)?((?:article|art\.|section|chapitre|chapter|titre|title|annex|annexe)\s+[\w.\-]+.*|\d+(?:\.\d+)*\.?\s+[A-ZÉÈÀ].{0,120})$",
    re.IGNORECASE | re.MULTILINE)


def split_sections(text: str, page_offsets: list[int] | None = None) -> list[Section]:
    marks = [(m.start(), m.group(1).strip()[:160]) for m in HEADING.finditer(text)]
    if not marks or marks[0][0] > 0:
        marks.insert(0, (0, "Preamble"))
    out = []
    for i, (start, heading) in enumerate(marks):
        end = marks[i + 1][0] if i + 1 < len(marks) else len(text)
        page = None
        if page_offsets:
            page = max((n for n, off in enumerate(page_offsets, start=1) if off <= start), default=1)
        out.append(Section(id=f"S{i + 1:03d}", heading=heading, start=start, end=end, page=page))
    return out


def section_at(sections: list[Section], pos: int) -> Section | None:
    for s in sections:
        if s.start <= pos < s.end:
            return s
    return None


# ----------------------------------------------------------------------------- deterministic candidates
MODAL = re.compile(r"\b(shall|must|is required to|are required to|is obliged to|are obliged to|ensure that|"
                   r"doit|doivent|est tenu|sont tenus|veille à|veillent à)\b", re.IGNORECASE)
SENTENCE = re.compile(r"[^.;:!?\n]*?(?:[.;!?](?=\s)|\n\n|$)", re.S)


def candidate_obligations(doc: ParsedDocument, limit: int = 60) -> list[dict[str, Any]]:
    """Sentences with a normative modal verb, quoted exactly, with their section and page."""
    out: list[dict[str, Any]] = []
    for m in SENTENCE.finditer(doc.text):
        sent = m.group(0).strip()
        if len(sent) < 40 or len(sent) > 900 or not MODAL.search(sent):
            continue
        sec = section_at(doc.sections, m.start())
        out.append({"reference": sec.heading if sec else None, "description": re.sub(r"\s+", " ", sent),
                    "quote": sent, "source_location": _loc(sec, m.start()), "confidence": "stated"})
        if len(out) >= limit:
            break
    return out


def _loc(sec: Section | None, pos: int) -> str:
    if not sec:
        return f"char {pos}"
    return f"{sec.id}" + (f", page {sec.page}" if sec.page else "") + f", char {pos}"


# ----------------------------------------------------------------------------- quote verification
def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s or "").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return re.sub(r"\s+", " ", s).strip().lower()


def find_quote(quote: str, text: str) -> int | None:
    """Character offset of the quote in the text (whitespace, case and typographic quotes ignored), or None."""
    q = _norm(quote)
    if len(q) < 12:
        return None
    t = _norm(text)
    i = t.find(q)
    if i < 0:
        return None
    # map back approximately to the raw text: good enough for a section lookup
    ratio = len(text) / max(len(t), 1)
    return int(i * ratio)


def verify_quote(quote: str | None, *texts: str) -> bool:
    return bool(quote) and any(find_quote(quote, t) is not None for t in texts if t)
