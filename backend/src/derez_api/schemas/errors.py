"""The error envelope every non-2xx JSON response uses."""

from typing import Literal

from pydantic import BaseModel, ConfigDict

ErrorCode = Literal[
    "validation_error",
    "not_found",
    "version_conflict",
    "already_confirmed",
    "context_not_confirmed",
    "http_error",
    "ai_not_configured",
    "ai_unavailable",
    "ai_timeout",
    "ai_output_invalid",
    "review_not_found",
    "challenge_limit",
    "review_busy",
    "decision_recorded",
    "storage_unavailable",
]


class FieldError(BaseModel):
    model_config = ConfigDict(frozen=True)

    field: str
    message: str


class ErrorBody(BaseModel):
    model_config = ConfigDict(frozen=True)

    code: ErrorCode
    message: str
    # Never contains the submitted values, only which field failed and why.
    fields: list[FieldError] = []


class ErrorResponse(BaseModel):
    model_config = ConfigDict(frozen=True)

    error: ErrorBody
