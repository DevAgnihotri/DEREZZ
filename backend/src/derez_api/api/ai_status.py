"""Which AI model reviews use, so the web app can name it before a review runs."""

from django.http import HttpRequest
from pydantic import BaseModel, ConfigDict

from derez_api.api.http import services
from derez_api.orchestration.llm import ProviderName


class AiStatusOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    configured: bool
    model: str | None
    provider: ProviderName | None


def ai_status(request: HttpRequest) -> AiStatusOut:
    """Never include the key or anything about it beyond whether one is set."""
    model = services(request).reasoning_model
    if model is None:
        return AiStatusOut(configured=False, model=None, provider=None)
    return AiStatusOut(configured=True, model=model.name, provider=model.provider)


class AiProviderOption(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    provider: ProviderName
    model: str


class AiProvidersOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    default_provider: str | None
    providers: list[AiProviderOption]


def ai_providers(request: HttpRequest) -> AiProvidersOut:
    """List configured selectable providers without exposing credentials."""
    app_services = services(request)
    options = [
        AiProviderOption(id=provider_id, provider=model.provider, model=model.name)
        for provider_id, model in app_services.reasoning_models.items()
    ]
    options.sort(key=lambda option: (option.id != app_services.default_ai_provider, option.id))
    default = app_services.default_ai_provider
    if default not in {option.id for option in options}:
        default = options[0].id if options else None
    return AiProvidersOut(default_provider=default, providers=options)


class AiRoleOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    label: str
    group: str
    description: str


class AiCatalogOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    default_option: str | None
    options: list[AiProviderOption]
    roles: list[AiRoleOut]


_ROLE_METADATA = (
    ("analyst", "Analyst", "Initiative and sort", "Checks evidence, assumptions, and fit."),
    (
        "strategist",
        "Strategist",
        "Initiative and sort",
        "Evaluates strategic alignment and trade-offs.",
    ),
    ("skeptic", "Skeptic", "Initiative and sort", "Challenges risks and weak claims."),
    (
        "synthesize",
        "Synthesizer",
        "Initiative review",
        "Combines specialist findings into a recommendation.",
    ),
    (
        "verifier",
        "Verifier",
        "All reviewed workflows",
        "Checks the draft against evidence and required rules.",
    ),
    ("sorter", "Sorter", "Week plan", "Produces the final ordered week plan."),
    ("estimator", "Estimator", "Week plan", "Estimates work sizes from the available context."),
    (
        "challenge_assessor",
        "Challenge assessor",
        "Reconsideration",
        "Assesses a founder challenge to a review.",
    ),
    (
        "reconsider",
        "Reconsiderer",
        "Reconsideration",
        "Revises or confirms the recommendation after a challenge.",
    ),
)


def ai_catalog(request: HttpRequest) -> AiCatalogOut:
    """Return safe model choices and the complete stable workflow-role catalog."""
    app_services = services(request)
    options = [
        AiProviderOption(id=option.id, provider=option.provider, model=option.model)
        for option in app_services.model_options.values()
    ]
    options.sort(key=lambda option: (option.id != app_services.default_model_option, option.id))
    return AiCatalogOut(
        default_option=app_services.default_model_option,
        options=options,
        roles=[
            AiRoleOut(id=role_id, label=label, group=group, description=description)
            for role_id, label, group, description in _ROLE_METADATA
        ],
    )
