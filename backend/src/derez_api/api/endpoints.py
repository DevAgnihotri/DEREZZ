"""Complete HTTP contract for routing and OpenAPI."""

from derez_api.api.ai_status import (
    AiCatalogOut,
    AiProvidersOut,
    AiStatusOut,
    ai_catalog,
    ai_providers,
    ai_status,
)
from derez_api.api.capacity import assess_capacity
from derez_api.api.health import health
from derez_api.api.review import (
    get_review_session,
    reconsider_review,
    record_decision,
    review_initiative,
)
from derez_api.api.routing import Endpoint
from derez_api.api.strategic_context import (
    confirm_context,
    create_draft,
    get_context,
    revise_draft,
)
from derez_api.api.week_plan import assess_week_plan, guess_week_estimates, sort_week_plan
from derez_api.schemas.capacity import CapacityAssessmentOut, CapacityAssessmentRequest
from derez_api.schemas.health import HealthResponse
from derez_api.schemas.review import InitiativeReviewOut, InitiativeReviewRequest
from derez_api.schemas.review_session import (
    ChallengeRequest,
    DecisionRequest,
    ReviewSessionOut,
)
from derez_api.schemas.strategic_context import (
    ConfirmationRequest,
    StrategicContextDetailsIn,
    StrategicContextOut,
    StrategicContextUpdate,
)
from derez_api.schemas.week_plan import (
    EstimateGuessesOut,
    WeekPlanAssessmentOut,
    WeekPlanRequest,
    WeekSortOut,
)

CONTEXT_ERRORS = {
    404: "No context with this id.",
    409: "Context state or version differs.",
    422: "Input failed validation.",
}
AI_ERRORS = {
    **CONTEXT_ERRORS,
    502: "The model or its answer failed.",
    503: "No model API key is configured.",
    504: "The model ran out of time.",
}
SESSION_ERRORS = {
    404: "No such context or review.",
    409: "The review state or context version conflicts.",
    422: "Input failed validation.",
}

ENDPOINTS = [
    Endpoint("health", "GET", health, HealthResponse, tags=("health",)),
    Endpoint("ai/status", "GET", ai_status, AiStatusOut, tags=("ai",)),
    Endpoint("ai/providers", "GET", ai_providers, AiProvidersOut, tags=("ai",)),
    Endpoint("ai/catalog", "GET", ai_catalog, AiCatalogOut, tags=("ai",)),
    Endpoint(
        "strategic-contexts",
        "POST",
        create_draft,
        StrategicContextOut,
        StrategicContextDetailsIn,
        201,
        ("strategic context",),
        error_responses={422: "Input failed validation."},
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>",
        "GET",
        get_context,
        StrategicContextOut,
        tags=("strategic context",),
        error_responses={404: "No context with this id.", 422: "Input failed validation."},
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>",
        "PUT",
        revise_draft,
        StrategicContextOut,
        StrategicContextUpdate,
        tags=("strategic context",),
        error_responses=CONTEXT_ERRORS,
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/confirmation",
        "POST",
        confirm_context,
        StrategicContextOut,
        ConfirmationRequest,
        tags=("strategic context",),
        error_responses=CONTEXT_ERRORS,
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/capacity-assessments",
        "POST",
        assess_capacity,
        CapacityAssessmentOut,
        CapacityAssessmentRequest,
        tags=("capacity",),
        error_responses=CONTEXT_ERRORS,
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/initiative-reviews",
        "POST",
        review_initiative,
        InitiativeReviewOut,
        InitiativeReviewRequest,
        tags=("reviews",),
        error_responses=AI_ERRORS,
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/initiative-reviews/<str:review_id>",
        "GET",
        get_review_session,
        ReviewSessionOut,
        tags=("reviews",),
        error_responses={404: "No such context or review.", 422: "Input failed validation."},
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/initiative-reviews/<str:review_id>/reconsiderations",
        "POST",
        reconsider_review,
        ReviewSessionOut,
        ChallengeRequest,
        tags=("reviews",),
        error_responses={
            **SESSION_ERRORS,
            502: "The model or its answer failed.",
            503: "No model API key is configured.",
            504: "The model ran out of time.",
        },
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/initiative-reviews/<str:review_id>/decision",
        "POST",
        record_decision,
        ReviewSessionOut,
        DecisionRequest,
        tags=("reviews",),
        error_responses=SESSION_ERRORS,
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/week-plans/assessment",
        "POST",
        assess_week_plan,
        WeekPlanAssessmentOut,
        WeekPlanRequest,
        tags=("week plans",),
        error_responses=CONTEXT_ERRORS,
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/week-plans/estimate-guesses",
        "POST",
        guess_week_estimates,
        EstimateGuessesOut,
        WeekPlanRequest,
        tags=("week plans",),
        error_responses=AI_ERRORS,
    ),
    Endpoint(
        "strategic-contexts/<str:context_id>/week-plans/sort",
        "POST",
        sort_week_plan,
        WeekSortOut,
        WeekPlanRequest,
        tags=("week plans",),
        error_responses=AI_ERRORS,
    ),
]
