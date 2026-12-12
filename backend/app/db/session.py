from __future__ import annotations

from pathlib import Path
from typing import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from ..settings import settings
from .models import Base

_engine: Engine | None = None
_SessionLocal: sessionmaker | None = None
_url: str | None = None


def configure(url: str | None = None) -> Engine:
    """(Re)bind the application to a database URL. Tests use isolated SQLite copies."""
    global _engine, _SessionLocal, _url
    if url is None:
        if _engine is not None:
            return _engine  # keep the database the process was bound to (tests bind isolated copies)
        url = settings.database_url
    if _engine is not None and url == _url:
        return _engine
    if _engine is not None:
        _engine.dispose()
    kwargs = {}
    if url.startswith("sqlite"):
        path = url.split("sqlite:///", 1)[-1]
        if path and path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        kwargs["connect_args"] = {"check_same_thread": False}
    _engine = create_engine(url, future=True, pool_pre_ping=True, **kwargs)
    if url.startswith("sqlite"):
        @event.listens_for(_engine, "connect")
        def _fk_on(dbapi_conn, _):  # pragma: no cover - trivial
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA journal_mode=WAL")
            cur.close()
    _SessionLocal = sessionmaker(bind=_engine, autoflush=False, expire_on_commit=False, future=True)
    _url = url
    return _engine


def current_url() -> str:
    configure()
    return _url or settings.database_url


def create_all() -> None:
    from . import regdna_models  # noqa: F401  (registers the migration-owned tables)
    from .migrations import MIGRATED_TABLES, run_migrations

    engine = configure()
    Base.metadata.create_all(engine, tables=[t for t in Base.metadata.sorted_tables if t.name not in MIGRATED_TABLES])
    run_migrations(engine)


def drop_all() -> None:
    from . import regdna_models  # noqa: F401
    Base.metadata.drop_all(configure())


def SessionLocal() -> Session:
    configure()
    assert _SessionLocal is not None
    return _SessionLocal()


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
