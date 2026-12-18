"""Shared pytest fixtures."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from derez_api.core.config import Settings
from derez_api.infrastructure.memory_repository import InMemoryStrategicContextRepository
from derez_api.main import create_app
from tests.support import ApiClient as TestClient

# Every variable that selects or unlocks a model. Cleared for each test, so a key or
# provider in the developer's shell can never change a result or reach a real model.
AI_ENV = (
    "AI_PROVIDER",
    "AI_MODEL",
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "OPENAI_API_KEY",
    "OPENROUTER_API_KEY",
    "OPENROUTER_MODELS",
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_MODELS",
    "GROQ_MODEL",
    "GEMINI_MODEL",
    "API_REVIEW_MODEL",
)


@pytest.fixture(autouse=True)
def _no_ai_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in AI_ENV:
        monkeypatch.delenv(name, raising=False)


# A fixed "now" so date rules (deadline in the past, five-year horizon) are deterministic.
FIXED_NOW = datetime(2026, 12, 3, 9, 0, tzinfo=UTC)


class FixedClock:
    """A controllable clock: tests advance it to see ``updated_at`` change."""

    def __init__(self, now: datetime = FIXED_NOW) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now

    def advance(self, delta: timedelta) -> None:
        self.now += delta


@pytest.fixture
def clock() -> FixedClock:
    return FixedClock()


@pytest.fixture
def client(clock: FixedClock) -> Iterator[TestClient]:
    app = create_app(
        Settings(env="test"),
        strategic_contexts=InMemoryStrategicContextRepository(),
        clock=clock,
        # Never a real model, even if OPENAI_API_KEY is set in the shell.
        reasoning_model=None,
    )
    with TestClient(app) as test_client:
        yield test_client


def launchpad_details(**overrides: Any) -> dict[str, Any]:
    """The synthetic LaunchPad AI demo scenario as an API request body."""
    body: dict[str, Any] = {
        "company_name": "LaunchPad AI",
        "product_description": "An onboarding assistant for B2B SaaS trials.",
        "stage": "pre_seed",
        "team_size": 2,
        "primary_goal": "20 beta users",
        "goal_baseline": "6 beta users",
        "putting_off": "Calling the trial users who dropped off; it feels awkward.",
        "booked": ["Investor call on Tuesday", "Part-time job Thursday and Friday"],
        "week_deadlines": ["Demo for the pilot team on Friday"],
        "goal_deadline": "2027-03-31",
        "secondary_goals": ["Publish a public changelog"],
        "weekly_capacity_hours": 15,
        "constraints": ["No paid acquisition before the beta"],
    }
    body.update(overrides)
    return body
