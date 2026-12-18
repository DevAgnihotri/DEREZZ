"""The OpenAI adapter, with a stand-in client: no network, no key, no cost."""

from types import SimpleNamespace
from typing import Any

import httpx2
import openai
import pytest

from derez_api.infrastructure.openai_model import OpenAIStructuredModel
from derez_api.orchestration.llm import (
    ModelNotConfiguredError,
    ModelOutputError,
    ModelTimeoutError,
    ModelUnavailableError,
)
from derez_api.orchestration.review.contracts import VerifierFindings
from tests import review_fakes as fx

REQUEST = httpx2.Request("POST", "https://api.invalid/v1/responses")


def status_error(
    cls: type[openai.APIStatusError], code: int, body: object = None
) -> openai.APIStatusError:
    return cls("error", response=httpx2.Response(code, request=REQUEST), body=body)


def bare(cls: type[Exception]) -> Exception:
    # These SDK errors need a full completion to construct; only the type matters here.
    return Exception.__new__(cls)


class StubResponses:
    def __init__(self, result: Any) -> None:
        self.result = result
        self.kwargs: dict[str, Any] = {}

    def parse(self, **kwargs: Any) -> Any:
        self.kwargs = kwargs
        if isinstance(self.result, BaseException):
            raise self.result
        return self.result


def response(parsed: Any, status: str = "completed", reason: str | None = None) -> Any:
    return SimpleNamespace(
        output_parsed=parsed,
        status=status,
        incomplete_details=SimpleNamespace(reason=reason) if reason else None,
        usage=SimpleNamespace(input_tokens=100, output_tokens=50),
        model="gpt-test-2026-01-01",
    )


def adapter(result: Any) -> tuple[OpenAIStructuredModel, StubResponses]:
    stub = StubResponses(result)
    model = OpenAIStructuredModel(
        api_key="sk-test-not-a-real-key",
        model="gpt-test",
        reasoning_effort="low",
        max_output_tokens=1234,
        max_retries=1,
        client=SimpleNamespace(responses=stub),  # type: ignore[arg-type]  # a stand-in client
    )
    return model, stub


def generate(model: OpenAIStructuredModel) -> VerifierFindings:
    return model.generate(
        role="verifier",
        instructions="Be careful.",
        data='{"x": 1}',
        output_type=VerifierFindings,
        timeout_seconds=12.5,
    )


def test_sends_a_bounded_unstored_structured_request() -> None:
    expected = fx.verifier()
    model, stub = adapter(response(expected))

    assert generate(model) == expected
    assert model.name == "gpt-test"
    assert stub.kwargs == {
        "model": "gpt-test",
        "instructions": "Be careful.",
        "input": '{"x": 1}',
        "text_format": VerifierFindings,
        "max_output_tokens": 1234,
        "reasoning": {"effort": "low"},
        "store": False,
        "timeout": 12.5,
    }


def test_an_empty_key_is_not_configured() -> None:
    with pytest.raises(ModelNotConfiguredError):
        OpenAIStructuredModel(
            api_key="", model="m", reasoning_effort="low", max_output_tokens=500, max_retries=0
        )


@pytest.mark.parametrize(
    ("error", "expected", "message"),
    [
        (openai.APITimeoutError(request=REQUEST), ModelTimeoutError, "timed out"),
        (status_error(openai.AuthenticationError, 401), ModelUnavailableError, "API key"),
        (status_error(openai.PermissionDeniedError, 403), ModelUnavailableError, "API key"),
        (status_error(openai.RateLimitError, 429), ModelUnavailableError, "rate limiting"),
        (
            status_error(openai.RateLimitError, 429, {"code": "insufficient_quota"}),
            ModelUnavailableError,
            "no API credit",
        ),
        (status_error(openai.NotFoundError, 404), ModelUnavailableError, "API_REVIEW_MODEL"),
        (status_error(openai.BadRequestError, 400), ModelUnavailableError, "Structured Outputs"),
        (status_error(openai.InternalServerError, 500), ModelUnavailableError, "error"),
        (openai.APIConnectionError(request=REQUEST), ModelUnavailableError, "reached"),
        (bare(openai.LengthFinishReasonError), ModelOutputError, "cut off"),
        (bare(openai.ContentFilterFinishReasonError), ModelOutputError, "content filter"),
    ],
)
def test_provider_errors_become_interface_errors(
    error: Exception, expected: type[Exception], message: str
) -> None:
    model, _ = adapter(error)

    with pytest.raises(expected, match=message) as caught:
        generate(model)

    assert "sk-test" not in str(caught.value)


def test_schema_mismatch_is_an_output_error() -> None:
    try:
        VerifierFindings.model_validate({"verdict_supported": "maybe"})
    except Exception as exc:
        validation_error = exc
    model, _ = adapter(validation_error)

    with pytest.raises(ModelOutputError, match="expected schema"):
        generate(model)


def test_incomplete_answer_is_rejected() -> None:
    model, _ = adapter(response(fx.verifier(), status="incomplete", reason="max_output_tokens"))

    with pytest.raises(ModelOutputError, match="incomplete \\(max_output_tokens\\)"):
        generate(model)


def test_refusal_or_empty_answer_is_rejected() -> None:
    model, _ = adapter(response(None))

    with pytest.raises(ModelOutputError, match="no structured answer"):
        generate(model)


def test_logs_carry_no_prompt_or_output(caplog: pytest.LogCaptureFixture) -> None:
    model, _ = adapter(response(fx.verifier()))

    with caplog.at_level("INFO", logger="derez_api.ai"):
        generate(model)

    logged = caplog.text
    assert "role=verifier" in logged
    assert "input_tokens=100" in logged
    assert "Be careful" not in logged
    assert "capacity facts" not in logged
