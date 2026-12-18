"""HTTP tests for POST /strategic-contexts/{id}/initiative-reviews, with a fake model."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from pydantic import BaseModel

from derez_api.core.config import Settings
from derez_api.infrastructure.memory_repository import InMemoryStrategicContextRepository
from derez_api.main import create_app
from derez_api.orchestration.llm import (
    ModelOutputError,
    ModelTimeoutError,
    ModelUnavailableError,
)
from derez_api.orchestration.review.contracts import (
    AnalystFindings,
    RecommendationDraft,
    SkepticFindings,
)
from tests import review_fakes as fx
from tests.conftest import FixedClock, launchpad_details
from tests.review_fakes import FakeModel, Reply
from tests.support import ApiClient as TestClient
from tests.test_capacity_api import BASE, LAUNCHPAD_EXISTING, WEEK, confirmed_context, item

MIGRATION_INITIATIVE: dict[str, Any] = {
    "title": "Backend migration",
    "description": "Move the backend to a new framework.",
    "why_now": "It will be harder later.",
    "expected_benefit": "Ready to scale.",
    "estimated_hours": 10,
    "evidence": "",
}


def app_client(model: FakeModel | None) -> TestClient:
    return TestClient(
        create_app(
            Settings(env="test"),
            strategic_contexts=InMemoryStrategicContextRepository(),
            clock=FixedClock(),
            reasoning_model=model,
        )
    )


@pytest.fixture
def model() -> FakeModel:
    return FakeModel()


@pytest.fixture
def ai(model: FakeModel) -> Iterator[TestClient]:
    with app_client(model) as client:
        yield client


def review(client: TestClient, context: dict[str, Any], **overrides: Any) -> Any:
    body: dict[str, Any] = {
        "context_version": context["version"],
        "week": WEEK,
        "existing": LAUNCHPAD_EXISTING,
        "initiative": MIGRATION_INITIATIVE,
    }
    body.update(overrides)
    return client.post(f"{BASE}/{context['id']}/initiative-reviews", json=body)


def error_code(response: Any) -> str:
    code: str = response.json()["error"]["code"]
    return code


class TestLaunchPad:
    def test_returns_a_labelled_proposal_with_engine_figures(
        self, ai: TestClient, model: FakeModel
    ) -> None:
        context = confirmed_context(ai)

        response = review(ai, context)

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["kind"] == "ai_recommendation"
        assert body["status"] == "proposal"
        assert body["approval_required"] is True
        assert body["disclaimer"].startswith("AI recommendation only.")
        assert body["model"] == "fake-model"
        assert body["context"] == {"id": context["id"], "version": 2}
        figures = body["capacity"]["figures"]
        assert figures["capacity"]["hours"] == 15
        assert figures["proposed_total"]["hours"] == 22
        assert figures["balance_amount"]["hours"] == 7
        assert body["recommendation"]["verdict"] == "DEFER"
        assert set(body["agents"]) == {"analyst", "strategist", "skeptic", "verifier"}
        assert body["validation"]["revisions"] == 0
        assert body["validation"]["checks"]
        assert body["trace"][0] == "prepare_context"
        assert model.roles == ["analyst", "strategist", "skeptic", "synthesize", "verifier"]

    def test_the_model_sees_the_confirmed_context(self, ai: TestClient, model: FakeModel) -> None:
        context = confirmed_context(ai)

        review(ai, context)

        data = model.data_for("analyst")
        assert data["context"]["primary_goal"] == "20 beta users"
        assert data["context"]["constraints"] == ["No paid acquisition before the beta"]
        assert [c["id"] for c in data["existing_commitments"]] == [
            "onboarding",
            "user-interviews",
            "beta-signup",
        ]
        assert data["initiative"]["evidence"] == "not provided"

    def test_reviewing_stores_and_changes_nothing(self, ai: TestClient) -> None:
        context = confirmed_context(ai)

        review(ai, context)

        assert ai.get(f"{BASE}/{context['id']}").json() == context


class TestContextChecksBeforeAnyModelCall:
    def test_unknown_context(self, ai: TestClient, model: FakeModel) -> None:
        response = review(ai, {"id": str(uuid4()), "version": 1})

        assert response.status_code == 404
        assert model.calls == []

    def test_draft_context(self, ai: TestClient, model: FakeModel) -> None:
        draft = ai.post(BASE, json=launchpad_details()).json()

        response = review(ai, draft)

        assert response.status_code == 409
        assert error_code(response) == "context_not_confirmed"
        assert model.calls == []

    def test_stale_version(self, ai: TestClient, model: FakeModel) -> None:
        context = confirmed_context(ai)

        response = review(ai, context, context_version=1)

        assert response.status_code == 409
        assert error_code(response) == "version_conflict"
        assert model.calls == []


class TestInput:
    @pytest.mark.parametrize(
        ("change", "field"),
        [
            ({"title": ""}, "initiative.title"),
            ({"description": "x" * 1001}, "initiative.description"),
            ({"estimated_hours": -1}, "initiative.estimated_hours"),
            ({"surprise": "field"}, "initiative.surprise"),
        ],
    )
    def test_invalid_initiative(
        self, ai: TestClient, model: FakeModel, change: dict[str, Any], field: str
    ) -> None:
        context = confirmed_context(ai)

        response = review(ai, context, initiative={**MIGRATION_INITIATIVE, **change})

        assert response.status_code == 422
        assert field in {f["field"] for f in response.json()["error"]["fields"]}
        assert model.calls == []

    def test_errors_do_not_echo_founder_text(self, ai: TestClient) -> None:
        context = confirmed_context(ai)
        secret = "CONFIDENTIAL-PLAN " * 70

        response = review(ai, context, initiative={**MIGRATION_INITIATIVE, "why_now": secret})

        assert response.status_code == 422
        assert "CONFIDENTIAL" not in response.text

    def test_missing_estimate_is_allowed(self, ai: TestClient, model: FakeModel) -> None:
        context = confirmed_context(ai)
        model.replies.update(fx.scenario_neutral().replies)

        response = review(ai, context, initiative={**MIGRATION_INITIATIVE, "estimated_hours": None})

        assert response.status_code == 200, response.text
        assert response.json()["capacity"]["figures"]["completeness"] == "insufficient"

    def test_existing_overload(self, ai: TestClient, model: FakeModel) -> None:
        context = confirmed_context(ai)
        model.replies.update(fx.scenario_neutral().replies)
        model.replies[AnalystFindings] = [
            fx.analyst(capacity_reading="Already 3 h over.", at_risk_commitment_ids=["a", "b"])
        ]

        response = review(ai, context, existing=[item("a", 10), item("b", 8)])

        assert response.status_code == 200, response.text
        assert response.json()["capacity"]["figures"]["existing_overage"]["hours"] == 3


class TestModelFailures:
    def test_not_configured(self) -> None:
        with app_client(None) as client:
            context = confirmed_context(client)

            response = review(client, context)

        assert response.status_code == 503
        assert error_code(response) == "ai_not_configured"
        assert "GEMINI_API_KEY" in response.json()["error"]["message"]

    @pytest.mark.parametrize(
        ("error", "status", "code"),
        [
            (ModelTimeoutError("t"), 504, "ai_timeout"),
            (
                ModelUnavailableError("The model provider could not be reached."),
                502,
                "ai_unavailable",
            ),
            (ModelOutputError("o"), 502, "ai_output_invalid"),
        ],
    )
    def test_errors_map_to_clear_responses(
        self, model: FakeModel, error: Exception, status: int, code: str
    ) -> None:
        replies: dict[type[BaseModel], list[Reply]] = {SkepticFindings: [error]}
        model.replies.update(replies)
        with app_client(model) as client:
            response = review(client, confirmed_context(client))

        assert response.status_code == status
        assert error_code(response) == code
        assert "recommendation" not in response.json()

    def test_rejected_recommendation_is_not_shown(self, model: FakeModel) -> None:
        model.replies[RecommendationDraft] = [fx.recommendation(capacity_impact="Needs 8 h.")]
        with app_client(model) as client:
            response = review(client, confirmed_context(client))

        assert response.status_code == 502
        assert error_code(response) == "ai_output_invalid"
        assert "Needs 8 h" not in response.text

    def test_proposal_exceeding_capacity_cannot_be_do(self, model: FakeModel) -> None:
        model.replies.update(fx.scenario_neutral().replies)
        model.replies[RecommendationDraft] = [
            fx.recommendation(
                verdict="DO",
                capacity_impact="See the capacity facts.",
                paused_commitment_ids=["onboarding", "user-interviews", "beta-signup"],
            )
        ]
        with app_client(model) as client:
            response = review(
                client,
                confirmed_context(client),
                initiative={**MIGRATION_INITIATIVE, "estimated_hours": 20},
            )

        assert response.status_code == 502
        assert error_code(response) == "ai_output_invalid"

    def test_role_failure_message_names_no_founder_text(self, model: FakeModel) -> None:
        model.replies[AnalystFindings] = [fx.analyst(at_risk_commitment_ids=["ghost"])]
        with app_client(model) as client:
            response = review(client, confirmed_context(client))

        assert response.status_code == 502
        assert "ghost" not in response.text


def test_ai_status_names_the_model(ai: TestClient) -> None:
    response = ai.get("/ai/status")

    assert response.status_code == 200
    assert response.json() == {"configured": True, "model": "fake-model", "provider": "OpenAI"}


def test_ai_status_when_not_configured() -> None:
    with app_client(None) as client:
        response = client.get("/ai/status")

    assert response.json() == {"configured": False, "model": None, "provider": None}
