"""Small per-visitor limit for model-backed endpoints.

There are no accounts yet, so the limit protects the owner's model quota. It applies only
when a trusted deployment proxy supplies ``X-Forwarded-For``. Local development and tests
have no such header and are not grouped together as one visitor. The map is process-local,
so platform rate limiting is still required for a public deployment.
"""

from __future__ import annotations

import json
import threading
import time
from collections import deque
from collections.abc import Callable
from re import compile as regex

from django.http import HttpRequest, HttpResponse

AI_RUNS_PER_WINDOW = 12
AI_WINDOW_SECONDS = 10 * 60
MAX_VISITORS = 5_000
_AI_PATH = regex(
    r"^/strategic-contexts/[^/]+/(?:initiative-reviews(?:/[^/]+/reconsiderations)?|"
    r"week-plans/(?:estimate-guesses|sort))$"
)


class AiRateLimitMiddleware:
    """Refuse the thirteenth model-backed run in ten minutes for one visitor."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def __call__(self, request: HttpRequest) -> HttpResponse:
        visitor = _visitor(request)
        if request.method == "POST" and visitor is not None and _AI_PATH.fullmatch(request.path):
            retry_after = self._take(visitor, time.monotonic())
            if retry_after is not None:
                minutes = max(1, int((retry_after + 59) // 60))
                body = {
                    "error": {
                        "code": "ai_rate_limited",
                        "message": (
                            "You've asked the AI a lot in the last few minutes. "
                            f"Try again in about {minutes} min, or sort the week yourself: "
                            "the totals still work."
                        ),
                        "fields": [],
                    }
                }
                response = HttpResponse(
                    json.dumps(body, separators=(",", ":")),
                    status=429,
                    content_type="application/json",
                )
                response["Retry-After"] = str(max(1, int(retry_after)))
                return response
        return self.get_response(request)

    def _take(self, visitor: str, now: float) -> float | None:
        cutoff = now - AI_WINDOW_SECONDS
        with self._lock:
            hits = self._hits.setdefault(visitor, deque())
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= AI_RUNS_PER_WINDOW:
                return AI_WINDOW_SECONDS - (now - hits[0])
            hits.append(now)
            if len(self._hits) > MAX_VISITORS:
                oldest = next(iter(self._hits))
                if oldest != visitor:
                    self._hits.pop(oldest, None)
            return None


def _visitor(request: HttpRequest) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if not forwarded:
        return None
    first = forwarded.split(",", 1)[0].strip()
    return first or None
