"""``StructuredModel`` backed by Google's Gemini API (``google-genai``).

The request carries the output type as a JSON schema (``response_json_schema``) with a
JSON response type, and the reply is validated here with Pydantic, so the same rules hold
as for Groq and OpenAI. The effort setting becomes Gemini's thinking level; the thinking
is not requested back. A 504 means the answer missed the call's deadline and becomes a
timeout, not a vague server error. Every failure becomes one of the interface's errors, with a
message that contains neither founder text nor the key. Prompts and outputs are never
logged: only the role, the configured and provider-reported model, the outcome, token
counts and duration. Each call is counted against the active run.

This adapter only ever talks to Gemini; it never retries a call with another provider
(ADR-028, ADR-031). Within Gemini, a model that answers "busy" (503 overload, or 429 when
its per-model free-tier quota is used up) hands the call to the next configured backup
model after one short retry, and is skipped for a minute (ADR-038). Each call records the
model that answered, so the founder is told which one it was.
"""

import logging
import math
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from google import genai
from google.genai import errors, types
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

_CUT_OFF = {types.FinishReason.MAX_TOKENS}

# The effort setting becomes Gemini's thinking level: less thinking answers sooner, which
# matters because each call has a hard deadline (the SDK sends it as X-Server-Timeout).
_THINKING_LEVELS: dict[str, types.ThinkingLevel] = {
    "none": types.ThinkingLevel.MINIMAL,
    "low": types.ThinkingLevel.LOW,
    "medium": types.ThinkingLevel.MEDIUM,
    "high": types.ThinkingLevel.HIGH,
}
# Retried by the SDK. 504 is left out on purpose: Gemini sends it when the answer missed
# the call's deadline, and a second try with the same deadline only doubles the wait.
_RETRIED_STATUS_CODES = [408, 429, 500, 502, 503]
_RETRY_FIRST_WAIT_SECONDS = 2.0
_RETRY_LONGEST_WAIT_SECONDS = 10.0
# A model with a backup gets one quick retry: waiting out an overload costs far more time
# than asking another model.
_ATTEMPTS_BEFORE_BACKUP = 2
# How long a model that answered "busy" is skipped in favour of its backup.
_BUSY_SECONDS = 60.0
# Backups think less, so the hand-over does not cost the time it was meant to save.
_BACKUP_THINKING = types.ThinkingLevel.LOW
_BLOCKED = {
    types.FinishReason.SAFETY,
    types.FinishReason.BLOCKLIST,
    types.FinishReason.PROHIBITED_CONTENT,
    types.FinishReason.SPII,
    types.FinishReason.RECITATION,
}


class _BusyError(Exception):
    """This model is overloaded or out of quota; a backup may answer instead."""

    def __init__(self, error: ModelError) -> None:
        super().__init__(str(error))
        self.error = error


@dataclass(slots=True)
class _Usage:
    model: str | None = None
    provider_model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None


def response_schema(output_type: type[BaseModel]) -> dict[str, Any]:
    """The JSON schema Gemini is asked to follow; Pydantic re-checks every rule."""
    return output_type.model_json_schema()


class GeminiStructuredModel:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        reasoning_effort: ReasoningEffort,
        max_output_tokens: int,
        max_retries: int,
        backup_models: Sequence[str] = (),
        client: Any | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if not api_key:
            raise ModelNotConfiguredError("GEMINI_API_KEY is not set.")
        # "gemini/gemini-3.8-flash" is how several tools spell it; Gemini wants the bare id.
        self._model = model.removeprefix("gemini/")
        backups = (b.removeprefix("gemini/") for b in backup_models)
        self._models = tuple(dict.fromkeys((self._model, *backups)))
        self._effort = reasoning_effort
        self._max_output_tokens = max_output_tokens
        self._max_retries = max_retries
        # Tests pass a stand-in client with ``models.generate_content``.
        self._client = client or genai.Client(api_key=api_key)
        self._clock = clock
        # Shared by the requests one server instance handles: a busy model stays skipped
        # for every founder, not just the one who met the overload.
        self._busy_until: dict[str, float] = {}

    @property
    def name(self) -> str:
        return self._model

    @property
    def provider(self) -> ProviderName:
        return "Gemini"

    @property
    def backup_models(self) -> tuple[str, ...]:
        return self._models[1:]

    def _thinking(self, model: str, *, backup: bool) -> types.ThinkingLevel | None:
        # Gemini 1.x and 2.x take a token budget instead of a level; leave them to decide.
        if model.startswith(("gemini-1", "gemini-2")):
            return None
        level = _THINKING_LEVELS[self._effort]
        if backup and self._effort in ("medium", "high"):
            return _BACKUP_THINKING
        return level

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
                model=usage.model,
                provider_model=usage.provider_model,
                input_tokens=usage.input_tokens,
                output_tokens=usage.output_tokens,
            )
        )
        logger.info(
            "ai call role=%s provider=gemini model=%s provider_model=%s outcome=%s "
            "input_tokens=%s output_tokens=%s seconds=%.1f",
            role,
            usage.model or self._model,
            usage.provider_model or "?",
            outcome,
            "?" if usage.input_tokens is None else usage.input_tokens,
            "?" if usage.output_tokens is None else usage.output_tokens,
            seconds,
        )

    def _config(
        self,
        instructions: str,
        output_type: type[BaseModel],
        timeout_seconds: float,
        *,
        thinking: types.ThinkingLevel | None,
        attempts: int,
    ) -> types.GenerateContentConfig:
        return types.GenerateContentConfig(
            system_instruction=instructions,
            response_mime_type="application/json",
            response_json_schema=response_schema(output_type),
            max_output_tokens=self._max_output_tokens,
            thinking_config=(
                None if thinking is None else types.ThinkingConfig(thinking_level=thinking)
            ),
            http_options=types.HttpOptions(
                timeout=int(timeout_seconds * 1000),
                retry_options=types.HttpRetryOptions(
                    attempts=attempts,
                    # About 2, 4 and 8 s apart: Gemini's overload spikes outlast a 1 s retry.
                    initial_delay=_RETRY_FIRST_WAIT_SECONDS,
                    max_delay=_RETRY_LONGEST_WAIT_SECONDS,
                    http_status_codes=_RETRIED_STATUS_CODES,
                ),
            ),
        )

    def _order(self) -> list[str]:
        """Models that are not marked busy first, in configured order; busy ones last, so
        a call is still tried when every model has been busy."""
        now = self._clock()
        free = [m for m in self._models if self._busy_until.get(m, 0.0) <= now]
        return free + [m for m in self._models if m not in free]

    def _generate(
        self,
        role: str,
        instructions: str,
        data: str,
        output_type: type[OutputT],
        timeout_seconds: float,
        usage: _Usage,
    ) -> OutputT:
        order = self._order()
        first_busy: ModelError | None = None
        for n, model in enumerate(order):
            last = n == len(order) - 1
            usage.model = model
            try:
                response = self._ask(
                    model,
                    role,
                    instructions,
                    data,
                    output_type,
                    timeout_seconds,
                    backup=model != self._model,
                    last=last,
                )
            except _BusyError as busy:
                self._busy_until[model] = self._clock() + _BUSY_SECONDS
                first_busy = first_busy or busy.error
                if last:
                    raise first_busy from None
                logger.warning(
                    "ai model busy role=%s provider=gemini model=%s next=%s",
                    role,
                    model,
                    order[n + 1],
                )
                continue
            except ModelUnavailableError:
                # A backup that cannot answer at all (an unknown id, for one) must not
                # hide why the main model was skipped.
                if first_busy is not None:
                    raise first_busy from None
                raise
            return self._parse(role, response, output_type, usage)
        raise AssertionError("unreachable: the last model always returns or raises")

    def _ask(
        self,
        model: str,
        role: str,
        instructions: str,
        data: str,
        output_type: type[BaseModel],
        timeout_seconds: float,
        *,
        backup: bool,
        last: bool,
    ) -> Any:
        attempts = self._max_retries + 1
        if not last:
            attempts = min(_ATTEMPTS_BEFORE_BACKUP, attempts)
        config = self._config(
            instructions,
            output_type,
            timeout_seconds,
            thinking=self._thinking(model, backup=backup),
            attempts=attempts,
        )
        try:
            return self._client.models.generate_content(model=model, contents=data, config=config)
        except errors.ClientError as exc:
            error = self._client_error(role, model, exc)
            if exc.code == 429:
                raise _BusyError(error) from None
            raise error from None
        except errors.ServerError as exc:
            error = self._server_error(role, model, exc, timeout_seconds)
            if exc.code == 503:
                raise _BusyError(error) from None
            raise error from None
        except errors.APIError:
            raise ModelUnavailableError("Gemini returned an error.") from None
        except Exception as exc:
            # The SDK's HTTP layer raises its own transport errors; only the class name
            # is inspected, so no request text can leak into the message.
            if "Timeout" in type(exc).__name__:
                raise ModelTimeoutError(f"The {role} call timed out.") from None
            raise ModelUnavailableError("Gemini could not be reached.") from None

    def _parse(
        self, role: str, response: Any, output_type: type[OutputT], usage: _Usage
    ) -> OutputT:
        usage.provider_model = getattr(response, "model_version", None) or None
        meta = getattr(response, "usage_metadata", None)
        if meta is not None:
            usage.input_tokens = meta.prompt_token_count
            out = (meta.candidates_token_count or 0) + (meta.thoughts_token_count or 0)
            usage.output_tokens = out or None
        candidates = getattr(response, "candidates", None) or []
        if candidates:
            reason = candidates[0].finish_reason
            if reason in _CUT_OFF:
                raise ModelOutputError(f"The {role} answer was cut off before it finished.")
            if reason in _BLOCKED:
                raise ModelOutputError(f"The {role} answer was stopped by a safety filter.")
        content = getattr(response, "text", None)
        if not content:
            raise ModelOutputError(f"The {role} call returned no structured answer.")
        try:
            return output_type.model_validate_json(content)
        except ValidationError:
            raise ModelOutputError(
                f"The {role} answer did not match the expected schema."
            ) from None

    def _server_error(
        self, role: str, model: str, exc: errors.ServerError, timeout_seconds: float
    ) -> ModelError:
        # Only the status is logged: Gemini's message can echo parts of the request.
        logger.warning(
            "ai server error role=%s provider=gemini model=%s code=%s status=%s",
            role,
            model,
            exc.code,
            exc.status or "?",
        )
        if exc.code == 504:
            return ModelTimeoutError(
                f"Gemini needed more than {math.ceil(timeout_seconds)} seconds for the {role} "
                "step, so it was stopped. Try again, or raise API_REVIEW_CALL_TIMEOUT_SECONDS."
            )
        if exc.code == 503:
            return ModelUnavailableError(
                "Gemini is overloaded right now. Wait a minute and try again."
            )
        return ModelUnavailableError("Gemini returned a server error. Try again.")

    def _client_error(self, role: str, model: str, exc: errors.ClientError) -> ModelError:
        code = exc.code
        if code in (401, 403):
            return ModelUnavailableError(
                "Gemini rejected the API key. Check GEMINI_API_KEY and that the key is active."
            )
        if code == 429:
            logger.warning(
                "ai rate limited role=%s provider=gemini model=%s status=%s",
                role,
                model,
                exc.status or "?",
            )
            return ModelUnavailableError(
                "Gemini is rate limiting requests (free-tier limits are per minute and per "
                "day). Wait a minute and try again."
            )
        if code == 404:
            return ModelUnavailableError(
                f'Gemini has no model "{model}". Check AI_MODEL and AI_BACKUP_MODELS.'
            )
        if code == 408:
            return ModelTimeoutError(f"The {role} call timed out.")
        return ModelUnavailableError(
            f'Gemini rejected the request for "{model}". Check that the model supports '
            "JSON schema output."
        )
