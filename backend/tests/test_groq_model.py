"""The Groq adapter and provider selection, with stand-in clients: no network, no key, no cost."""

import inspect
from types import SimpleNamespace
from typing import Any

import httpx2
import openai
import pytest
from pydantic import BaseModel

import derez_api.orchestration.review.contracts as review_contracts
import derez_api.orchestration.week_plan.contracts as week_contracts
from derez_api.core.config import Settings
from derez_api.infrastructure.groq_model import (
    GROQ_BASE_URL,
    GroqStructuredModel,
    response_format,
)
from derez_api.infrastructure.openai_model import OpenAIStructuredModel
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

FAKE_GROQ_KEY = "gsk_test_not_a_real_key"
FAKE_OPENAI_KEY = "sk-test-not-a-real-key"
REQUEST = httpx2.Request("POST", "https://api.invalid/openai/v1/chat/completions")
# conftest.py clears every AI variable before each test; tests set what they need.


def status_error(
    cls: type[openai.APIStatusError], code: int, body: object = None
) -> openai.APIStatusError:
    return cls("error", response=httpx2.Response(code, request=REQUEST), body=body)


class StubCompletions:
    def __init__(self, result: Any) -> None:
        self.result = result
        self.kwargs: dict[str, Any] = {}

    def create(self, **kwargs: Any) -> Any:
        self.kwargs = kwargs
        if isinstance(self.result, BaseException):
            raise self.result
        return self.result


def completion(content: str | None, finish_reason: str = "stop", *, choices: bool = True) -> Any:
    choice = SimpleNamespace(finish_reason=finish_reason, message=SimpleNamespace(content=content))
    return SimpleNamespace(
        choices=[choice] if choices else [],
        usage=SimpleNamespace(prompt_tokens=120, completion_tokens=60),
        model="openai/gpt-oss-120b",
    )


def adapter(result: Any, effort: str = "low") -> tuple[GroqStructuredModel, StubCompletions]:
    stub = StubCompletions(result)
    model = GroqStructuredModel(
        api_key=FAKE_GROQ_KEY,
        model="openai/gpt-oss-120b",
        reasoning_effort=effort,  # type: ignore[arg-type]  # parametrised below
        max_output_tokens=1234,
        max_retries=1,
        client=SimpleNamespace(chat=SimpleNamespace(completions=stub)),  # type: ignore[arg-type]
    )
    return model, stub


def generate(model: GroqStructuredModel) -> VerifierFindings:
    return model.generate(
        role="verifier",
        instructions="Be careful.",
        data='{"x": 1}',
        output_type=VerifierFindings,
        timeout_seconds=12.5,
    )


# The adapter


def test_sends_a_bounded_strict_schema_request() -> None:
    expected = fx.verifier()
    model, stub = adapter(completion(expected.model_dump_json()))

    assert generate(model) == expected
    assert (model.name, model.provider) == ("openai/gpt-oss-120b", "Groq")
    assert stub.kwargs == {
        "model": "openai/gpt-oss-120b",
        "messages": [
            {"role": "system", "content": "Be careful."},
            {"role": "user", "content": '{"x": 1}'},
        ],
        "response_format": response_format(VerifierFindings),
        "max_completion_tokens": 1234,
        "reasoning_effort": "low",
        "timeout": 12.5,
        "extra_body": {"include_reasoning": False},
    }
    json_schema = stub.kwargs["response_format"]["json_schema"]
    assert json_schema["strict"] is True
    assert json_schema["name"] == "VerifierFindings"
    assert json_schema["schema"]["additionalProperties"] is False


def test_effort_none_becomes_low() -> None:
    model, stub = adapter(completion(fx.verifier().model_dump_json()), effort="none")

    generate(model)

    assert stub.kwargs["reasoning_effort"] == "low"


def test_the_real_client_points_at_groq() -> None:
    model = GroqStructuredModel(
        api_key=FAKE_GROQ_KEY,
        model="openai/gpt-oss-120b",
        reasoning_effort="low",
        max_output_tokens=500,
        max_retries=1,
    )

    client = model._client  # the base URL is the point of this test
    assert str(client.base_url).rstrip("/") == GROQ_BASE_URL
    assert client.max_retries == 1


def test_an_empty_key_is_not_configured() -> None:
    with pytest.raises(ModelNotConfiguredError, match="GROQ_API_KEY"):
        GroqStructuredModel(
            api_key="", model="m", reasoning_effort="low", max_output_tokens=500, max_retries=0
        )


@pytest.mark.parametrize(
    ("error", "expected", "message"),
    [
        (openai.APITimeoutError(request=REQUEST), ModelTimeoutError, "timed out"),
        (status_error(openai.AuthenticationError, 401), ModelUnavailableError, "GROQ_API_KEY"),
        (status_error(openai.PermissionDeniedError, 403), ModelUnavailableError, "GROQ_API_KEY"),
        (status_error(openai.RateLimitError, 429), ModelUnavailableError, "rate limiting"),
        (status_error(openai.NotFoundError, 404), ModelUnavailableError, "AI_MODEL"),
        (status_error(openai.BadRequestError, 400), ModelUnavailableError, "JSON Schema"),
        (
            status_error(openai.BadRequestError, 400, {"code": "json_validate_failed"}),
            ModelOutputError,
            "expected schema",
        ),
        (status_error(openai.InternalServerError, 500), ModelUnavailableError, "error"),
        (status_error(openai.APIStatusError, 413), ModelUnavailableError, "per minute"),
        (openai.APIConnectionError(request=REQUEST), ModelUnavailableError, "reached"),
    ],
)
def test_provider_errors_become_interface_errors(
    error: Exception, expected: type[Exception], message: str
) -> None:
    model, _ = adapter(error)

    with pytest.raises(expected, match=message) as caught:
        generate(model)

    assert FAKE_GROQ_KEY not in str(caught.value)


@pytest.mark.parametrize(
    ("reply", "message"),
    [
        (completion('{"verdict_supported": "maybe"}'), "expected schema"),
        (completion("not json"), "expected schema"),
        (completion(fx.verifier().model_dump_json(), "length"), "cut off"),
        (completion(fx.verifier().model_dump_json(), "content_filter"), "content filter"),
        (completion(None), "no structured answer"),
        (completion("", choices=False), "no structured answer"),
    ],
)
def test_unusable_answers_are_output_errors(reply: Any, message: str) -> None:
    model, _ = adapter(reply)

    with pytest.raises(ModelOutputError, match=message):
        generate(model)


def test_logs_carry_no_prompt_or_output(caplog: pytest.LogCaptureFixture) -> None:
    model, _ = adapter(completion(fx.verifier().model_dump_json()))

    with caplog.at_level("INFO", logger="derez_api.ai"):
        generate(model)

    logged = caplog.text
    assert "role=verifier provider=groq" in logged
    assert "input_tokens=120 output_tokens=60" in logged
    assert "Be careful" not in logged
    assert FAKE_GROQ_KEY not in logged


def contract_types() -> list[type[BaseModel]]:
    return [
        cls
        for module in (review_contracts, week_contracts)
        for cls in vars(module).values()
        if inspect.isclass(cls) and issubclass(cls, BaseModel) and cls.__module__ == module.__name__
    ]


def test_every_contract_schema_uses_only_keywords_groq_strict_mode_documents() -> None:
    # Groq's strict mode documents objects, arrays, enums, anyOf and $defs/$ref. Length
    # and size limits are enforced by Pydantic after the call, not in the schema.
    allowed = {
        "$defs",
        "$ref",
        "additionalProperties",
        "anyOf",
        "description",
        "enum",
        "items",
        "properties",
        "required",
        "title",
        "type",
    }
    found: set[str] = set()

    def walk(node: object, parent: str | None = None) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                if parent not in ("properties", "$defs"):
                    found.add(key)
                walk(value, key)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    types = contract_types()
    assert types
    for output_type in types:
        walk(response_format(output_type)["json_schema"]["schema"])
    assert found <= allowed, found - allowed


# Provider selection


def test_groq_is_selected_explicitly(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", " Groq ")
    monkeypatch.setenv("GROQ_API_KEY", FAKE_GROQ_KEY)

    settings = Settings()

    assert (settings.provider, settings.model, settings.ai_configured) == (
        "groq",
        "openai/gpt-oss-120b",
        True,
    )
    assert FAKE_GROQ_KEY not in repr(settings)
    assert isinstance(_model_from_settings(settings), GroqStructuredModel)


def test_ai_model_overrides_the_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "groq")
    monkeypatch.setenv("AI_MODEL", "openai/gpt-oss-20b")
    monkeypatch.setenv("GROQ_API_KEY", FAKE_GROQ_KEY)

    model = _model_from_settings(Settings())

    assert model is not None
    assert model.name == "openai/gpt-oss-20b"


def test_groq_without_its_key_never_falls_back_to_openai(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "groq")
    monkeypatch.setenv("OPENAI_API_KEY", FAKE_OPENAI_KEY)

    settings = Settings()

    assert settings.ai_configured is False
    assert settings.api_key is None
    assert _model_from_settings(settings) is None


def test_a_groq_key_alone_selects_groq(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_API_KEY", FAKE_GROQ_KEY)
    monkeypatch.setenv("OPENAI_API_KEY", FAKE_OPENAI_KEY)

    assert Settings().provider == "groq"


def test_openai_stays_available(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "openai")
    monkeypatch.setenv("GROQ_API_KEY", FAKE_GROQ_KEY)
    monkeypatch.setenv("OPENAI_API_KEY", FAKE_OPENAI_KEY)
    monkeypatch.setenv("API_REVIEW_MODEL", "gpt-5.4-mini")

    settings = Settings()
    model = _model_from_settings(settings)

    assert isinstance(model, OpenAIStructuredModel)
    assert (model.name, model.provider) == ("gpt-5.4-mini", "OpenAI")


def test_openai_without_its_key_never_uses_groq(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "openai")
    monkeypatch.setenv("GROQ_API_KEY", FAKE_GROQ_KEY)

    assert _model_from_settings(Settings()) is None


def test_an_unknown_provider_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "anthropic")

    with pytest.raises(ValueError, match="AI_PROVIDER"):
        Settings()


def test_ai_status_names_groq() -> None:
    model, _ = adapter(completion(None))

    with TestClient(create_app(Settings(env="test"), reasoning_model=model)) as client:
        response = client.get("/ai/status")

    assert response.json() == {
        "configured": True,
        "model": "openai/gpt-oss-120b",
        "provider": "Groq",
    }
