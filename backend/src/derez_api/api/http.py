"""Shared JSON, UUID and Pydantic handling for Django API views."""

from __future__ import annotations

import json
from uuid import UUID

from django.http import HttpRequest, HttpResponse
from pydantic import BaseModel, ValidationError
from pydantic_core import from_json

from derez_api.api.dependencies import Services
from derez_api.infrastructure.routed_model import ROLE_NAME_SET, RoutedStructuredModel
from derez_api.orchestration.llm import ModelNotConfiguredError, StructuredModel

SERVICES_ENVIRON_KEY = "derez.services"
DOCS_ENVIRON_KEY = "derez.docs_enabled"


class RequestValidationError(Exception):
    """Pydantic-compatible request validation failure."""

    def __init__(self, errors: list[dict[str, object]]) -> None:
        super().__init__("Request validation failed")
        self._errors = errors

    def errors(self) -> list[dict[str, object]]:
        return self._errors


def services(request: HttpRequest) -> Services:
    value = request.META.get(SERVICES_ENVIRON_KEY)
    if not isinstance(value, Services):
        raise RuntimeError("Application services were not provided in the WSGI environ")
    return value


def parse_uuid(value: str, field: str) -> UUID:
    try:
        return UUID(value)
    except (ValueError, AttributeError) as exc:
        raise RequestValidationError(
            [
                {
                    "type": "uuid_parsing",
                    "loc": ("path", field),
                    "msg": "Input should be a valid UUID",
                }
            ]
        ) from exc


def parse_json[ModelT: BaseModel](request: HttpRequest, model: type[ModelT]) -> ModelT:
    try:
        data = from_json(request.body)
    except (ValueError, TypeError) as exc:
        raise RequestValidationError(
            [{"type": "json_invalid", "loc": ("body",), "msg": "Invalid JSON"}]
        ) from exc
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        raise RequestValidationError([dict(error) for error in exc.errors()]) from exc


def json_response(model: BaseModel, *, status: int = 200) -> HttpResponse:
    return HttpResponse(
        json.dumps(model.model_dump(mode="json"), separators=(",", ":")),
        status=status,
        content_type="application/json",
    )


def _header_error(header: str, error_type: str, message: str) -> RequestValidationError:
    return RequestValidationError([{"type": error_type, "loc": ("header", header), "msg": message}])


def _parse_ai_routes(raw: str) -> dict[str, str]:
    if len(raw) > 4096:
        raise _header_error(
            "x-ai-routes", "string_too_long", "Header must be at most 4096 characters."
        )

    def object_pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
        result: dict[str, object] = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate key")
            result[key] = value
        return result

    try:
        value = json.loads(raw, object_pairs_hook=object_pairs)
    except (json.JSONDecodeError, ValueError) as exc:
        raise _header_error(
            "x-ai-routes", "json_invalid", "Header must be a valid JSON object."
        ) from exc
    if not isinstance(value, dict):
        raise _header_error("x-ai-routes", "dict_type", "Header must be a JSON object.")
    if not all(isinstance(key, str) and isinstance(item, str) for key, item in value.items()):
        raise _header_error(
            "x-ai-routes", "string_type", "Every role and option id must be a string."
        )
    return value


def selected_ai_model(request: HttpRequest, app_services: Services) -> StructuredModel:
    """Return the server-built default, provider, or per-role model selection."""
    raw_provider = request.headers.get("x-ai-provider")
    raw_routes = request.headers.get("x-ai-routes")
    if raw_provider is not None and raw_routes is not None:
        raise _header_error(
            "x-ai-routes",
            "value_error",
            "X-AI-Routes and X-AI-Provider cannot be sent together.",
        )

    if raw_routes is not None:
        if app_services.reasoning_model is None:
            raise ModelNotConfiguredError("No AI provider key is set.")
        selections = _parse_ai_routes(raw_routes)
        unknown_roles = sorted(set(selections) - ROLE_NAME_SET)
        if unknown_roles:
            raise _header_error(
                "x-ai-routes",
                "literal_error",
                f"Unknown AI role: {unknown_roles[0]}.",
            )
        unknown_options = sorted(set(selections.values()) - app_services.model_options.keys())
        if unknown_options:
            raise _header_error(
                "x-ai-routes",
                "literal_error",
                f"Unknown AI option id: {unknown_options[0]}.",
            )
        routes = {
            role: app_services.model_options[option_id].adapter
            for role, option_id in selections.items()
        }
        return RoutedStructuredModel(app_services.reasoning_model, routes)

    if raw_provider is None or not raw_provider.strip():
        if app_services.reasoning_model is None:
            raise ModelNotConfiguredError("No AI provider key is set.")
        return app_services.reasoning_model
    provider = raw_provider.strip().lower()
    if provider not in {"groq", "gemini"}:
        raise _header_error("x-ai-provider", "literal_error", "Choose groq or gemini.")
    model = app_services.reasoning_models.get(provider)
    if model is None:
        raise ModelNotConfiguredError(f"No {provider} API key is set.")
    return model
