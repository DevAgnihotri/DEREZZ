"""Map request, domain, model and Django failures to the shared JSON envelope."""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable, Sequence
from decimal import Decimal
from typing import Any, cast

from django.http import Http404, HttpRequest, HttpResponse

from derez_api.api.http import RequestValidationError
from derez_api.domain.errors import (
    AlreadyConfirmedError,
    ChallengeLimitError,
    ContextNotConfirmedError,
    ContextNotFoundError,
    DecisionRecordedError,
    ReviewBusyError,
    ReviewNotFoundError,
    RuleViolationError,
    StorageUnavailableError,
    VersionConflictError,
)
from derez_api.orchestration.llm import (
    ModelNotConfiguredError,
    ModelOutputError,
    ModelTimeoutError,
    ModelUnavailableError,
)
from derez_api.orchestration.review.graph import RecommendationRejectedError
from derez_api.schemas.errors import ErrorBody, ErrorCode, ErrorResponse, FieldError

logger = logging.getLogger("derez_api.ai")
_LOCATION_PREFIXES = ("body", "details")
_SAFE_SEGMENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
UNRECOGNISED_FIELD = "(unrecognised field)"
MAX_FIELD_ERRORS = 20
MAX_MESSAGE_LENGTH = 200
_FRIENDLY_MESSAGES = {
    "missing": "This field is required.",
    "string_too_short": "This field is required.",
    "int_type": "Enter a whole number.",
    "int_parsing": "Enter a whole number.",
    "int_from_float": "Enter a whole number.",
    "date_from_datetime_parsing": "Enter a date as YYYY-MM-DD.",
    "date_parsing": "Enter a date as YYYY-MM-DD.",
    "extra_forbidden": "This field is not allowed.",
    "json_invalid": "The request body is not valid JSON.",
    "uuid_parsing": "This is not a valid id.",
    "uuid_type": "This is not a valid id.",
    "multiple_of": "Use quarter hours, for example 1.5 or 2.25.",
    "string_pattern_mismatch": "Use letters, digits, hyphens or underscores.",
}
_LIMIT_MESSAGES = {
    "greater_than_equal": ("ge", "Enter {} or more."),
    "less_than_equal": ("le", "Enter {} or less."),
    "string_too_long": ("max_length", "Use at most {} characters."),
    "too_long": ("max_length", "Enter at most {} items."),
}


def _segment(part: int | str) -> str:
    if isinstance(part, int):
        return str(part)
    return part if _SAFE_SEGMENT.fullmatch(part) else UNRECOGNISED_FIELD


def _field_path(location: Sequence[int | str]) -> str:
    parts = list(location)
    while parts and parts[0] in _LOCATION_PREFIXES:
        parts.pop(0)
    return ".".join(_segment(part) for part in parts) or "body"


def _limit_message(error: dict[str, Any]) -> str | None:
    rule = _LIMIT_MESSAGES.get(str(error.get("type")))
    ctx = error.get("ctx")
    if rule is None or not isinstance(ctx, dict):
        return None
    limit = ctx.get(rule[0])
    if isinstance(limit, bool) or not isinstance(limit, int | float | Decimal):
        return None
    return rule[1].format(limit)


def _message(error: dict[str, Any]) -> str:
    friendly = _FRIENDLY_MESSAGES.get(str(error.get("type"))) or _limit_message(error)
    message = friendly if friendly is not None else str(error.get("msg", "Invalid value."))
    return message[:MAX_MESSAGE_LENGTH]


def _bounded(fields: list[FieldError]) -> list[FieldError]:
    return list(dict.fromkeys(fields))[:MAX_FIELD_ERRORS]


def _envelope(
    status_code: int,
    code: ErrorCode,
    message: str,
    fields: list[FieldError] | None = None,
    *,
    headers: dict[str, str] | None = None,
) -> HttpResponse:
    body = ErrorResponse(error=ErrorBody(code=code, message=message, fields=fields or []))
    response = HttpResponse(
        json.dumps(body.model_dump(mode="json"), separators=(",", ":")),
        status=status_code,
        content_type="application/json",
    )
    for key, value in (headers or {}).items():
        response[key] = value
    return response


def _validation(exc: RequestValidationError) -> HttpResponse:
    fields = [
        FieldError(
            field=_field_path(cast(Sequence[int | str], error.get("loc", ()))),
            message=_message(error),
        )
        for error in exc.errors()
    ]
    return _envelope(422, "validation_error", "Some fields need attention.", _bounded(fields))


def _exception_response(exc: Exception) -> HttpResponse | None:
    if isinstance(exc, RequestValidationError):
        return _validation(exc)
    if isinstance(exc, RuleViolationError):
        return _envelope(
            422,
            "validation_error",
            "Some fields need attention.",
            [FieldError(field=p.field, message=p.message) for p in exc.problems],
        )
    if isinstance(exc, ContextNotFoundError):
        return _envelope(404, "not_found", "This strategic context does not exist.")
    if isinstance(exc, VersionConflictError):
        return _envelope(
            409,
            "version_conflict",
            "This strategic context changed since you loaded it. Reload it and review "
            "the latest version.",
        )
    if isinstance(exc, ContextNotConfirmedError):
        return _envelope(
            409,
            "context_not_confirmed",
            "Confirm this strategic context before assessing commitments against it.",
        )
    if isinstance(exc, AlreadyConfirmedError):
        return _envelope(409, "already_confirmed", "This strategic context is already confirmed.")
    if isinstance(exc, ReviewNotFoundError):
        return _envelope(
            404,
            "review_not_found",
            "This review is no longer available. Reviews are kept only until the API "
            "restarts; run the review again.",
        )
    if isinstance(exc, ChallengeLimitError):
        return _envelope(
            409,
            "challenge_limit",
            f"This review has had its {exc.limit} challenges. Make your decision, or "
            "change your answers and run a new review.",
        )
    if isinstance(exc, ReviewBusyError):
        return _envelope(
            409, "review_busy", "The AI is still reconsidering this review. Wait for it to finish."
        )
    if isinstance(exc, DecisionRecordedError):
        return _envelope(
            409, "decision_recorded", "Your decision for this review is already recorded."
        )
    if isinstance(exc, ModelNotConfiguredError):
        return _envelope(
            503,
            "ai_not_configured",
            "The AI is not configured on this server. Set GEMINI_API_KEY (free tier) or "
            "GROQ_API_KEY for the API and restart it.",
        )
    if isinstance(exc, ModelTimeoutError):
        logger.warning("ai review timed out: %s", exc)
        return _envelope(504, "ai_timeout", "The AI took too long and was stopped. Try again.")
    if isinstance(exc, ModelUnavailableError):
        logger.warning("ai review unavailable: %s", exc)
        return _envelope(502, "ai_unavailable", f"The AI model could not finish. {exc}")
    if isinstance(exc, ModelOutputError):
        if isinstance(exc, RecommendationRejectedError):
            logger.warning("ai review rejected after revision: %d problem(s)", len(exc.problems))
            message = (
                "The AI recommendation failed validation (for example, figures that do "
                "not match the capacity check), so it is not shown. Try again."
            )
        else:
            logger.warning("ai review output invalid: %s", exc)
            message = (
                "The AI model returned an answer that failed validation (for example, a "
                "week that does not fit or figures that do not match), so it is not shown. "
                "Try again."
            )
        return _envelope(502, "ai_output_invalid", message)
    if isinstance(exc, StorageUnavailableError):
        logger.warning("storage unavailable: %r", exc.__cause__)
        return _envelope(
            503,
            "storage_unavailable",
            "Your setup could not be reached right now, and nothing was changed. Try again.",
        )
    if isinstance(exc, Http404):
        return _envelope(404, "http_error", "Not Found")
    return None


class ErrorEnvelopeMiddleware:
    """Turn exceptions and Django-generated 404/405 responses into API envelopes."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        response = self.get_response(request)
        if (
            response.status_code == 404
            and response.get("content-type", "").split(";")[0] != "application/json"
        ):
            return _envelope(404, "http_error", "Not Found")
        if response.status_code == 405:
            headers = {"Allow": response["Allow"]} if response.has_header("Allow") else None
            return _envelope(405, "http_error", "Method Not Allowed", headers=headers)
        return response

    def process_exception(self, _: HttpRequest, exception: Exception) -> HttpResponse | None:
        return _exception_response(exception)
