"""``StructuredModel`` backed by the OpenAI Responses API with Structured Outputs.

The SDK turns the Pydantic output type into a strict JSON schema, and parses and
validates the reply against it. Every failure becomes one of the interface's errors, with
a message that contains neither founder text nor the key. Nothing is stored at OpenAI
(``store=False``), and prompts and outputs are never logged: only the role, the configured
and provider-reported model, the outcome, token counts and duration. Each call is also
counted against the active run (``core/ai_metrics.py``).
"""

import logging
import time
from dataclasses import dataclass

import openai
from openai import OpenAI
from pydantic import ValidationError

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


@dataclass(slots=True)
class _Usage:
    """What the provider reported about one call, filled in as soon as it answers."""

    provider_model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None


class OpenAIStructuredModel:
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
            raise ModelNotConfiguredError("OPENAI_API_KEY is not set.")
        self._model = model
        self._effort: ReasoningEffort = reasoning_effort
        self._max_output_tokens = max_output_tokens
        # Tests pass a stand-in client; the real one gets bounded retries.
        self._client = client or OpenAI(api_key=api_key, max_retries=max_retries)

    @property
    def name(self) -> str:
        return self._model

    @property
    def provider(self) -> ProviderName:
        return "OpenAI"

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
            "ai call role=%s model=%s provider_model=%s outcome=%s input_tokens=%s "
            "output_tokens=%s seconds=%.1f",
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
            response = self._client.responses.parse(
                model=self._model,
                instructions=instructions,
                input=data,
                text_format=output_type,
                max_output_tokens=self._max_output_tokens,
                reasoning={"effort": self._effort},
                store=False,
                timeout=timeout_seconds,
            )
        except openai.APITimeoutError:
            raise ModelTimeoutError(f"The {role} call timed out.") from None
        except (openai.AuthenticationError, openai.PermissionDeniedError):
            raise ModelUnavailableError(
                "The model provider rejected the API key. Check OPENAI_API_KEY and that the "
                "account has API access."
            ) from None
        except openai.RateLimitError as exc:
            # The account's own limits, so the cause can be diagnosed. Headers only: they
            # carry no key, prompt or founder text.
            headers = exc.response.headers
            logger.warning(
                "ai rate limited role=%s model=%s code=%s limit_requests=%s "
                "remaining_requests=%s limit_tokens=%s remaining_tokens=%s",
                role,
                self._model,
                exc.code,
                headers.get("x-ratelimit-limit-requests", "?"),
                headers.get("x-ratelimit-remaining-requests", "?"),
                headers.get("x-ratelimit-limit-tokens", "?"),
                headers.get("x-ratelimit-remaining-tokens", "?"),
            )
            # OpenAI uses 429 for two different problems: no credit, or too many requests.
            if exc.code == "insufficient_quota":
                raise ModelUnavailableError(
                    "The OpenAI account has no API credit available (insufficient_quota). "
                    "Check billing and usage limits for the account that owns OPENAI_API_KEY."
                ) from None
            raise ModelUnavailableError(
                "The model provider is rate limiting requests. Wait a minute and try again."
            ) from None
        except openai.NotFoundError:
            raise ModelUnavailableError(
                f'The model "{self._model}" was not found. Check AI_MODEL (or API_REVIEW_MODEL).'
            ) from None
        except openai.BadRequestError:
            raise ModelUnavailableError(
                f'The model provider rejected the request for "{self._model}". Check that '
                "AI_MODEL (or API_REVIEW_MODEL) supports Structured Outputs."
            ) from None
        except openai.LengthFinishReasonError:
            raise ModelOutputError(f"The {role} answer was cut off before it finished.") from None
        except openai.ContentFilterFinishReasonError:
            raise ModelOutputError(f"The {role} answer was stopped by a content filter.") from None
        except ValidationError:
            raise ModelOutputError(
                f"The {role} answer did not match the expected schema."
            ) from None
        except openai.APIConnectionError:
            raise ModelUnavailableError("The model provider could not be reached.") from None
        except openai.OpenAIError:
            raise ModelUnavailableError("The model provider returned an error.") from None

        usage.provider_model = response.model or None
        if response.usage is not None:
            usage.input_tokens = response.usage.input_tokens
            usage.output_tokens = response.usage.output_tokens
        if response.status == "incomplete":
            reason = response.incomplete_details.reason if response.incomplete_details else None
            raise ModelOutputError(f"The {role} answer was incomplete ({reason or 'unknown'}).")
        parsed = response.output_parsed
        if not isinstance(parsed, output_type):
            # A refusal or an empty answer: there is nothing to validate.
            raise ModelOutputError(f"The {role} call returned no structured answer.")
        return parsed
