"""Runtime configuration (environment variables, .env supported)."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


def _load_dotenv() -> None:
    for candidate in (BACKEND_DIR / ".env", PROJECT_DIR / ".env"):
        if candidate.exists():
            for line in candidate.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k, v = k.strip(), v.strip().strip('"').strip("'")
                if not os.environ.get(k):  # real env vars win, but an empty one must not hide the .env value
                    os.environ[k] = v


_load_dotenv()


def _default_data_dir() -> Path:
    # participant package next to the project (team folder layout), or in the team folder on the hackathon VM
    package = Path("KLX_Hackathon_2026_V4.0_Participants_Clarificado 2") / "Participants"
    for c in [PROJECT_DIR / "data", PROJECT_DIR.parent / package, Path.home() / "klxhack" / "klxhack" / package]:
        if c.exists():
            return c
    return PROJECT_DIR / "data"


@dataclass(frozen=True)
class Settings:
    data_dir: Path = Path(os.environ.get("KLX_DATA_DIR", str(_default_data_dir())))
    database_url: str = os.environ.get("DATABASE_URL", f"sqlite:///{(BACKEND_DIR / 'var' / 'klx.db').as_posix()}")
    outputs_dir: Path = Path(os.environ.get("KLX_OUTPUTS_DIR", str(PROJECT_DIR / "outputs")))
    snapshots_dir: Path = Path(os.environ.get("KLX_SNAPSHOTS_DIR", str(BACKEND_DIR / "var" / "snapshots")))
    secret_key: str = os.environ.get("KLX_SECRET_KEY", "dev-only-change-me")
    # development | production. Production refuses weak secrets, hides the API docs, sends HSTS and secure cookies.
    env: str = os.environ.get("KLX_ENV", "development").strip().lower()
    # One-click demo sessions (no password). On by default in development only; never enable it on real data.
    demo_login: bool = os.environ.get("KLX_DEMO_LOGIN", "").strip().lower() in ("1", "true", "yes") or (
        os.environ.get("KLX_DEMO_LOGIN", "").strip() == "" and os.environ.get("KLX_ENV", "development").strip().lower() != "production")
    session_hours: int = int(os.environ.get("KLX_SESSION_HOURS", "12"))  # absolute lifetime of a session
    session_idle_minutes: int = int(os.environ.get("KLX_SESSION_IDLE_MINUTES", "120"))  # signed out after this much inactivity
    cookie_secure: bool = os.environ.get("KLX_COOKIE_SECURE", "").strip().lower() in ("1", "true", "yes") or (
        os.environ.get("KLX_COOKIE_SECURE", "").strip() == "" and os.environ.get("KLX_ENV", "development").strip().lower() == "production")
    max_upload_mb: int = int(os.environ.get("KLX_MAX_UPLOAD_MB", "10"))
    # Requests per minute. Login is limited per IP and per account; AI per user.
    rate_login_per_min: int = int(os.environ.get("KLX_RATE_LOGIN_PER_MIN", "10"))
    rate_ai_per_min: int = int(os.environ.get("KLX_RATE_AI_PER_MIN", "30"))
    # AI provider. auto = OpenRouter when OPENROUTER_API_KEY is set, else Anthropic when its key is set, else none.
    llm_provider: str = os.environ.get("LLM_PROVIDER", "auto")  # auto | openrouter | anthropic | none
    openrouter_api_key: str = os.environ.get("OPENROUTER_API_KEY", "")
    openrouter_model: str = os.environ.get("OPENROUTER_MODEL", "meta/muse-ember-1.1:free")
    openrouter_base_url: str = os.environ.get("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1")
    openrouter_provider_only: str = os.environ.get("OPENROUTER_PROVIDER_ONLY", "meta")  # comma list; empty = any
    openrouter_reasoning_effort: str = os.environ.get("OPENROUTER_REASONING_EFFORT", "medium")  # low | medium | high | none
    openrouter_max_tokens: int = int(os.environ.get("OPENROUTER_MAX_TOKENS", "2500"))
    anthropic_api_key: str = os.environ.get("ANTHROPIC_API_KEY", "")
    anthropic_model: str = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-5-5")
    cors_origins: str = os.environ.get("KLX_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    # Public address of the web app, used for links in WhatsApp replies (e.g. https://hub.example.com).
    public_url: str = os.environ.get("KLX_PUBLIC_URL", "http://localhost:3000")
    # WhatsApp channel (Meta WhatsApp Business Cloud API). Read at call time by app.services.whatsapp.


settings = Settings()
