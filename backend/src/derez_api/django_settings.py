"""Minimal Django settings for the JSON-only API."""

from __future__ import annotations

import os
from pathlib import Path


def _load_root_env() -> None:
    """Load root .env into os.environ if not already set (works regardless of how Django starts)."""
    root_env = Path(__file__).resolve().parents[3] / ".env"
    if not root_env.is_file():
        return
    for raw_line in root_env.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        key = key.strip()
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in {'"', "'"}:
            val = val[1:-1]
        if key and key not in os.environ:
            os.environ[key] = val


_load_root_env()

SECRET_KEY = "DEREZZ-api-no-sessions"  # noqa: S105
DEBUG = False
ALLOWED_HOSTS = ["*"]
ROOT_URLCONF = "derez_api.urls"
WSGI_APPLICATION = "derez_api.main.app"
APPEND_SLASH = False
INSTALLED_APPS: list[str] = []
MIDDLEWARE = [
    "derez_api.api.cors.CorsMiddleware",
    "derez_api.api.rate_limit.AiRateLimitMiddleware",
    "derez_api.api.errors.ErrorEnvelopeMiddleware",
]
USE_TZ = True
DEFAULT_CHARSET = "utf-8"
