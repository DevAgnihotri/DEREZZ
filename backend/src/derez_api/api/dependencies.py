"""Application services wired by ``create_app`` and carried in the WSGI environ."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime

from derez_api.domain.repository import StrategicContextRepository
from derez_api.orchestration.llm import ProviderName, StructuredModel
from derez_api.orchestration.review.session import ReviewStore

Clock = Callable[[], datetime]


@dataclass(frozen=True, slots=True)
class ReviewLimits:
    call_timeout_seconds: float
    deadline_seconds: float
    # One Monday Sort step, retry included. Kept below the web client's wait.
    plan_deadline_seconds: float = 80.0
    model_attempts: int = 2


@dataclass(frozen=True, slots=True)
class ModelOption:
    """One opaque, server-built model choice and its safe public metadata."""

    id: str
    provider: ProviderName
    model: str
    adapter: StructuredModel


@dataclass(frozen=True, slots=True)
class Services:
    """Everything API views need that is not part of the request itself."""

    strategic_contexts: StrategicContextRepository
    reviews: ReviewStore
    clock: Clock
    # Default model keeps test injection and no-header clients backward compatible.
    reasoning_model: StructuredModel | None = None
    # Every configured provider stays server-side; browser requests send only an
    # allowlisted provider id, never a key or arbitrary model name.
    reasoning_models: Mapping[str, StructuredModel] = field(default_factory=dict)
    default_ai_provider: str | None = None
    model_options: Mapping[str, ModelOption] = field(default_factory=dict)
    default_model_option: str | None = None
    review_limits: ReviewLimits = ReviewLimits(call_timeout_seconds=40.0, deadline_seconds=150.0)
