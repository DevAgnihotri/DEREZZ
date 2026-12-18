"""A busy Gemini model hands the call to a backup Gemini model (ADR-038).

Stand-in client only: no network, no key, no cost.
"""

from types import SimpleNamespace
from typing import Any

import pytest
from google.genai import errors, types

from derez_api.core.ai_metrics import answered_by, metered_run
from derez_api.core.config import Settings
from derez_api.infrastructure.gemini_model import GeminiStructuredModel
from derez_api.main import _model_from_settings
from derez_api.orchestration.llm import ModelUnavailableError
from derez_api.orchestration.review.contracts import VerifierFindings
from tests import review_fakes as fx
from tests.test_gemini_model import FAKE_GEMINI_KEY, reply

MAIN = "gemini-3.5-flash-lite"
BACKUP = "gemini-3.6-flash"


def overloaded() -> errors.ServerError:
    return errors.ServerError(503, {"error": {"message": "high demand"}})


def quota_used() -> errors.ClientError:
    return errors.ClientError(429, {"error": {"message": "quota", "status": "RESOURCE_EXHAUSTED"}})


class PerModel:
    """Answers per model id; records every request in order."""

    def __init__(self, results: dict[str, Any]) -> None:
        self.results = results
        self.calls: list[tuple[str, types.GenerateContentConfig]] = []

    def generate_content(self, **kwargs: Any) -> Any:
        self.calls.append((kwargs["model"], kwargs["config"]))
        result = self.results[kwargs["model"]]
        if isinstance(result, BaseException):
            raise result
        return result


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def team(
    results: dict[str, Any], *, backups: tuple[str, ...] = (BACKUP,), clock: Clock | None = None
) -> tuple[GeminiStructuredModel, PerModel]:
    stub = PerModel(results)
    model = GeminiStructuredModel(
        api_key=FAKE_GEMINI_KEY,
        model=MAIN,
        reasoning_effort="medium",
        max_output_tokens=2000,
        max_retries=3,
        backup_models=backups,
        client=SimpleNamespace(models=stub),
        clock=clock or Clock(),
    )
    return model, stub


def ask(model: GeminiStructuredModel) -> VerifierFindings:
    return model.generate(
        role="verifier",
        instructions="Check.",
        data="{}",
        output_type=VerifierFindings,
        timeout_seconds=30,
    )


def good() -> Any:
    return reply(fx.verifier().model_dump_json())


def attempts(config: types.GenerateContentConfig) -> int | None:
    assert config.http_options is not None and config.http_options.retry_options is not None
    return config.http_options.retry_options.attempts


def thinking(config: types.GenerateContentConfig) -> types.ThinkingLevel | None:
    assert config.thinking_config is not None
    return config.thinking_config.thinking_level


@pytest.mark.parametrize("busy", [overloaded(), quota_used()], ids=["503", "429"])
def test_a_busy_main_model_hands_the_call_to_the_backup(busy: Exception) -> None:
    model, stub = team({MAIN: busy, BACKUP: good()})

    with metered_run("week_sort", model.name) as run:
        assert ask(model) == fx.verifier()

    (main, main_config), (backup, backup_config) = stub.calls
    assert (main, backup) == (MAIN, BACKUP)
    # One quick retry on the busy model, then the backup with the full retries.
    assert attempts(main_config) == 2
    assert attempts(backup_config) == 4
    # The backup thinks less, so the hand-over saves time instead of costing it.
    assert thinking(main_config) == types.ThinkingLevel.MEDIUM
    assert thinking(backup_config) == types.ThinkingLevel.LOW
    # The founder is told which model answered.
    assert run.models_used == [BACKUP]
    assert answered_by(run, model.name) == BACKUP


def test_a_busy_model_is_skipped_for_a_minute_then_tried_again() -> None:
    clock = Clock()
    model, stub = team({MAIN: overloaded(), BACKUP: good()}, clock=clock)
    ask(model)

    clock.now += 30
    ask(model)
    assert [m for m, _ in stub.calls] == [MAIN, BACKUP, BACKUP]

    clock.now += 31
    stub.results[MAIN] = good()
    ask(model)
    assert [m for m, _ in stub.calls][-1] == MAIN


def test_when_every_model_is_busy_the_founder_hears_it_is_overloaded() -> None:
    model, stub = team({MAIN: overloaded(), BACKUP: overloaded()})

    with pytest.raises(ModelUnavailableError, match="overloaded"):
        ask(model)
    assert [m for m, _ in stub.calls] == [MAIN, BACKUP]


def test_a_backup_that_does_not_exist_does_not_hide_the_overload() -> None:
    missing = errors.ClientError(404, {"error": {"message": "no such model", "status": "X"}})
    model, _ = team({MAIN: overloaded(), BACKUP: missing})

    with pytest.raises(ModelUnavailableError, match="overloaded"):
        ask(model)


@pytest.mark.parametrize(
    "error",
    [
        errors.ServerError(500, {"error": {"message": "bug"}}),
        errors.ClientError(403, {"error": {"message": "key", "status": "X"}}),
    ],
    ids=["500", "403"],
)
def test_only_busy_answers_reach_the_backup(error: Exception) -> None:
    model, stub = team({MAIN: error, BACKUP: good()})

    with pytest.raises(ModelUnavailableError):
        ask(model)
    assert [m for m, _ in stub.calls] == [MAIN]


def test_without_backups_the_main_model_keeps_its_full_retries() -> None:
    model, stub = team({MAIN: overloaded()}, backups=())

    with pytest.raises(ModelUnavailableError, match="overloaded"):
        ask(model)
    ((_, config),) = stub.calls
    assert attempts(config) == 4


def test_answered_by_names_the_configured_model_when_nothing_was_recorded() -> None:
    with metered_run("week_sort", MAIN) as run:
        pass
    assert answered_by(run, MAIN) == MAIN


# Settings


@pytest.fixture
def gemini_env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    for name in ("AI_PROVIDER", "AI_MODEL", "AI_BACKUP_MODELS", "GROQ_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", FAKE_GEMINI_KEY)
    return monkeypatch


def test_gemini_has_a_backup_by_default(gemini_env: pytest.MonkeyPatch) -> None:
    settings = Settings()
    assert settings.backup_models == (BACKUP,)
    built = _model_from_settings(settings)
    assert isinstance(built, GeminiStructuredModel)
    assert built.backup_models == (BACKUP,)


def test_backups_can_be_listed_or_turned_off(gemini_env: pytest.MonkeyPatch) -> None:
    gemini_env.setenv("AI_BACKUP_MODELS", " gemini-3.8-flash, gemini/gemini-3.6-flash ,")
    assert Settings().backup_models == ("gemini-3.8-flash", "gemini/gemini-3.6-flash")

    gemini_env.setenv("AI_BACKUP_MODELS", "")
    assert Settings().backup_models == ()


def test_the_main_model_is_never_its_own_backup(gemini_env: pytest.MonkeyPatch) -> None:
    gemini_env.setenv("AI_MODEL", BACKUP)
    assert Settings().backup_models == ()


def test_other_providers_have_no_backup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "groq")
    monkeypatch.setenv("AI_BACKUP_MODELS", BACKUP)
    assert Settings().backup_models == ()
