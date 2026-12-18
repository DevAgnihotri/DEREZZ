"""Structured chat adapters for server-configured OpenAI-compatible providers."""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Any, Literal, cast

import openai
from openai import OpenAI
from openai.lib._pydantic import to_strict_json_schema
from openai.types.chat import ChatCompletionMessageParam
from pydantic import BaseModel, ValidationError

from derez_api.core.ai_metrics import CallRecord, outcome_of, record_call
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

logger = logging.getLogger("derez_api.ai")

OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
CLOUDFLARE_BASE_URL = "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1"

SchemaStyle = Literal["openai", "cloudflare"]


@dataclass(slots=True)
class _Usage:
    provider_model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None


class OpenAICompatibleStructuredModel:
    """A strict, validated adapter for one allowlisted OpenAI-compatible model."""

    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        provider: ProviderName,
        base_url: str,
        schema_style: SchemaStyle,
        max_output_tokens: int,
        max_retries: int,
        client: OpenAI | None = None,
    ) -> None:
        if not api_key:
            raise ModelNotConfiguredError(f"{provider} credentials are not set.")
        self._model = model
        self._provider = provider
        self._provider_log = provider.lower()
        self._schema_style = schema_style
        self._max_output_tokens = max_output_tokens
        self._client = client or OpenAI(
            api_key=api_key,
            base_url=base_url,
            max_retries=max_retries,
        )

    @property
    def name(self) -> str:
        return self._model

    @property
    def provider(self) -> ProviderName:
        return self._provider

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
            result = self._generate(role, instructions, data, output_type, timeout_seconds, usage)
        except ModelError as exc:
            self._record(role, started, usage, ok=False, outcome=outcome_of(exc))
            raise
        self._record(role, started, usage, ok=True, outcome="ok")
        return result

    def _response_format(self, output_type: type[BaseModel]) -> dict[str, Any]:
        schema = to_strict_json_schema(output_type)
        if self._schema_style == "cloudflare":
            return {"type": "json_schema", "json_schema": schema}
        return {
            "type": "json_schema",
            "json_schema": {
                "name": output_type.__name__,
                "schema": schema,
                "strict": True,
            },
        }

    def _generate(
        self,
        role: str,
        instructions: str,
        data: str,
        output_type: type[OutputT],
        timeout_seconds: float,
        usage: _Usage,
    ) -> OutputT:
        messages: list[ChatCompletionMessageParam] = [
            {"role": "system", "content": instructions},
            {"role": "user", "content": data},
        ]
        try:
            response = self._client.chat.completions.create(
                model=self._model,
                messages=messages,
                response_format=cast(Any, self._response_format(output_type)),
                max_tokens=self._max_output_tokens,
                timeout=timeout_seconds,
            )
        except openai.APITimeoutError:
            raise ModelTimeoutError(f"The {role} call timed out.") from None
        except (openai.AuthenticationError, openai.PermissionDeniedError):
            raise ModelUnavailableError(
                f"{self._provider} rejected its server-side credentials."
            ) from None
        except openai.RateLimitError:
            logger.warning(
                "ai rate limited role=%s provider=%s model=%s",
                role,
                self._provider_log,
                self._model,
            )
            raise ModelUnavailableError(
                f"{self._provider} is rate limiting requests. Wait and try again."
            ) from None
        except openai.NotFoundError:
            raise ModelUnavailableError(
                f'{self._provider} has no configured model "{self._model}".'
            ) from None
        except openai.BadRequestError:
            raise ModelUnavailableError(
                f'{self._provider} rejected the structured request for "{self._model}".'
            ) from None
        except openai.APIConnectionError:
            raise ModelUnavailableError(f"{self._provider} could not be reached.") from None
        except openai.APIStatusError as exc:
            if exc.status_code >= 500:
                message = f"{self._provider} returned a server error. Try again."
            else:
                message = f"{self._provider} returned an error."
            raise ModelUnavailableError(message) from None
        except openai.OpenAIError:
            raise ModelUnavailableError(f"{self._provider} returned an error.") from None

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
            raise ModelOutputError(f"The {role} call returned no structured answer.")
        try:
            return output_type.model_validate_json(content)
        except ValidationError:
            raise ModelOutputError(
                f"The {role} answer did not match the expected schema."
            ) from None

    def _record(
        self,
        role: str,
        started: float,
        usage: _Usage,
        *,
        ok: bool,
        outcome: str,
    ) -> None:
        seconds = time.monotonic() - started
        record_call(
            CallRecord(
                role=role,
                seconds=seconds,
                ok=ok,
                model=self._model,
                provider_model=usage.provider_model,
                input_tokens=usage.input_tokens,
                output_tokens=usage.output_tokens,
            )
        )
        logger.info(
            "ai call role=%s provider=%s model=%s provider_model=%s outcome=%s "
            "input_tokens=%s output_tokens=%s seconds=%.1f",
            role,
            self._provider_log,
            self._model,
            usage.provider_model or "?",
            outcome,
            "?" if usage.input_tokens is None else usage.input_tokens,
            "?" if usage.output_tokens is None else usage.output_tokens,
            seconds,
        )


class OpenRouterStructuredModel(OpenAICompatibleStructuredModel):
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
        del reasoning_effort
        super().__init__(
            api_key=api_key,
            model=model,
            provider="OpenRouter",
            base_url=OPENROUTER_BASE_URL,
            schema_style="openai",
            max_output_tokens=max_output_tokens,
            max_retries=max_retries,
            client=client,
        )


class CloudflareStructuredModel(OpenAICompatibleStructuredModel):
    def __init__(
        self,
        *,
        api_token: str,
        account_id: str,
        model: str,
        reasoning_effort: ReasoningEffort,
        max_output_tokens: int,
        max_retries: int,
        client: OpenAI | None = None,
    ) -> None:
        del reasoning_effort
        if not account_id:
            raise ModelNotConfiguredError("CLOUDFLARE_ACCOUNT_ID is not set.")
        super().__init__(
            api_key=api_token,
            model=model,
            provider="Cloudflare",
            base_url=CLOUDFLARE_BASE_URL.format(account_id=account_id),
            schema_style="cloudflare",
            max_output_tokens=max_output_tokens,
            max_retries=max_retries,
            client=client,
        )
