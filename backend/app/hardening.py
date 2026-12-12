"""Cross-cutting protections: rate limits, security headers, request size, client IP, production checks."""
from __future__ import annotations

import ipaddress
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from .settings import settings

# --------------------------------------------------------------------------- client ip
def client_ip(request: Request) -> str:
    """The caller's IP. X-Forwarded-For is trusted only when the direct peer is local or private
    (the Next.js proxy or a reverse proxy in front of the API), never from the open internet."""
    peer = request.client.host if request.client else ""
    try:
        trusted = ipaddress.ip_address(peer).is_private or ipaddress.ip_address(peer).is_loopback
    except ValueError:
        trusted = peer in ("testclient", "")
    fwd = request.headers.get("x-forwarded-for", "")
    if trusted and fwd:
        return fwd.split(",")[0].strip()[:64]
    return peer[:64]


# --------------------------------------------------------------------------- rate limits
class RateLimiter:
    """Sliding-window limiter in memory. One process per deployment here; use Redis if you scale out."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window: float = 60.0) -> None:
        if limit <= 0:
            return
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > window:
                q.popleft()
            if len(q) >= limit:
                retry = max(1, int(window - (now - q[0])) + 1)
                raise HTTPException(429, f"Too many attempts. Wait {retry} seconds and try again.",
                                    headers={"Retry-After": str(retry)})
            q.append(now)
            if len(self._hits) > 50_000:  # keep memory bounded under a flood of distinct keys
                for k in [k for k, v in self._hits.items() if not v or now - v[-1] > window][:25_000]:
                    self._hits.pop(k, None)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = RateLimiter()


def limit(key: str, per_minute: int) -> None:
    limiter.hit(key, per_minute)


# --------------------------------------------------------------------------- middleware
class SecurityHeaders(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        size = request.headers.get("content-length")
        cap = (settings.max_upload_mb + 1) * 1024 * 1024
        if size and size.isdigit() and int(size) > cap:
            return JSONResponse({"detail": f"Request too large (max {settings.max_upload_mb} MB)."}, status_code=413)
        response = await call_next(request)
        h = response.headers
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("X-Frame-Options", "DENY")
        h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        h.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
        h.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        if request.url.path.startswith("/api/") and not request.url.path.startswith(("/api/docs", "/api/openapi")):
            h.setdefault("Cache-Control", "no-store")
            h.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        if settings.env == "production":
            h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response


# --------------------------------------------------------------------------- uploads
async def read_upload(file, allowed: tuple[str, ...] = (".csv", ".xlsx", ".xls")) -> bytes:
    """Read an UploadFile with a hard size cap and an extension allow-list."""
    name = (file.filename or "").lower()
    if allowed and not name.endswith(allowed):
        raise HTTPException(415, f"Unsupported file type. Allowed: {', '.join(allowed)}.")
    cap = settings.max_upload_mb * 1024 * 1024
    data = await file.read(cap + 1)
    if len(data) > cap:
        raise HTTPException(413, f"File too large (max {settings.max_upload_mb} MB).")
    return data


# --------------------------------------------------------------------------- startup checks
WEAK_SECRETS = {"", "change-me", "dev-only-change-me", "secret", "changeme"}


def production_problems() -> list[str]:
    if settings.env != "production":
        return []
    out = []
    if settings.secret_key in WEAK_SECRETS or len(settings.secret_key) < 32:
        out.append("KLX_SECRET_KEY must be a random value of at least 32 characters")
    if settings.demo_login:
        out.append("KLX_DEMO_LOGIN must be off in production (one-click sign-in without a password)")
    if any(o.strip() == "*" for o in settings.cors_origins.split(",")):
        out.append("KLX_CORS_ORIGINS must list origins, not *")
    return out


def check_workbook(data: bytes, max_uncompressed_mb: int = 200) -> None:
    """Refuse zip bombs before openpyxl opens an .xlsx (a workbook is a zip of XML files).
    XML entity attacks are blocked by defusedxml, which openpyxl uses automatically when installed."""
    import io
    import zipfile

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            infos = z.infolist()
    except zipfile.BadZipFile as exc:
        raise ValueError("The workbook could not be opened: it is not a valid .xlsx file.") from exc
    total = sum(i.file_size for i in infos)
    if len(infos) > 10_000 or total > max_uncompressed_mb * 1024 * 1024:
        raise ValueError("The workbook is too large once unpacked.")
    if any(i.compress_size and i.file_size / i.compress_size > 200 for i in infos if i.file_size > 1_000_000):
        raise ValueError("The workbook looks malformed (suspicious compression ratio).")
