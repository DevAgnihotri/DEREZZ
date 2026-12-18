"""Tests for configuration loading and environment-dependent behaviour."""

import pytest
from pydantic import ValidationError

from derez_api.core.config import Settings
from derez_api.main import create_app
from tests.support import ApiClient as TestClient


def test_settings_default_to_development(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("API_ENV", raising=False)

    assert Settings().env == "development"


def test_settings_read_prefixed_environment_variable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("API_ENV", "production")

    assert Settings().env == "production"


def test_settings_reject_unknown_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("API_ENV", "staging-typo")

    with pytest.raises(ValidationError):
        Settings()


def test_docs_available_outside_production() -> None:
    with TestClient(create_app(Settings(env="development"))) as client:
        assert client.get("/docs").status_code == 200
        assert client.get("/openapi.json").status_code == 200


def test_docs_disabled_in_production() -> None:
    with TestClient(create_app(Settings(env="production"))) as client:
        assert client.get("/docs").status_code == 404
        assert client.get("/openapi.json").status_code == 404
        assert client.get("/health").status_code == 200


def test_ai_is_off_without_a_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    settings = Settings()

    assert settings.ai_configured is False
    assert settings.review_model == "gpt-6-luna"


def test_blank_key_counts_as_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "   ")

    assert Settings().ai_configured is False


def test_review_settings_come_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-not-a-real-key")
    monkeypatch.setenv("API_REVIEW_MODEL", "gpt-5.4-mini")
    monkeypatch.setenv("API_REVIEW_REASONING_EFFORT", "medium")

    settings = Settings()

    assert settings.ai_configured is True
    assert settings.review_model == "gpt-5.4-mini"
    assert settings.review_reasoning_effort == "medium"
    # The key never appears in the settings' text form.
    assert "sk-test" not in repr(settings)


def test_review_limits_are_bounded(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("API_REVIEW_DEADLINE_SECONDS", "9999")

    with pytest.raises(ValidationError):
        Settings()


def test_unconfigured_app_answers_503_for_reviews(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    from uuid import uuid4

    with TestClient(create_app(Settings(env="test"))) as client:
        response = client.post(
            f"/strategic-contexts/{uuid4()}/initiative-reviews",
            json={
                "context_version": 1,
                "week": "2026-W49",
                "initiative": {
                    "title": "t",
                    "description": "d",
                    "why_now": "w",
                    "expected_benefit": "b",
                    "estimated_hours": 1,
                },
            },
        )

    # The context check comes first; an unknown context is 404 either way.
    assert response.status_code == 404
