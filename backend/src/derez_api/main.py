"""Django WSGI application factory.

Run locally with::

    gunicorn derez_api.main:app --workers 1 --threads 8 --timeout 300
"""

from __future__ import annotations

import os
from collections.abc import Iterable
from datetime import UTC, datetime
from types import MappingProxyType
from typing import Literal
from wsgiref.types import StartResponse, WSGIEnvironment

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "derez_api.django_settings")

from django.core.wsgi import get_wsgi_application

from derez_api.api.dependencies import Clock, ModelOption, ReviewLimits, Services
from derez_api.api.http import DOCS_ENVIRON_KEY, SERVICES_ENVIRON_KEY
from derez_api.core.config import AiProvider, Settings, get_settings
from derez_api.core.log_redaction import install_access_log_redaction
from derez_api.core.logging_setup import configure_logging
from derez_api.domain.repository import StrategicContextRepository
from derez_api.infrastructure.blob_store import (
    BlobReviewStore,
    BlobStrategicContextRepository,
    VercelBlobClient,
)
from derez_api.infrastructure.gemini_model import GeminiStructuredModel
from derez_api.infrastructure.groq_model import GroqStructuredModel
from derez_api.infrastructure.memory_repository import InMemoryStrategicContextRepository
from derez_api.infrastructure.openai_compatible_model import (
    CloudflareStructuredModel,
    OpenRouterStructuredModel,
)
from derez_api.infrastructure.openai_model import OpenAIStructuredModel
from derez_api.infrastructure.review_store import InMemoryReviewStore
from derez_api.orchestration.llm import StructuredModel
from derez_api.orchestration.review.session import ReviewStore

FROM_SETTINGS: Literal["from_settings"] = "from_settings"


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _model_from_settings(
    settings: Settings, provider: AiProvider | None = None
) -> StructuredModel | None:
    selected = provider or settings.provider
    api_key = settings.api_key_for(selected)
    if api_key is None:
        return None
    model = settings.model_for(selected)
    if selected == "gemini":
        return GeminiStructuredModel(
            api_key=api_key,
            model=model,
            reasoning_effort=settings.review_reasoning_effort,
            max_output_tokens=settings.review_max_output_tokens,
            max_retries=settings.review_max_retries,
            backup_models=settings.backup_models_for(selected),
        )
    model_class: type[GroqStructuredModel] | type[OpenAIStructuredModel] = (
        GroqStructuredModel if selected == "groq" else OpenAIStructuredModel
    )
    return model_class(
        api_key=api_key,
        model=model,
        reasoning_effort=settings.review_reasoning_effort,
        max_output_tokens=settings.review_max_output_tokens,
        max_retries=settings.review_max_retries,
    )


def _models_from_settings(settings: Settings) -> dict[str, StructuredModel]:
    models: dict[str, StructuredModel] = {}
    providers: tuple[AiProvider, ...] = ("groq", "gemini", "openai")
    for provider in providers:
        model = _model_from_settings(settings, provider)
        if model is not None:
            models[provider] = model
    return models


def _model_options_from_settings(
    settings: Settings,
    provider_models: dict[str, StructuredModel],
) -> dict[str, ModelOption]:
    options: dict[str, ModelOption] = {}

    def add(provider_id: str, model: StructuredModel) -> None:
        option_id = f"{provider_id}:{model.name}"
        options[option_id] = ModelOption(
            id=option_id,
            provider=model.provider,
            model=model.name,
            adapter=model,
        )

    for provider_id, model in provider_models.items():
        add(provider_id, model)

    openrouter_key = settings.openrouter_api_key_value
    if openrouter_key is not None:
        for model_name in settings.configured_openrouter_models:
            add(
                "openrouter",
                OpenRouterStructuredModel(
                    api_key=openrouter_key,
                    model=model_name,
                    reasoning_effort=settings.review_reasoning_effort,
                    max_output_tokens=settings.review_max_output_tokens,
                    max_retries=settings.review_max_retries,
                ),
            )

    cloudflare_token = settings.cloudflare_api_token_value
    cloudflare_account = settings.cloudflare_account_id_value
    if cloudflare_token is not None and cloudflare_account is not None:
        for model_name in settings.configured_cloudflare_models:
            add(
                "cloudflare",
                CloudflareStructuredModel(
                    api_token=cloudflare_token,
                    account_id=cloudflare_account,
                    model=model_name,
                    reasoning_effort=settings.review_reasoning_effort,
                    max_output_tokens=settings.review_max_output_tokens,
                    max_retries=settings.review_max_retries,
                ),
            )
    return options


def _stores_from_settings(
    settings: Settings,
) -> tuple[StrategicContextRepository, ReviewStore]:
    if settings.storage == "blob":
        client = VercelBlobClient()
        return BlobStrategicContextRepository(client), BlobReviewStore(client)
    return InMemoryStrategicContextRepository(), InMemoryReviewStore()


class Application:
    """Callable WSGI application with independently mutable wired services."""

    def __init__(self, app_services: Services, *, docs_enabled: bool) -> None:
        self.services = app_services
        self.docs_enabled = docs_enabled
        self._handler = get_wsgi_application()

    def __call__(self, environ: WSGIEnvironment, start_response: StartResponse) -> Iterable[bytes]:
        environ[SERVICES_ENVIRON_KEY] = self.services
        environ[DOCS_ENVIRON_KEY] = self.docs_enabled
        return self._handler(environ, start_response)


def create_app(
    settings: Settings | None = None,
    *,
    strategic_contexts: StrategicContextRepository | None = None,
    clock: Clock | None = None,
    reasoning_model: StructuredModel | Literal["from_settings"] | None = FROM_SETTINGS,
    reviews: ReviewStore | None = None,
) -> Application:
    """Build an independently wired WSGI application for deployment or tests."""
    resolved = settings or get_settings()
    configure_logging(resolved.log_level)
    default_contexts, default_reviews = _stores_from_settings(resolved)
    configured_models = _models_from_settings(resolved) if reasoning_model == FROM_SETTINGS else {}
    configured_options = (
        _model_options_from_settings(resolved, configured_models)
        if reasoning_model == FROM_SETTINGS
        else {}
    )
    default_model = (
        configured_models.get(resolved.provider)
        if reasoning_model == FROM_SETTINGS
        else reasoning_model
    )
    default_option = (
        f"{resolved.provider}:{default_model.name}" if default_model is not None else None
    )
    if default_option not in configured_options:
        default_option = None
    app_services = Services(
        strategic_contexts=strategic_contexts or default_contexts,
        reviews=reviews or default_reviews,
        clock=clock or _utc_now,
        reasoning_model=default_model,
        reasoning_models=MappingProxyType(configured_models),
        default_ai_provider=resolved.provider if default_model is not None else None,
        model_options=MappingProxyType(configured_options),
        default_model_option=default_option,
        review_limits=ReviewLimits(
            call_timeout_seconds=resolved.review_call_timeout_seconds,
            deadline_seconds=resolved.review_deadline_seconds,
            model_attempts=resolved.review_max_retries + 1,
        ),
    )
    install_access_log_redaction()
    return Application(app_services, docs_enabled=resolved.docs_enabled)


app = create_app()
