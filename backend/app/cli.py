"""Command line entry points.

  python -m app.cli bootstrap       # init only if the database was never initialized (containers)
  python -m app.cli init            # clean DB, load all datasets, baseline outputs, snapshot 'baseline'
  python -m app.cli restore         # restore the 'baseline' snapshot (FD 4.1 step 3)
  python -m app.cli snapshot NAME   # save a named snapshot of the current database
  python -m app.cli verify          # recalculate and compare with saved baseline outputs
  python -m app.cli files-only      # compute baseline outputs straight from the files (no database)
  python -m app.cli serve           # run the API on :8000
  python -m app.cli setup-link EMAIL  # one-time link for a person to set their password (48 h)
  python -m app.cli set-password EMAIL  # set a password from the terminal (asked twice, not echoed)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

from .settings import settings


def _hash(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def cmd_init(_: argparse.Namespace) -> int:
    from .services.seed import initialize

    print(f"data dir : {settings.data_dir}")
    print(f"database : {settings.database_url}")
    summary = initialize()
    print(json.dumps(summary, indent=2, default=str))
    return 0


def cmd_bootstrap(_: argparse.Namespace) -> int:
    """Initialize only when the database has never been initialized (container start)."""
    from .db.session import SessionLocal, create_all
    from .services.state import get_state

    create_all()
    db = SessionLocal()
    try:
        done = get_state(db, "initialized")
    finally:
        db.close()
    if done:
        print(f"already initialized: {done}")
        return 0
    return cmd_init(_)


def cmd_restore(args: argparse.Namespace) -> int:
    from .services.seed import restore_snapshot

    counts = restore_snapshot(args.name)
    print(json.dumps(counts, indent=2))
    return 0


def cmd_snapshot(args: argparse.Namespace) -> int:
    from .services.seed import save_snapshot

    print(save_snapshot(args.name))
    return 0


def cmd_verify(_: argparse.Namespace) -> int:
    import tempfile

    from .db.session import SessionLocal
    from .services.exports import write_baseline
    from .services.state import get_world

    base = settings.outputs_dir / "baseline"
    if not base.exists():
        print("no baseline outputs; run init first")
        return 2
    db = SessionLocal()
    try:
        world = get_world(db)
        with tempfile.TemporaryDirectory() as tmp:
            files = write_baseline(world, Path(tmp))
            diffs = []
            for f in files:
                if f == "import_diagnostics.csv":
                    continue
                a, b = base / f, Path(tmp) / f
                if not a.exists() or _hash(a) != _hash(b):
                    diffs.append(f)
    finally:
        db.close()
    if diffs:
        print("DIFFERENT from saved baseline:", diffs)
        return 1
    print("Recalculated outputs are identical to the saved baseline.")
    return 0


def cmd_files_only(args: argparse.Namespace) -> int:
    from .engine.world import world_from_files
    from .services.exports import write_baseline

    world = world_from_files(settings.data_dir)
    out = Path(args.out or settings.outputs_dir / "files_only")
    files = write_baseline(world, out)
    print(json.dumps({"out": str(out), "files": files, "ifcam": world.ifcam.stats}, indent=2, default=str))
    return 0


def cmd_serve(args: argparse.Namespace) -> int:
    import uvicorn

    uvicorn.run("app.main:app", host=args.host, port=args.port, reload=False)
    return 0


def _account_target(email: str):
    from .db.session import SessionLocal
    from .services import accounts, state

    db = SessionLocal()
    person, roles = accounts.available_roles(db, state.get_world(db), email)
    if person is None:
        db.close()
        print(f"No active HR person with the email {email}.", file=sys.stderr)
        return None, None
    return db, roles


def cmd_setup_link(args: argparse.Namespace) -> int:
    from .services import accounts
    from .services.audit import audit

    db, roles = _account_target(args.email)
    if db is None:
        return 1
    token, expires = accounts.create_setup_token(db, args.email, "cli")
    audit(db, actor_email="cli", actor_role="-", action="password.link_created", entity_type="account", entity_id=args.email.lower())
    db.commit()
    db.close()
    print(f"Roles: {', '.join(roles)}. Link valid until {expires:%Y-%m-%d %H:%M} UTC, once:")
    print(f"{settings.public_url.rstrip('/')}/setup-password?token={token}")
    return 0


def cmd_set_password(args: argparse.Namespace) -> int:
    import getpass

    from fastapi import HTTPException

    from .services import accounts
    from .services.audit import audit

    db, roles = _account_target(args.email)
    if db is None:
        return 1
    pw = getpass.getpass("New password: ")
    if pw != getpass.getpass("Repeat it: "):
        print("The passwords don't match.", file=sys.stderr)
        return 1
    try:
        accounts.set_password(db, args.email, pw)
    except HTTPException as exc:
        print(exc.detail, file=sys.stderr)
        return 1
    accounts.revoke_all(db, args.email)
    audit(db, actor_email="cli", actor_role="-", action="password.set", entity_type="account", entity_id=args.email.lower())
    db.commit()
    db.close()
    print(f"Password set. Roles: {', '.join(roles)}.")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="klx")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init").set_defaults(fn=cmd_init)
    sub.add_parser("bootstrap").set_defaults(fn=cmd_bootstrap)
    p = sub.add_parser("restore")
    p.add_argument("name", nargs="?", default="baseline")
    p.set_defaults(fn=cmd_restore)
    p = sub.add_parser("snapshot")
    p.add_argument("name")
    p.set_defaults(fn=cmd_snapshot)
    sub.add_parser("verify").set_defaults(fn=cmd_verify)
    p = sub.add_parser("files-only")
    p.add_argument("--out")
    p.set_defaults(fn=cmd_files_only)
    p = sub.add_parser("serve")
    p.add_argument("--host", default="0.0.0.0")
    p.add_argument("--port", type=int, default=8000)
    p.set_defaults(fn=cmd_serve)
    p = sub.add_parser("setup-link")
    p.add_argument("email")
    p.set_defaults(fn=cmd_setup_link)
    p = sub.add_parser("set-password")
    p.add_argument("email")
    p.set_defaults(fn=cmd_set_password)
    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
