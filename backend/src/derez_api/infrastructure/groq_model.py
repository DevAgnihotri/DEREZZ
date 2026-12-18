"""``StructuredModel`` backed by Groq's OpenAI-compatible Chat Completions API.

Groq serves open-weight models such as ``openai/gpt-oss-120b``. The request carries the
output type as a strict JSON schema (``strict: true``), which Groq enforces with
constrained decoding. The reply is still parsed and validated here with Pydantic, so
rules the schema cannot express (lengths, list sizes, cross-field checks) hold exactly as
they do for OpenAI. Every failure becomes one of the interface's errors, with a message
that contains neither founder text nor the key. Prompts and outputs are never logged:
only the role, the configured and provider-reported model, the outcome, token counts and
duration. Each call is counted against the active run (``core/ai_metrics.py``).

This adapter only ever talks to Groq. If Groq fails, the error goes to the founder; it
never retries the call with another provider (ADR-028).
"""

import logging
import time
from dataclasses import dataclass
from typing import Literal

import openai
from openai import OpenAI
from openai.lib._pydantic import to_strict_json_schema
from openai.types.chat import ChatCompletionMessageParam
from openai.types.shared_params import ResponseFormatJSONSchema
from pydantic import BaseModel, ValidationError

from derez_api.core.ai_metrics import AI_LOGGER, CallRecord, outcome_of, record_call
from derez_api.core.config import ReasoningEffort
from derez_api.orchestration.llm import (
    ModelError,
    ModelNotConfiguredError,
    ModelOutputError,
    ModelTimeoutError,
    ModelUnavailableError,
    OutputT,
    ProviderName,
)

logger = logging.getLogger(AI_LOGGER)

GROQ_BASE_URL = "https://api.groq.com/openai/v1"

GroqEffort = Literal["low", "medium", "high"]
# gpt-oss on Groq takes low, medium or high; "none" maps to the lightest.
_EFFORT: dict[ReasoningEffort, GroqEffort] = {
    "none": "low",
    "low": "low",
    "medium": "medium",
    "high": "high",
}


@dataclass(slots=True)
class _Usage:
    """What the provider reported about one call, filled in as soon as it answers."""

    provider_model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None


def response_format(output_type: type[BaseModel]) -> ResponseFormatJSONSchema:
    """The strict JSON schema request for one output type.

    The same conversion the OpenAI SDK uses for Structured Outputs: every property
    required, ``additionalProperties: false``, nested types under ``$defs``.
    """
    return {
        "type": "json_schema",
        "json_schema": {
            "name": output_type.__name__,
            "schema": to_strict_json_schema(output_type),
            "strict": True,
        },
    }


class GroqStructuredModel:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        reasoning_effort: ReasoningEffort,
        max_output_tokens: int,
        max_retries: int,
        client: OpenAI | None = None,
    ) -> None:
        if not api_key:
            raise ModelNotConfiguredError("GROQ_API_KEY is not set.")
        self._model = model
        self._effort: GroqEffort = _EFFORT[reasoning_effort]
        self._max_output_tokens = max_output_tokens
        # Tests pass a stand-in client; the real one points at Groq with bounded retries.
        self._client = client or OpenAI(
            api_key=api_key, base_url=GROQ_BASE_URL, max_retries=max_retries
        )

    @property
    def name(self) -> str:
        return self._model

    @property
    def provider(self) -> ProviderName:
        return "Groq"

    def generate(
        self,
        *,
        role: str,
        instructions: str,
        data: str,
        output_type: type[OutputT],
        timeout_seconds: float,
    ) -> OutputT:
        started = time.monotonic()
        usage = _Usage()
        try:
            parsed = self._generate(role, instructions, data, output_type, timeout_seconds, usage)
        except ModelError as exc:
            self._record(role, started, usage, ok=False, outcome=outcome_of(exc))
            raise
        self._record(role, started, usage, ok=True, outcome="ok")
        return parsed

    def _record(self, role: str, started: float, usage: _Usage, *, ok: bool, outcome: str) -> None:
        seconds = time.monotonic() - started
        record_call(
            CallRecord(
                role=role,
                seconds=seconds,
                ok=ok,
                provider_model=usage.provider_model,
                input_tokens=usage.input_tokens,
                output_tokens=usage.output_tokens,
            )
        )
        logger.info(
            "ai call role=%s provider=groq model=%s provider_model=%s outcome=%s "
            "input_tokens=%s output_tokens=%s seconds=%.1f",
            role,
            self._model,
            usage.provider_model or "?",
            outcome,
            "?" if usage.input_tokens is None else usage.input_tokens,
            "?" if usage.output_tokens is None else usage.output_tokens,
            seconds,
        )

    def _generate(
        self,
        role: str,
        instructions: str,
        data: str,
        output_type: type[OutputT],
        timeout_seconds: float,
        usage: _Usage,
    ) -> OutputT:
        try:
            messages: list[ChatCompletionMessageParam] = [
                {"role": "system", "content": instructions},
                {"role": "user", "content": data},
            ]
            response = self._client.chat.completions.create(
                model=self._model,
                messages=messages,
                response_format=response_format(output_type),
                max_completion_tokens=self._max_output_tokens,
                reasoning_effort=self._effort,
                timeout=timeout_seconds,
                # The reasoning text is not used, so it is not sent back.
                extra_body={"include_reasoning": False},
            )
        except openai.APITimeoutError:
            raise ModelTimeoutError(f"The {role} call timed out.") from None
        except (openai.AuthenticationError, openai.PermissionDeniedError):
            raise ModelUnavailableError(
                "Groq rejected the API key. Check GROQ_API_KEY and that the key is active."
            ) from None
        except openai.RateLimitError as exc:
            # Headers only: they carry no key, prompt or founder text.
            headers = exc.response.headers
            logger.warning(
                "ai rate limited role=%s provider=groq model=%s code=%s limit_requests=%s "
                "remaining_requests=%s limit_tokens=%s remaining_tokens=%s retry_after=%s",
                role,
                self._model,
                exc.code,
                headers.get("x-ratelimit-limit-requests", "?"),
                headers.get("x-ratelimit-remaining-requests", "?"),
                headers.get("x-ratelimit-limit-tokens", "?"),
                headers.get("x-ratelimit-remaining-tokens", "?"),
                headers.get("retry-after", "?"),
            )
            raise ModelUnavailableError(
                "Groq is rate limiting requests (its limits are per minute and per day). "
                "Wait a minute and try again."
            ) from None
        except openai.NotFoundError:
            raise ModelUnavailableError(
                f'Groq has no model "{self._model}". Check AI_MODEL.'
            ) from None
        except openai.BadRequestError as exc:
            if exc.code == "json_validate_failed":
                raise ModelOutputError(
                    f"The {role} answer did not match the expected schema."
                ) from None
            raise ModelUnavailableError(
                f'Groq rejected the request for "{self._model}". Check that AI_MODEL '
                "supports strict JSON Schema output."
            ) from None
        except openai.APIStatusError as exc:
            if exc.status_code == 413:
                # Groq sizes a request against the per-minute token limit; the free tier's
                # is small enough that one deep agent call can exceed it on its own.
                logger.warning(
                    "ai request too large role=%s provider=groq model=%s",
                    role,
                    self._model,
                )
                raise ModelUnavailableError(
                    "The request is larger than Groq allows per minute on this plan. Use a "
                    "provider or plan with a higher token limit, or lower "
                    "API_REVIEW_MAX_OUTPUT_TOKENS."
                ) from None
            raise ModelUnavailableError("Groq returned an error.") from None
        except openai.APIConnectionError:
            raise ModelUnavailableError("Groq could not be reached.") from None
        except openai.OpenAIError:
            raise ModelUnavailableError("Groq returned an error.") from None

        usage.provider_model = response.model or None
        if response.usage is not None:
            usage.input_tokens = response.usage.prompt_tokens
            usage.output_tokens = response.usage.completion_tokens
        if not response.choices:
            raise ModelOutputError(f"The {role} call returned no structured answer.")
        choice = response.choices[0]
        if choice.finish_reason == "length":
            raise ModelOutputError(f"The {role} answer was cut off before it finished.")
        if choice.finish_reason == "content_filter":
            raise ModelOutputError(f"The {role} answer was stopped by a content filter.")
        content = choice.message.content
        if not content:
            # A refusal or an empty answer: there is nothing to validate.
            raise ModelOutputError(f"The {role} call returned no structured answer.")
        try:
            return output_type.model_validate_json(content)
        except ValidationError:
            raise ModelOutputError(
                f"The {role} answer did not match the expected schema."
            ) from None
