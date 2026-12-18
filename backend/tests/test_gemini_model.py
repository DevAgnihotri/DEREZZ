"""The Gemini adapter and its selection, with a stand-in client: no network, no key, no cost."""

from types import SimpleNamespace
from typing import Any

import pytest
from google.genai import errors, types

from derez_api.core.config import Settings
from derez_api.infrastructure.gemini_model import GeminiStructuredModel
from derez_api.main import _model_from_settings, create_app
from derez_api.orchestration.llm import (
    ModelNotConfiguredError,
    ModelOutputError,
    ModelTimeoutError,
    ModelUnavailableError,
)
from derez_api.orchestration.review.contracts import VerifierFindings
from tests import review_fakes as fx
from tests.support import ApiClient as TestClient

FAKE_GEMINI_KEY = "gemini-test-not-a-real-key"


class StubModels:
    def __init__(self, result: Any) -> None:
        self.result = result
        self.kwargs: dict[str, Any] = {}

    def generate_content(self, **kwargs: Any) -> Any:
        self.kwargs = kwargs
        if isinstance(self.result, BaseException):
            raise self.result
        return self.result


def reply(text: str | None, finish: types.FinishReason = types.FinishReason.STOP) -> Any:
    return SimpleNamespace(
        text=text,
        candidates=[SimpleNamespace(finish_reason=finish)],
        usage_metadata=SimpleNamespace(
            prompt_token_count=150, candidates_token_count=70, thoughts_token_count=30
        ),
        model_version="gemini-3.8-flash-001",
    )


def adapter(result: Any) -> tuple[GeminiStructuredModel, StubModels]:
    stub = StubModels(result)
    model = GeminiStructuredModel(
        api_key=FAKE_GEMINI_KEY,
        model="gemini-3.8-flash",
        reasoning_effort="medium",
        max_output_tokens=2345,
        max_retries=1,
        client=SimpleNamespace(models=stub),
    )
    return model, stub


def generate(model: GeminiStructuredModel) -> VerifierFindings:
    return model.generate(
        role="verifier",
        instructions="Be careful.",
        data='{"x": 1}',
        output_type=VerifierFindings,
        timeout_seconds=12.5,
    )


def test_sends_instructions_schema_and_limits() -> None:
    expected = fx.verifier()
    model, stub = adapter(reply(expected.model_dump_json()))

    assert generate(model) == expected
    assert stub.kwargs["model"] == "gemini-3.8-flash"
    # Founder data travels as the content; our instructions as the system instruction.
    assert stub.kwargs["contents"] == '{"x": 1}'
    config: types.GenerateContentConfig = stub.kwargs["config"]
    assert config.system_instruction == "Be careful."
    assert config.response_mime_type == "application/json"
    assert config.response_json_schema == VerifierFindings.model_json_schema()
    assert config.max_output_tokens == 2345
    assert config.http_options is not None
    assert config.http_options.timeout == 12500
    assert config.http_options.retry_options is not None
    assert config.http_options.retry_options.attempts == 2
    # Overloads are waited out: the first retry comes about 2 s later, growing to 10 s.
    assert config.http_options.retry_options.initial_delay == 2.0
    assert config.http_options.retry_options.max_delay == 10.0
    # A missed deadline (504) is not retried: the same deadline would only be missed again.
    assert 504 not in (config.http_options.retry_options.http_status_codes or [])
    assert 503 in (config.http_options.retry_options.http_status_codes or [])
    # The effort setting reaches Gemini as its thinking level.
    assert config.thinking_config is not None
    assert config.thinking_config.thinking_level == types.ThinkingLevel.MEDIUM


@pytest.mark.parametrize(
    ("model_id", "effort", "level"),
    [
        ("gemini-3.8-flash", "high", types.ThinkingLevel.HIGH),
        ("gemini-3.5-flash-lite", "low", types.ThinkingLevel.LOW),
        ("gemini-3.8-flash", "none", types.ThinkingLevel.MINIMAL),
        ("gemini-2.5-flash", "high", None),
    ],
)
def test_effort_becomes_a_thinking_level(model_id: str, effort: Any, level: Any) -> None:
    stub = StubModels(reply(fx.verifier().model_dump_json()))
    model = GeminiStructuredModel(
        api_key=FAKE_GEMINI_KEY,
        model=model_id,
        reasoning_effort=effort,
        max_output_tokens=1000,
        max_retries=0,
        client=SimpleNamespace(models=stub),
    )
    generate(model)
    config: types.GenerateContentConfig = stub.kwargs["config"]
    if level is None:
        assert config.thinking_config is None
    else:
        assert config.thinking_config is not None
        assert config.thinking_config.thinking_level == level


def test_a_gemini_prefix_on_the_model_id_is_dropped() -> None:
    stub = StubModels(reply(fx.verifier().model_dump_json()))
    model = GeminiStructuredModel(
        api_key=FAKE_GEMINI_KEY,
        model="gemini/gemini-3.8-flash",
        reasoning_effort="medium",
        max_output_tokens=1000,
        max_retries=0,
        client=SimpleNamespace(models=stub),
    )
    generate(model)
    assert model.name == "gemini-3.8-flash"
    assert stub.kwargs["model"] == "gemini-3.8-flash"


def test_an_empty_key_is_not_configured() -> None:
    with pytest.raises(ModelNotConfiguredError):
        GeminiStructuredModel(
            api_key="",
            model="gemini-3.8-flash",
            reasoning_effort="medium",
            max_output_tokens=1000,
            max_retries=1,
        )


def client_error(code: int) -> errors.ClientError:
    return errors.ClientError(code, {"error": {"message": "no", "status": "X"}})


class TransportTimeoutError(Exception):
    pass


@pytest.mark.parametrize(
    ("raised", "expected", "fragment"),
    [
        (client_error(401), ModelUnavailableError, "GEMINI_API_KEY"),
        (client_error(403), ModelUnavailableError, "GEMINI_API_KEY"),
        (client_error(429), ModelUnavailableError, "rate limiting"),
        (client_error(404), ModelUnavailableError, "AI_MODEL"),
        (client_error(400), ModelUnavailableError, "JSON schema"),
        (client_error(408), ModelTimeoutError, "timed out"),
        (
            errors.ServerError(503, {"error": {"message": "down"}}),
            ModelUnavailableError,
            "overloaded",
        ),
        (errors.ServerError(500, {"error": {"message": "down"}}), ModelUnavailableError, "server"),
        (errors.ServerError(504, {"error": {"message": "late"}}), ModelTimeoutError, "13 seconds"),
        (TransportTimeoutError(), ModelTimeoutError, "timed out"),
        (ConnectionError(), ModelUnavailableError, "reached"),
    ],
)
def test_provider_errors_become_interface_errors(
    raised: BaseException, expected: type[Exception], fragment: str
) -> None:
    model, _ = adapter(raised)
    with pytest.raises(expected, match=fragment) as caught:
        generate(model)
    assert FAKE_GEMINI_KEY not in str(caught.value)


@pytest.mark.parametrize(
    ("answer", "message"),
    [
        (reply("{}", types.FinishReason.MAX_TOKENS), "cut off"),
        (reply("{}", types.FinishReason.SAFETY), "safety"),
        (reply(None), "no structured answer"),
        (reply('{"verdict_supported": true}'), "did not match"),
        (reply("not json"), "did not match"),
    ],
)
def test_unusable_answers_are_output_errors(answer: Any, message: str) -> None:
    model, _ = adapter(answer)
    with pytest.raises(ModelOutputError, match=message):
        generate(model)


def test_logs_carry_no_prompt_or_output(caplog: pytest.LogCaptureFixture) -> None:
    model, _ = adapter(reply(fx.verifier().model_dump_json()))

    with caplog.at_level("INFO", logger="derez_api.ai"):
        generate(model)

    logged = caplog.text
    assert "role=verifier provider=gemini" in logged
    assert "provider_model=gemini-3.8-flash-001" in logged
    # Thinking tokens are billed as output, so they are counted with it.
    assert "input_tokens=150 output_tokens=100" in logged
    assert "Be careful" not in logged
    assert FAKE_GEMINI_KEY not in logged


# Selection


def test_gemini_is_selected_explicitly(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", " Gemini ")
    monkeypatch.setenv("GEMINI_API_KEY", FAKE_GEMINI_KEY)

    settings = Settings()

    assert (settings.provider, settings.model, settings.ai_configured) == (
        "gemini",
        "gemini-3.5-flash-lite",
        True,
    )
    assert FAKE_GEMINI_KEY not in repr(settings)
    assert isinstance(_model_from_settings(settings), GeminiStructuredModel)


def test_a_gemini_key_alone_selects_the_free_tier_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AI_PROVIDER", raising=False)
    monkeypatch.delenv("AI_MODEL", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", FAKE_GEMINI_KEY)
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_not_a_real_key")

    settings = Settings()

    assert (settings.provider, settings.model) == ("gemini", "gemini-3.5-flash-lite")


def test_gemini_without_its_key_never_falls_back(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_not_a_real_key")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-not-a-real-key")

    settings = Settings()

    assert settings.ai_configured is False
    assert _model_from_settings(settings) is None


def test_ai_model_chooses_another_gemini(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("AI_MODEL", "gemini-3.8-flash")
    assert Settings().model == "gemini-3.8-flash"


def test_ai_status_names_gemini() -> None:
    model, _ = adapter(reply(None))

    with TestClient(create_app(Settings(env="test"), reasoning_model=model)) as client:
        response = client.get("/ai/status")

    assert response.json() == {
        "configured": True,
        "model": "gemini-3.8-flash",
        "provider": "Gemini",
    }
