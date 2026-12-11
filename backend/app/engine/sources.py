"""Locate and read the 8 reference + 12 complementary participant datasets (FD 3).

Files are located by pattern anywhere below DATA_DIR so the application works with
the participant ZIP layout as delivered (01_Reference_Datasets / 02_Complementary_Datasets).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from .util import SourceTable, read_csv, read_xlsx

# key -> (glob pattern, kind, delimiter)
SOURCE_PATTERNS: dict[str, tuple[str, str, str]] = {
    # eight reference datasets
    "ifcam_extract": ("*Extract_IFCAM*.csv", "csv", ";"),
    "ifcam_spec": ("DetailsColonnes_FichierFluxAnnuaireIFCAM*.xlsx", "xlsx", ""),
    "pifor_list": ("IFCAM_PIFOR_Training_List_*.xlsx", "xlsx", ""),
    "hr": ("KLx360_Employee*.xlsx", "xlsx", ""),
    "linkedin": ("LinkedIn_LearnerDetail_*.csv", "csv", ","),
    "pluralsight": ("Pluralsight_CourseSummary_*.csv", "csv", ","),
    "structure": ("Referencial_IFCAM_Structure_*.xlsx", "xlsx", ""),
    "previous_directory": ("generic_KLx_AC_PIFOR_*.csv", "csv", ";"),
    # twelve complementary datasets
    "certifications": ("Certifications.csv", "csv", ","),
    "contract_history": ("Employee_Contract_History.csv", "csv", ","),
    "movements": ("Employee_Movements.csv", "csv", ","),
    "path_assignments": ("Learning_Path_Assignments.csv", "csv", ","),
    "learning_paths": ("Learning_Paths.csv", "csv", ","),
    "pifor_mapping": ("PIFOR_Course_Mapping.csv", "csv", ","),
    "platform_access": ("Platform_Access.csv", "csv", ","),
    "supplementary": ("Supplementary_Learning_Activity.csv", "csv", ","),
    "approvals": ("Training_Approvals.csv", "csv", ","),
    "assignments": ("Training_Assignments.csv", "csv", ","),
    "catalogue": ("Training_Catalogue.csv", "csv", ","),
    "requests": ("Training_Requests.csv", "csv", ","),
}

PROVIDER_SOURCES = {"ifcam_extract": "IFCAM", "linkedin": "LinkedIn", "pluralsight": "Pluralsight",
                    "supplementary": "Supplementary"}


class MissingSourceError(FileNotFoundError):
    pass


def locate(data_dir: Path, key: str) -> Path:
    pattern = SOURCE_PATTERNS[key][0]
    matches = sorted(p for p in Path(data_dir).rglob(pattern) if p.is_file() and not p.name.startswith("~$"))
    if not matches:
        raise MissingSourceError(f"Dataset '{key}' ({pattern}) not found under {data_dir}")
    return matches[0]


def load_table(data_dir: Path, key: str) -> SourceTable:
    _, kind, delim = SOURCE_PATTERNS[key]
    path = locate(data_dir, key)
    if kind == "csv":
        return read_csv(path, delimiter=delim)
    return read_xlsx(path)


@dataclass
class RawSources:
    data_dir: Path
    tables: dict[str, SourceTable] = field(default_factory=dict)

    def __getitem__(self, key: str) -> SourceTable:
        if key not in self.tables:
            self.tables[key] = load_table(self.data_dir, key)
        return self.tables[key]

    def path(self, key: str) -> Path:
        return locate(self.data_dir, key)

    def inventory(self) -> list[dict]:
        out = []
        for key in SOURCE_PATTERNS:
            try:
                t = self[key]
                out.append({"key": key, "file": t.file_name, "records": len(t), "fields": len(t.headers),
                            "sha256": t.sha256[:16], "status": "ok"})
            except MissingSourceError as exc:
                out.append({"key": key, "file": None, "records": 0, "fields": 0, "status": str(exc)})
        return out


def read_spec_headers(data_dir: Path) -> list[str]:
    """Row 1, columns B:AC of the IFCAM import specification matrix = the 28 output headers."""
    from openpyxl import load_workbook

    wb = load_workbook(locate(data_dir, "ifcam_spec"), data_only=True, read_only=True)
    ws = wb.worksheets[0]
    first = next(ws.iter_rows(min_row=1, max_row=1, values_only=True))
    wb.close()
    headers = [str(v).strip() for v in first[1:29] if v is not None]
    return headers
