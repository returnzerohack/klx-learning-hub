"""IFCAM synchronization runs: persisted outputs, change rows with traces, files on disk."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from ..db.models import IfcamChange, IfcamRun
from ..engine.world import World
from ..settings import settings
from .audit import audit


def run_sync(db: Session, world: World, actor_email: str | None, actor_role: str | None = "Training",
             write_files: bool = True) -> IfcamRun:
    res = world.ifcam
    d_csv, r_csv, e_csv = res.directory_csv(), res.change_report_csv(), res.exceptions_csv()
    run = IfcamRun(actor_email=actor_email, reference_date=world.ref, stats=res.stats,
                   directory_sha256=hashlib.sha256(d_csv).hexdigest(), report_sha256=hashlib.sha256(r_csv).hexdigest(),
                   directory_csv=d_csv, report_csv=r_csv, exceptions_csv=e_csv, exceptions=res.exceptions,
                   normalization=res.normalization)
    db.add(run)
    db.flush()
    for c in res.change_report:
        db.add(IfcamChange(run_id=run.id, external_id=c["ExternalId"], action=c["Action"], field=c["Field"],
                           before=c["Before"], after=c["After"], trace=c.get("trace")))
    audit(db, actor_email=actor_email, actor_role=actor_role, action="ifcam.sync", entity_type="ifcam_run",
          entity_id=str(run.id), after={k: v for k, v in res.stats.items() if k != "exceptions_by_code"},
          details={"exceptions_by_code": res.stats["exceptions_by_code"], "directory_sha256": run.directory_sha256,
                   "report_sha256": run.report_sha256, "applied_movements": [m["movement_id"] for m in world.pop.movement_log
                                                                            if m.get("status") == "applied"]})
    if write_files:
        write_outputs(world, settings.outputs_dir / "ifcam")
    return run


def write_outputs(world: World, folder: Path) -> dict[str, str]:
    res = world.ifcam
    folder.mkdir(parents=True, exist_ok=True)
    stamp = world.ref.strftime("%Y%m%d")
    files = {
        f"IFCAM_Directory_{stamp}.csv": res.directory_csv(),
        f"IFCAM_Change_Report_{stamp}.csv": res.change_report_csv(),
        f"IFCAM_Exceptions_{stamp}.csv": res.exceptions_csv(),
    }
    for name, data in files.items():
        (folder / name).write_bytes(data)
    summary: dict[str, Any] = {"stats": res.stats, "normalization": res.normalization,
                               "quarantined": res.quarantined, "manager_fallbacks_sample": res.manager_fallbacks[:20],
                               "removed": [{k: v for k, v in r.items() if k != "values"} for r in res.removed],
                               "movements": world.pop.movement_log}
    (folder / f"IFCAM_Sync_Summary_{stamp}.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False, default=str),
                                                           encoding="utf-8")
    return {k: str(folder / k) for k in files}
